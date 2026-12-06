import { GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { AccountStatus } from '../domain/statuses.js';
import type { UserRole } from '../types/roles.js';
import { buildAuditItem } from './audit-repository.js';
import type { UserProfileRecord } from './base-repository.js';
import { executeTransaction } from './dynamodb-client.js';
import {
  emailLockKeys,
  normalizeEmail,
  userGsiKeys,
  userKeys,
} from './keys.js';

export interface ExtendedUserProfileRecord extends UserProfileRecord {
  emailVerified: boolean;
  companyName?: string;
  enrollmentNumber?: string;
}

export async function findEmailLock(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  email: string,
): Promise<{ userId: string } | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: emailLockKeys(email),
      ConsistentRead: true,
    }),
  );

  const userId = res?.Item?.userId;
  return typeof userId === 'string' && userId.length > 0 ? { userId } : null;
}

export async function createUserWithAuditTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    userId: string;
    institutionId: string;
    email: string;
    fullName: string;
    role: UserRole;
    accountStatus: AccountStatus;
    emailVerified: boolean;
    companyName?: string;
    enrollmentNumber?: string;
    requestId: string;
    action: string;
    nowIso: string;
  },
): Promise<ExtendedUserProfileRecord> {
  const normalizedEmail = normalizeEmail(input.email);
  const lockKey = emailLockKeys(normalizedEmail);
  const profileKey = userKeys(input.userId);
  const gsiKeys = userGsiKeys({
    institutionId: input.institutionId,
    userId: input.userId,
    fullName: input.fullName,
    role: input.role,
    accountStatus: input.accountStatus,
  });

  const userRecord: ExtendedUserProfileRecord = {
    ...profileKey,
    ...gsiKeys,
    entityType: 'USER',
    userId: input.userId,
    institutionId: input.institutionId,
    email: normalizedEmail,
    fullName: input.fullName.trim(),
    role: input.role,
    accountStatus: input.accountStatus,
    emailVerified: input.emailVerified,
    ...(input.companyName ? { companyName: input.companyName.trim() } : {}),
    ...(input.enrollmentNumber
      ? { enrollmentNumber: input.enrollmentNumber.trim() }
      : {}),
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'USER',
    entityId: input.userId,
    actorId: input.userId,
    action: input.action,
    requestId: input.requestId,
    summary: `Created ${input.role} account (${input.accountStatus})`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Put: {
        TableName: tableName,
        Item: {
          ...lockKey,
          entityType: 'EMAIL_LOCK',
          userId: input.userId,
          institutionId: input.institutionId,
          email: normalizedEmail,
          createdAt: input.nowIso,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: userRecord,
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

  return userRecord;
}

export async function markUserEmailVerifiedWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    userId: string;
    institutionId: string;
    expectedVersion: number;
    requestId: string;
    nowIso: string;
  },
): Promise<void> {
  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'USER',
    entityId: input.userId,
    actorId: input.userId,
    action: 'USER_EMAIL_CONFIRMED',
    requestId: input.requestId,
    summary: 'Confirmed email verification OTP',
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: userKeys(input.userId),
        UpdateExpression:
          'SET emailVerified = :true, updatedAt = :now, #version = #version + :one',
        ConditionExpression:
          'attribute_exists(PK) AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':true': true,
          ':now': input.nowIso,
          ':expectedVersion': input.expectedVersion,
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
