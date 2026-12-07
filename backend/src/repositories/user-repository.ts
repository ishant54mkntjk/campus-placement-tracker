import {
  GetCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  ACCOUNT_TRANSITIONS,
  assertValidTransition,
  type AccountStatus,
} from '../domain/statuses.js';
import type { UserRole } from '../types/roles.js';
import { buildAuditItem } from './audit-repository.js';
import type { UserProfileRecord } from './base-repository.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import { executeTransaction } from './dynamodb-client.js';
import {
  emailLockKeys,
  normalizeEmail,
  normalizeSearchText,
  userGsiKeys,
  userKeys,
} from './keys.js';

export interface ExtendedUserProfileRecord extends UserProfileRecord {
  emailVerified: boolean;
  companyName?: string;
  enrollmentNumber?: string;
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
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

export async function getUserById(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  userId: string,
): Promise<ExtendedUserProfileRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: userKeys(userId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as ExtendedUserProfileRecord | undefined) ?? null;
}

export async function listUsersByInstitution(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    role?: UserRole;
    status?: AccountStatus;
    search?: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: ExtendedUserProfileRecord[]; nextCursor?: string }> {
  if (input.search) {
    const gsi1Pk = `INST#${input.institutionId}#USERS#NAME`;
    const prefix = `NAME#${normalizeSearchText(input.search)}`;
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
        KeyConditionExpression:
          'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': gsi1Pk,
          ':skPrefix': prefix,
        },
        Limit: input.limit,
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );

    const nextCursor = res.LastEvaluatedKey
      ? encodeSignedCursor({
          index: 'GSI1',
          partitionKey: gsi1Pk,
          lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
          secret: input.cursorSecret,
        })
      : undefined;

    return {
      items: (res.Items as ExtendedUserProfileRecord[] | undefined) ?? [],
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  const gsi2Pk = `INST#${input.institutionId}#USERS`;
  const skPrefix = input.role
    ? input.status
      ? `ROLE#${input.role}#STATUS#${input.status}#`
      : `ROLE#${input.role}#`
    : undefined;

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
      KeyConditionExpression: skPrefix
        ? 'GSI2PK = :pk AND begins_with(GSI2SK, :skPrefix)'
        : 'GSI2PK = :pk',
      ExpressionAttributeValues: skPrefix
        ? { ':pk': gsi2Pk, ':skPrefix': skPrefix }
        : { ':pk': gsi2Pk },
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
    items: (res?.Items as ExtendedUserProfileRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function updateOwnProfileWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: ExtendedUserProfileRecord;
    updates: {
      fullName?: string;
      branch?: string;
      cgpa?: number;
      graduationYear?: number;
      enrollmentNumber?: string;
      companyName?: string;
    };
    requestId: string;
    nowIso: string;
  },
): Promise<ExtendedUserProfileRecord> {
  const nextFullName = input.updates.fullName ?? input.existing.fullName;
  const gsiKeys = userGsiKeys({
    institutionId: input.existing.institutionId,
    userId: input.existing.userId,
    fullName: nextFullName,
    role: input.existing.role,
    accountStatus: input.existing.accountStatus,
  });

  const setParts: string[] = [
    'GSI1SK = :gsi1sk',
    'updatedAt = :now',
    '#version = #version + :one',
  ];
  const names: Record<string, string> = {
    '#version': 'version',
  };
  const values: Record<string, unknown> = {
    ':gsi1sk': gsiKeys.GSI1SK,
    ':now': input.nowIso,
    ':one': 1,
    ':expectedVersion': input.existing.version,
  };

  if (input.updates.fullName !== undefined) {
    setParts.push('fullName = :fullName');
    values[':fullName'] = input.updates.fullName;
  }
  if (input.updates.branch !== undefined) {
    setParts.push('branch = :branch');
    values[':branch'] = input.updates.branch;
  }
  if (input.updates.cgpa !== undefined) {
    setParts.push('cgpa = :cgpa');
    values[':cgpa'] = input.updates.cgpa;
  }
  if (input.updates.graduationYear !== undefined) {
    setParts.push('graduationYear = :graduationYear');
    values[':graduationYear'] = input.updates.graduationYear;
  }
  if (input.updates.enrollmentNumber !== undefined) {
    setParts.push('enrollmentNumber = :enrollmentNumber');
    values[':enrollmentNumber'] = input.updates.enrollmentNumber;
  }
  if (input.updates.companyName !== undefined) {
    setParts.push('companyName = :companyName');
    values[':companyName'] = input.updates.companyName;
  }

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'USER',
    entityId: input.existing.userId,
    actorId: input.existing.userId,
    action: 'USER_PROFILE_UPDATED',
    requestId: input.requestId,
    summary: `Updated profile fields: ${Object.keys(input.updates).join(', ')}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: userKeys(input.existing.userId),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression:
          'attribute_exists(PK) AND #version = :expectedVersion',
        ExpressionAttributeNames: names,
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
  ]);

  return {
    ...input.existing,
    ...input.updates,
    fullName: nextFullName,
    GSI1SK: gsiKeys.GSI1SK,
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function updateUserAccountStatusWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    target: ExtendedUserProfileRecord;
    actorId: string;
    toStatus: AccountStatus;
    reason?: string;
    requestId: string;
    nowIso: string;
  },
): Promise<ExtendedUserProfileRecord> {
  assertValidTransition(
    ACCOUNT_TRANSITIONS,
    input.target.accountStatus,
    input.toStatus,
    'Account',
  );

  const nextGsiKeys = userGsiKeys({
    institutionId: input.target.institutionId,
    userId: input.target.userId,
    fullName: input.target.fullName,
    role: input.target.role,
    accountStatus: input.toStatus,
  });

  const auditItem = buildAuditItem({
    institutionId: input.target.institutionId,
    entityType: 'USER',
    entityId: input.target.userId,
    actorId: input.actorId,
    action: 'USER_STATUS_UPDATED',
    requestId: input.requestId,
    summary: `Changed status ${input.target.accountStatus} -> ${input.toStatus}${input.reason ? ` (${input.reason})` : ''}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: userKeys(input.target.userId),
        UpdateExpression:
          'SET accountStatus = :toStatus, GSI2SK = :gsi2sk, updatedAt = :now, #version = #version + :one',
        ConditionExpression:
          'attribute_exists(PK) AND accountStatus = :fromStatus AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':fromStatus': input.target.accountStatus,
          ':toStatus': input.toStatus,
          ':gsi2sk': nextGsiKeys.GSI2SK,
          ':now': input.nowIso,
          ':expectedVersion': input.target.version,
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
    ...input.target,
    accountStatus: input.toStatus,
    GSI2SK: nextGsiKeys.GSI2SK,
    version: input.target.version + 1,
    updatedAt: input.nowIso,
  };
}
