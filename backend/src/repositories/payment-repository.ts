import crypto from 'node:crypto';
import {
  GetCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  PAYMENT_TRANSITIONS,
  assertValidTransition,
  type PaymentStatus,
} from '../domain/statuses.js';
import { buildAuditItem } from './audit-repository.js';
import { buildNotificationCreateTransactionItems } from './base-repository.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import { executeTransaction, type TransactItem } from './dynamodb-client.js';

export interface PaymentRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'PAYMENT';
  paymentId: string;
  institutionId: string;
  driveId: string;
  driveTitle: string;
  recruiterId: string;
  recruiterEmail: string;
  amountPaise: number;
  currency: 'INR';
  purpose: 'DRIVE_PARTICIPATION';
  status: PaymentStatus;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  refundId?: string;
  refundReason?: string;
  failureReason?: string;
  mode: 'TEST';
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export function paymentKeys(institutionId: string, paymentId: string) {
  return {
    PK: `INST#${institutionId}#PAY#${paymentId}`,
    SK: 'METADATA',
  };
}

export function paymentOrderLockKeys(razorpayOrderId: string) {
  return {
    PK: `RAZORPAY_ORDER#${razorpayOrderId}`,
    SK: 'LOCK',
  };
}

export function drivePaymentGuardKeys(institutionId: string, driveId: string) {
  return {
    PK: `INST#${institutionId}#DRIVE#${driveId}`,
    SK: 'PAYMENT_GUARD',
  };
}

export function paymentGsiKeys(input: {
  institutionId: string;
  recruiterId: string;
  paymentId: string;
  status: PaymentStatus;
  createdAtIso: string;
}) {
  return {
    GSI1PK: `INST#${input.institutionId}#RECRUITER#${input.recruiterId}#PAYMENTS`,
    GSI1SK: `CREATED#${input.createdAtIso}#PAY#${input.paymentId}`,
    GSI2PK: `INST#${input.institutionId}#PAYMENTS`,
    GSI2SK: `STATUS#${input.status}#CREATED#${input.createdAtIso}#PAY#${input.paymentId}`,
  };
}

export async function getPaymentById(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  paymentId: string,
): Promise<PaymentRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: paymentKeys(institutionId, paymentId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as PaymentRecord | undefined) ?? null;
}

export async function getPaymentByRazorpayOrderId(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  razorpayOrderId: string,
): Promise<PaymentRecord | null> {
  const lockRes = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: paymentOrderLockKeys(razorpayOrderId),
      ConsistentRead: true,
    }),
  );
  const inst = lockRes?.Item?.institutionId;
  const payId = lockRes?.Item?.paymentId;
  if (typeof inst !== 'string' || typeof payId !== 'string') {
    return null;
  }
  return getPaymentById(docClient, tableName, inst, payId);
}

