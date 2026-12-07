import {
  GetCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type {
  NotificationEventType,
  NotificationRecord,
} from '../domain/notifications.js';
import {
  buildMarkNotificationReadTransactionItems,
  buildNotificationCreateTransactionItems,
} from './base-repository.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import { executeTransaction, type TransactItem } from './dynamodb-client.js';
import { notificationFeedKeys, notificationPartitionKey } from './keys.js';

export interface CreateNotificationInput {
  institutionId: string;
  userId: string;
  notificationId: string;
  eventType?: NotificationEventType;
  title: string;
  message: string;
  entityKind?: string;
  entityId?: string;
  createdAtIso: string;
}

export async function createNotificationsBatch(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  inputs: CreateNotificationInput[],
): Promise<NotificationRecord[]> {
  if (inputs.length === 0) return [];

  const created: NotificationRecord[] = [];
  // 2 DynamoDB items per notification; max 12 notifications (24 items) per transaction.
  const chunkSize = 12;
  for (let i = 0; i < inputs.length; i += chunkSize) {
    const chunk = inputs.slice(i, i + chunkSize);
    const txItems: TransactItem[] = [];

    for (const item of chunk) {
      const pair = buildNotificationCreateTransactionItems(tableName, {
        institutionId: item.institutionId,
        userId: item.userId,
        notificationId: item.notificationId,
        title: item.title,
        message: item.message,
        createdAtIso: item.createdAtIso,
      });

      for (const txItem of pair) {
        if (txItem.Put?.Item) {
          if (item.eventType) txItem.Put.Item.eventType = item.eventType;
          if (item.entityKind) txItem.Put.Item.entityKind = item.entityKind;
          if (item.entityId) txItem.Put.Item.entityId = item.entityId;
        }
      }

      txItems.push(...pair);
      created.push({
        ...(pair[0]!.Put!.Item as NotificationRecord),
      });
    }

    await executeTransaction(docClient, txItems);
  }

  return created;
}

export async function listNotificationsByUser(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    userId: string;
    unreadOnly: boolean;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: NotificationRecord[]; nextCursor?: string }> {
  const pk = notificationPartitionKey(input.institutionId, input.userId);
  const skPrefix = input.unreadOnly ? 'UNREAD#' : 'TIME#';
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'BASE',
        partitionKey: pk,
        secret: input.cursorSecret,
      })
    : undefined;

  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': pk,
        ':skPrefix': skPrefix,
      },
      ScanIndexForward: false,
      Limit: input.limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const nextCursor = res.LastEvaluatedKey
    ? encodeSignedCursor({
        index: 'BASE',
        partitionKey: pk,
        lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
        secret: input.cursorSecret,
      })
    : undefined;

  return {
    items: (res.Items as NotificationRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function getUnreadNotificationCount(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  userId: string,
): Promise<number> {
  const pk = notificationPartitionKey(institutionId, userId);
  let total = 0;
  let lastKey: Record<string, unknown> | undefined;

  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': pk,
          ':skPrefix': 'UNREAD#',
        },
        Select: 'COUNT',
        ExclusiveStartKey: lastKey,
      }),
    );
    total += res.Count ?? 0;
    lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  return total;
}

export async function getNotificationByKey(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  userId: string,
  createdAtIso: string,
  notificationId: string,
): Promise<NotificationRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: notificationFeedKeys(
        institutionId,
        userId,
        createdAtIso,
        notificationId,
      ),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as NotificationRecord | undefined) ?? null;
}

export async function markNotificationAsRead(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    userId: string;
    notificationId: string;
    createdAtIso: string;
    readAtIso: string;
  },
): Promise<void> {
  const txItems = buildMarkNotificationReadTransactionItems(tableName, input);
  await executeTransaction(docClient, txItems);
}

export async function markAllNotificationsAsRead(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    userId: string;
    readAtIso: string;
  },
): Promise<number> {
  const pk = notificationPartitionKey(input.institutionId, input.userId);
  let updatedCount = 0;
  let lastKey: Record<string, unknown> | undefined;

  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': pk,
          ':skPrefix': 'UNREAD#',
        },
        Limit: 48,
        ExclusiveStartKey: lastKey,
      }),
    );

    const unreadItems = (res.Items as NotificationRecord[] | undefined) ?? [];
    for (let i = 0; i < unreadItems.length; i += 12) {
      const chunk = unreadItems.slice(i, i + 12);
      const txItems: TransactItem[] = [];
      for (const item of chunk) {
        txItems.push(
          ...buildMarkNotificationReadTransactionItems(tableName, {
            institutionId: input.institutionId,
            userId: input.userId,
            notificationId: item.notificationId,
            createdAtIso: item.createdAt,
            readAtIso: input.readAtIso,
          }),
        );
      }
      await executeTransaction(docClient, txItems);
      updatedCount += chunk.length;
    }

    lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  return updatedCount;
}
