import {
  GetCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { AllowedUploadContentType } from '../integrations/s3/client.js';
import { buildAuditItem } from './audit-repository.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import { executeTransaction } from './dynamodb-client.js';

export type UploadStatus = 'PENDING' | 'COMPLETED' | 'DELETED';

export interface UploadMetadataRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entityType: 'UPLOAD';
  uploadId: string;
  institutionId: string;
  userId: string;
  category: 'resumes' | 'offers' | 'documents';
  fileName: string;
  contentType: AllowedUploadContentType;
  sizeBytes: number;
  actualSizeBytes?: number;
  eTag?: string;
  objectKey: string;
  driveId?: string;
  applicationId?: string;
  status: UploadStatus;
  expiresAt?: number;
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export function uploadKeys(institutionId: string, uploadId: string) {
  return {
    PK: `INST#${institutionId}#UPLOAD#${uploadId}`,
    SK: 'METADATA',
  };
}

export function uploadGsi1Keys(
  institutionId: string,
  userId: string,
  createdAtIso: string,
  uploadId: string,
) {
  return {
    GSI1PK: `INST#${institutionId}#USER#${userId}#UPLOADS`,
    GSI1SK: `CREATED#${createdAtIso}#UPLOAD#${uploadId}`,
  };
}

export async function getUploadById(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  uploadId: string,
): Promise<UploadMetadataRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: uploadKeys(institutionId, uploadId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as UploadMetadataRecord | undefined) ?? null;
}

export async function createPendingUploadWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    uploadId: string;
    institutionId: string;
    userId: string;
    category: 'resumes' | 'offers' | 'documents';
    fileName: string;
    contentType: AllowedUploadContentType;
    sizeBytes: number;
    objectKey: string;
    driveId?: string;
    applicationId?: string;
    requestId: string;
    nowIso: string;
  },
): Promise<UploadMetadataRecord> {
  const ttlEpoch = Math.floor(new Date(input.nowIso).getTime() / 1000) + 86_400;
  const record: UploadMetadataRecord = {
    ...uploadKeys(input.institutionId, input.uploadId),
    ...uploadGsi1Keys(
      input.institutionId,
      input.userId,
      input.nowIso,
      input.uploadId,
    ),
    entityType: 'UPLOAD',
    uploadId: input.uploadId,
    institutionId: input.institutionId,
    userId: input.userId,
    category: input.category,
    fileName: input.fileName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    objectKey: input.objectKey,
    ...(input.driveId ? { driveId: input.driveId } : {}),
    ...(input.applicationId ? { applicationId: input.applicationId } : {}),
    status: 'PENDING',
    expiresAt: ttlEpoch,
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'UPLOAD',
    entityId: input.uploadId,
    actorId: input.userId,
    action: 'UPLOAD_INTENT_CREATED',
    requestId: input.requestId,
    summary: `Created upload intent (${input.category}, ${input.contentType})`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Put: {
        TableName: tableName,
        Item: record,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);

  return record;
}

export async function completeUploadWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: UploadMetadataRecord;
    actualSizeBytes: number;
    eTag?: string;
    requestId: string;
    nowIso: string;
  },
): Promise<UploadMetadataRecord> {
  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'UPLOAD',
    entityId: input.existing.uploadId,
    actorId: input.existing.userId,
    action: 'UPLOAD_COMPLETED',
    requestId: input.requestId,
    summary: `Completed private upload ${input.existing.uploadId} (${input.actualSizeBytes} bytes)`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: uploadKeys(input.existing.institutionId, input.existing.uploadId),
        UpdateExpression:
          'SET #status = :completed, actualSizeBytes = :actualSize, updatedAt = :now, #version = #version + :one REMOVE expiresAt',
        ConditionExpression:
          'attribute_exists(PK) AND #status = :pending AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':completed': 'COMPLETED',
          ':pending': 'PENDING',
          ':actualSize': input.actualSizeBytes,
          ':now': input.nowIso,
          ':expectedVersion': input.existing.version,
          ':one': 1,
        },
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);

  return {
    ...input.existing,
    status: 'COMPLETED',
    actualSizeBytes: input.actualSizeBytes,
    ...(input.eTag ? { eTag: input.eTag } : {}),
    expiresAt: undefined,
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function listUserUploads(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    userId: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: UploadMetadataRecord[]; nextCursor?: string }> {
  const gsi1Pk = `INST#${input.institutionId}#USER#${input.userId}#UPLOADS`;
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
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
      ExpressionAttributeValues: {
        ':pk': gsi1Pk,
        ':prefix': 'CREATED#',
      },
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
    items: (res?.Items as UploadMetadataRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function markUploadDeletedWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: UploadMetadataRecord;
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<void> {
  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'UPLOAD',
    entityId: input.existing.uploadId,
    actorId: input.actorId,
    action: 'UPLOAD_DELETED',
    requestId: input.requestId,
    summary: `Deleted upload ${input.existing.uploadId}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: uploadKeys(input.existing.institutionId, input.existing.uploadId),
        UpdateExpression:
          'SET #status = :deleted, updatedAt = :now, #version = #version + :one',
        ConditionExpression:
          'attribute_exists(PK) AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':deleted': 'DELETED',
          ':now': input.nowIso,
          ':expectedVersion': input.existing.version,
          ':one': 1,
        },
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);
}
