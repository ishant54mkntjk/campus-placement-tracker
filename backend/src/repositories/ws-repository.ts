import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { WsConnectionRecord } from '../domain/notifications.js';
import { wsConnectionGsi1Keys, wsConnectionKeys } from './keys.js';

const DEFAULT_WS_TTL_SECONDS = 7200;

export async function saveWsConnection(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    connectionId: string;
    institutionId: string;
    userId: string;
    role: string;
    ttlSeconds?: number;
    nowIso?: string;
    nowEpochSeconds?: number;
  },
): Promise<WsConnectionRecord> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const nowEpoch = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const expiresAt = nowEpoch + (input.ttlSeconds ?? DEFAULT_WS_TTL_SECONDS);

  const record: WsConnectionRecord = {
    ...wsConnectionKeys(input.connectionId),
    ...wsConnectionGsi1Keys(
      input.institutionId,
      input.userId,
      input.connectionId,
    ),
    entityType: 'WS_CONNECTION',
    connectionId: input.connectionId,
    institutionId: input.institutionId,
    userId: input.userId,
    role: input.role,
    expiresAt,
    createdAt: nowIso,
  };

  await docClient.send(
    new PutCommand({
      TableName: tableName,
      Item: record,
    }),
  );

  return record;
}

export async function getWsConnection(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  connectionId: string,
): Promise<WsConnectionRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: wsConnectionKeys(connectionId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as WsConnectionRecord | undefined) ?? null;
}

export async function deleteWsConnection(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  connectionId: string,
): Promise<void> {
  await docClient.send(
    new DeleteCommand({
      TableName: tableName,
      Key: wsConnectionKeys(connectionId),
    }),
  );
}

export async function listUserWsConnections(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  userId: string,
): Promise<WsConnectionRecord[]> {
  const gsi1Pk = `INST#${institutionId}#USER#${userId}#WSCONNS`;
  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
      ExpressionAttributeValues: {
        ':pk': gsi1Pk,
        ':prefix': 'CONN#',
      },
      Limit: 25,
    }),
  );
  return (res?.Items as WsConnectionRecord[] | undefined) ?? [];
}
