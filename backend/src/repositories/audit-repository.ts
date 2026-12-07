import crypto from 'node:crypto';
import {
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { AuditLogRecord } from '../domain/notifications.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import {
  auditActorGsi1Keys,
  auditInstitutionGsi2Keys,
  auditKeys,
} from './keys.js';

export interface AuditLogInput {
  institutionId: string;
  entityType: string;
  entityId: string;
  actorId: string;
  action: string;
  requestId: string;
  summary: string;
  createdAtIso?: string;
}

export function buildAuditItem(input: AuditLogInput): Record<string, unknown> {
  const createdAtIso = input.createdAtIso ?? new Date().toISOString();
  const auditId = crypto.randomUUID();
  const base = auditKeys(
    input.institutionId,
    input.entityType,
    input.entityId,
    createdAtIso,
    auditId,
  );
  const gsi1 = auditActorGsi1Keys(
    input.institutionId,
    input.actorId,
    createdAtIso,
    auditId,
  );
  const gsi2 = auditInstitutionGsi2Keys(
    input.institutionId,
    createdAtIso,
    auditId,
  );

  return {
    ...base,
    ...gsi1,
    ...gsi2,
    entityType: 'AUDIT',
    auditId,
    institutionId: input.institutionId,
    targetEntityType: input.entityType,
    targetEntityId: input.entityId,
    actorId: input.actorId,
    action: input.action,
    requestId: input.requestId,
    summary: input.summary,
    createdAt: createdAtIso,
  };
}

export async function writeAuditLog(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: AuditLogInput,
): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: tableName,
      Item: buildAuditItem(input),
      ConditionExpression: 'attribute_not_exists(PK)',
    }),
  );
}

export async function listAuditLogs(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    entityType?: string;
    entityId?: string;
    actorId?: string;
    dateFrom?: string;
    dateTo?: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: AuditLogRecord[]; nextCursor?: string }> {
  const hasDateRange = Boolean(input.dateFrom || input.dateTo);
  const fromTime = input.dateFrom ?? '0000-01-01T00:00:00Z';
  const toTime = input.dateTo ?? '9999-12-31T23:59:59Z';

  if (input.entityType && input.entityId) {
    const pk = `INST#${input.institutionId}#AUDIT#${input.entityType}#${input.entityId}`;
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
        KeyConditionExpression: hasDateRange
          ? 'PK = :pk AND SK BETWEEN :from AND :to'
          : 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: hasDateRange
          ? {
              ':pk': pk,
              ':from': `TIME#${fromTime}`,
              ':to': `TIME#${toTime}#AUDIT#~`,
            }
          : { ':pk': pk, ':prefix': 'TIME#' },
        ScanIndexForward: false,
        Limit: input.limit,
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );

    const nextCursor = res?.LastEvaluatedKey
      ? encodeSignedCursor({
          index: 'BASE',
          partitionKey: pk,
          lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
          secret: input.cursorSecret,
        })
      : undefined;

    return {
      items: (res?.Items as AuditLogRecord[] | undefined) ?? [],
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  if (input.actorId) {
    const gsi1Pk = `INST#${input.institutionId}#ACTOR#${input.actorId}#AUDIT`;
    const exclusiveStartKey = input.cursor
      ? decodeSignedCursor(input.cursor, {
          index: 'GSI1',
          partitionKey: gsi1Pk,
          secret: input.cursorSecret,
        })
      : undefined;

    const res = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: hasDateRange
          ? 'GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to'
          : 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
        ExpressionAttributeValues: hasDateRange
          ? {
              ':pk': gsi1Pk,
              ':from': `TIME#${fromTime}`,
              ':to': `TIME#${toTime}#AUDIT#~`,
            }
          : { ':pk': gsi1Pk, ':prefix': 'TIME#' },
        ScanIndexForward: false,
        Limit: input.limit,
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );

    const nextCursor = res?.LastEvaluatedKey
      ? encodeSignedCursor({
          index: 'GSI1',
          partitionKey: gsi1Pk,
          lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
          secret: input.cursorSecret,
        })
      : undefined;

    return {
      items: (res?.Items as AuditLogRecord[] | undefined) ?? [],
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  const gsi2Pk = `INST#${input.institutionId}#AUDIT`;
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'GSI2',
        partitionKey: gsi2Pk,
        secret: input.cursorSecret,
      })
    : undefined;

  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: hasDateRange
        ? 'GSI2PK = :pk AND GSI2SK BETWEEN :from AND :to'
        : 'GSI2PK = :pk AND begins_with(GSI2SK, :prefix)',
      ExpressionAttributeValues: hasDateRange
        ? {
            ':pk': gsi2Pk,
            ':from': `TIME#${fromTime}`,
            ':to': `TIME#${toTime}#AUDIT#~`,
          }
        : { ':pk': gsi2Pk, ':prefix': 'TIME#' },
      ScanIndexForward: false,
      Limit: input.limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const nextCursor = res?.LastEvaluatedKey
    ? encodeSignedCursor({
        index: 'GSI2',
        partitionKey: gsi2Pk,
        lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
        secret: input.cursorSecret,
      })
    : undefined;

  return {
    items: (res?.Items as AuditLogRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}