export async function createPendingPaymentWithOrderLock(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    paymentId: string;
    institutionId: string;
    driveId: string;
    driveTitle: string;
    recruiterId: string;
    recruiterEmail: string;
    amountPaise: number;
    razorpayOrderId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<PaymentRecord> {
  const record: PaymentRecord = {
    ...paymentKeys(input.institutionId, input.paymentId),
    ...paymentGsiKeys({
      institutionId: input.institutionId,
      recruiterId: input.recruiterId,
      paymentId: input.paymentId,
      status: 'PENDING',
      createdAtIso: input.nowIso,
    }),
    entityType: 'PAYMENT',
    paymentId: input.paymentId,
    institutionId: input.institutionId,
    driveId: input.driveId,
    driveTitle: input.driveTitle,
    recruiterId: input.recruiterId,
    recruiterEmail: input.recruiterEmail,
    amountPaise: input.amountPaise,
    currency: 'INR',
    purpose: 'DRIVE_PARTICIPATION',
    status: 'PENDING',
    razorpayOrderId: input.razorpayOrderId,
    mode: 'TEST',
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'PAYMENT',
    entityId: input.paymentId,
    actorId: input.recruiterId,
    action: 'PAYMENT_ORDER_CREATED',
    requestId: input.requestId,
    summary: `Created Razorpay TEST order ${input.razorpayOrderId} for drive ${input.driveId}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Put: {
        TableName: tableName,
        Item: {
          ...drivePaymentGuardKeys(input.institutionId, input.driveId),
          entityType: 'DRIVE_PAYMENT_GUARD',
          paymentId: input.paymentId,
          createdAt: input.nowIso,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: {
          ...paymentOrderLockKeys(input.razorpayOrderId),
          entityType: 'RAZORPAY_ORDER_LOCK',
          institutionId: input.institutionId,
          paymentId: input.paymentId,
          createdAt: input.nowIso,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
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

export async function transitionPaymentStatusWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: PaymentRecord;
    toStatus: PaymentStatus;
    actorId: string;
    razorpayPaymentId?: string;
    refundId?: string;
    refundReason?: string;
    failureReason?: string;
    requestId: string;
    nowIso: string;
  },
): Promise<PaymentRecord> {
  assertValidTransition(
    PAYMENT_TRANSITIONS,
    input.existing.status,
    input.toStatus,
    'Payment',
  );

  const nextGsi = paymentGsiKeys({
    institutionId: input.existing.institutionId,
    recruiterId: input.existing.recruiterId,
    paymentId: input.existing.paymentId,
    status: input.toStatus,
    createdAtIso: input.existing.createdAt,
  });

  const setParts = [
    '#status = :toStatus',
    'GSI2SK = :gsi2sk',
    'updatedAt = :now',
    '#version = #version + :one',
  ];
  const values: Record<string, unknown> = {
    ':fromStatus': input.existing.status,
    ':toStatus': input.toStatus,
    ':gsi2sk': nextGsi.GSI2SK,
    ':now': input.nowIso,
    ':expectedVersion': input.existing.version,
    ':one': 1,
  };
  if (input.razorpayPaymentId) {
    setParts.push('razorpayPaymentId = :rpPayId');
    values[':rpPayId'] = input.razorpayPaymentId;
  }
  if (input.refundId) {
    setParts.push('refundId = :refundId');
    values[':refundId'] = input.refundId;
  }
  if (input.refundReason) {
    setParts.push('refundReason = :refundReason');
    values[':refundReason'] = input.refundReason;
  }
  if (input.failureReason) {
    setParts.push('failureReason = :failureReason');
    values[':failureReason'] = input.failureReason;
  }

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'PAYMENT',
    entityId: input.existing.paymentId,
    actorId: input.actorId,
    action: `PAYMENT_${input.toStatus}`,
    requestId: input.requestId,
    summary: `Payment ${input.existing.paymentId} ${input.existing.status} -> ${input.toStatus}`,
    createdAtIso: input.nowIso,
  });

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.existing.institutionId,
    userId: input.existing.recruiterId,
    notificationId: crypto.randomUUID(),
    title: `Drive Payment ${input.toStatus}`,
    message: `Participation fee for ${input.existing.driveTitle} is now ${input.toStatus}.`,
    createdAtIso: input.nowIso,
  });

  const txItems: TransactItem[] = [
    {
      Update: {
        TableName: tableName,
        Key: paymentKeys(
          input.existing.institutionId,
          input.existing.paymentId,
        ),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression:
          'attribute_exists(PK) AND #status = :fromStatus AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: values,
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ];

  // If FAILED, delete the drive payment guard so recruiter can retry a fresh order.
  if (input.toStatus === 'FAILED') {
    txItems.push({
      Delete: {
        TableName: tableName,
        Key: drivePaymentGuardKeys(
          input.existing.institutionId,
          input.existing.driveId,
        ),
      },
    });
  }

  await executeTransaction(docClient, txItems);

  return {
    ...input.existing,
    status: input.toStatus,
    GSI2SK: nextGsi.GSI2SK,
    ...(input.razorpayPaymentId
      ? { razorpayPaymentId: input.razorpayPaymentId }
      : {}),
    ...(input.refundId ? { refundId: input.refundId } : {}),
    ...(input.refundReason ? { refundReason: input.refundReason } : {}),
    ...(input.failureReason ? { failureReason: input.failureReason } : {}),
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function listPaymentsByInstitution(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    status?: PaymentStatus;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: PaymentRecord[]; nextCursor?: string }> {
  const gsi2Pk = `INST#${input.institutionId}#PAYMENTS`;
  const skPrefix = input.status ? `STATUS#${input.status}#` : 'STATUS#';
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
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :prefix)',
      ExpressionAttributeValues: {
        ':pk': gsi2Pk,
        ':prefix': skPrefix,
      },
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
    items: (res?.Items as PaymentRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function listPaymentsByRecruiter(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    recruiterId: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: PaymentRecord[]; nextCursor?: string }> {
  const gsi1Pk = `INST#${input.institutionId}#RECRUITER#${input.recruiterId}#PAYMENTS`;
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
    items: (res?.Items as PaymentRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}
