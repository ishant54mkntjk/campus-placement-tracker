import crypto from 'node:crypto';
import { PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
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
