import {
  GetCommand,
  PutCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  APPLICATION_TRANSITIONS,
  assertValidTransition,
  type AccountStatus,
  type ApplicationStatus,
} from '../domain/statuses.js';
import { ConflictError } from '../shared/errors/app-error.js';
import type { UserRole } from '../types/roles.js';
import {
  executeTransaction,
  mapDynamoDbError,
  type TransactItem,
} from './dynamodb-client.js';
import {
  applicantGuardKeys,
  applicationGsiKeys,
  applicationKeys,
  emailLockKeys,
  idempotencyKeys,
  normalizeEmail,
  notificationFeedKeys,
  notificationUnreadKeys,
  statsAppsKeys,
  statsDailyKeys,
  userGsiKeys,
  userKeys,
} from './keys.js';

export interface UserProfileRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'USER';
  userId: string;
  institutionId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

const APPLICATION_STATUS_TO_STAT_FIELD: Readonly<
  Record<ApplicationStatus, string>
> = {
  APPLIED: 'appliedCount',
  SHORTLISTED: 'shortlistedCount',
  INTERVIEW_SCHEDULED: 'interviewScheduledCount',
  SELECTED: 'selectedCount',
  REJECTED: 'rejectedCount',
  OFFER_ISSUED: 'offerIssuedCount',
  WITHDRAWN: 'withdrawnCount',
};

export async function findUserByEmailAuthoritative(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  email: string,
): Promise<UserProfileRecord | null> {
  const lockKey = emailLockKeys(email);
  const lockResult = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: lockKey,
      ConsistentRead: true,
    }),
  );

  const userId = lockResult?.Item?.userId;
  if (typeof userId !== 'string' || userId.length === 0) {
    return null;
  }

  const profileResult = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: userKeys(userId),
      ConsistentRead: true,
    }),
  );

  return (profileResult?.Item as UserProfileRecord | undefined) ?? null;
}

export async function createUserWithEmailLockTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    userId: string;
    institutionId: string;
    email: string;
    fullName: string;
    role: UserRole;
    accountStatus: AccountStatus;
    nowIso: string;
  },
): Promise<UserProfileRecord> {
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

  const userRecord: UserProfileRecord = {
    ...profileKey,
    ...gsiKeys,
    entityType: 'USER',
    userId: input.userId,
    institutionId: input.institutionId,
    email: normalizedEmail,
    fullName: input.fullName.trim(),
    role: input.role,
    accountStatus: input.accountStatus,
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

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
  ]);

  return userRecord;
}

export type BeginIdempotencyResult =
  | { status: 'CREATED' }
  | { status: 'REPLAY'; responseStatus?: number; responseBody?: string };

export async function beginIdempotentOperation(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    scope: string;
    actorId: string;
    idempotencyKey: string;
    requestHash: string;
    ttlSeconds?: number;
    nowEpochSeconds?: number;
  },
): Promise<BeginIdempotencyResult> {
  const key = idempotencyKeys(input.scope, input.actorId, input.idempotencyKey);
  const now = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const expiresAt = now + (input.ttlSeconds ?? 86_400);

  try {
    await docClient.send(
      new PutCommand({
        TableName: tableName,
        Item: {
          ...key,
          entityType: 'IDEMPOTENCY',
          requestHash: input.requestHash,
          expiresAt,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      }),
    );
    return { status: 'CREATED' };
  } catch (error) {
    const mapped = mapDynamoDbError(error);
    if (!(mapped instanceof ConflictError)) {
      throw mapped;
    }

    const existing = await docClient.send(
      new GetCommand({
        TableName: tableName,
        Key: key,
        ConsistentRead: true,
      }),
    );

    const item = existing.Item;
    if (!item || item.requestHash !== input.requestHash) {
      throw new ConflictError(
        'Idempotency key already used with a different request payload',
      );
    }

    return {
      status: 'REPLAY',
      responseStatus:
        typeof item.responseStatus === 'number'
          ? item.responseStatus
          : undefined,
      responseBody:
        typeof item.responseBody === 'string' ? item.responseBody : undefined,
    };
  }
}

export async function completeIdempotentOperation(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    scope: string;
    actorId: string;
    idempotencyKey: string;
    responseStatus: number;
    responseBody: string;
  },
): Promise<void> {
  const key = idempotencyKeys(input.scope, input.actorId, input.idempotencyKey);
  await docClient.send(
    new UpdateCommand({
      TableName: tableName,
      Key: key,
      UpdateExpression: 'SET responseStatus = :status, responseBody = :body',
      ExpressionAttributeValues: {
        ':status': input.responseStatus,
        ':body': input.responseBody,
      },
      ConditionExpression: 'attribute_exists(PK)',
    }),
  );
}

export function buildNotificationCreateTransactionItems(
  tableName: string,
  input: {
    institutionId: string;
    userId: string;
    notificationId: string;
    title: string;
    message: string;
    createdAtIso: string;
  },
): TransactItem[] {
  const feedKey = notificationFeedKeys(
    input.institutionId,
    input.userId,
    input.createdAtIso,
    input.notificationId,
  );
  const unreadKey = notificationUnreadKeys(
    input.institutionId,
    input.userId,
    input.createdAtIso,
    input.notificationId,
  );

  const sharedFields = {
    institutionId: input.institutionId,
    userId: input.userId,
    notificationId: input.notificationId,
    title: input.title,
    message: input.message,
    createdAt: input.createdAtIso,
  };

  return [
    {
      Put: {
        TableName: tableName,
        Item: {
          ...feedKey,
          ...sharedFields,
          entityType: 'NOTIFICATION',
          isRead: false,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: {
          ...unreadKey,
          ...sharedFields,
          entityType: 'NOTIFICATION_UNREAD',
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ];
}

export function buildMarkNotificationReadTransactionItems(
  tableName: string,
  input: {
    institutionId: string;
    userId: string;
    notificationId: string;
    createdAtIso: string;
    readAtIso: string;
  },
): TransactItem[] {
  const feedKey = notificationFeedKeys(
    input.institutionId,
    input.userId,
    input.createdAtIso,
    input.notificationId,
  );
  const unreadKey = notificationUnreadKeys(
    input.institutionId,
    input.userId,
    input.createdAtIso,
    input.notificationId,
  );

  return [
    {
      Update: {
        TableName: tableName,
        Key: feedKey,
        UpdateExpression: 'SET isRead = :true, readAt = :readAt',
        ConditionExpression: 'attribute_exists(PK) AND isRead = :false',
        ExpressionAttributeValues: {
          ':true': true,
          ':false': false,
          ':readAt': input.readAtIso,
        },
      },
    },
    {
      Delete: {
        TableName: tableName,
        Key: unreadKey,
        ConditionExpression: 'attribute_exists(PK)',
      },
    },
  ];
}

export function buildApplicationCreateWithStatsTransactionItems(
  tableName: string,
  input: {
    institutionId: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    createdAtIso: string;
    resumeKey: string;
  },
): TransactItem[] {
  const guardKey = applicantGuardKeys(
    input.institutionId,
    input.driveId,
    input.studentId,
  );
  const appKey = applicationKeys(input.institutionId, input.applicationId);
  const gsiKeys = applicationGsiKeys({
    institutionId: input.institutionId,
    applicationId: input.applicationId,
    driveId: input.driveId,
    studentId: input.studentId,
    status: 'APPLIED',
    createdAtIso: input.createdAtIso,
  });
  const dateYmd = input.createdAtIso.slice(0, 10);

  return [
    {
      Put: {
        TableName: tableName,
        Item: {
          ...guardKey,
          entityType: 'APPLICANT_GUARD',
          applicationId: input.applicationId,
          createdAt: input.createdAtIso,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: {
          ...appKey,
          ...gsiKeys,
          entityType: 'APPLICATION',
          institutionId: input.institutionId,
          applicationId: input.applicationId,
          driveId: input.driveId,
          studentId: input.studentId,
          status: 'APPLIED',
          resumeKey: input.resumeKey,
          version: 1,
          schemaVersion: 1,
          createdAt: input.createdAtIso,
          updatedAt: input.createdAtIso,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Update: {
        TableName: tableName,
        Key: statsAppsKeys(input.institutionId),
        UpdateExpression:
          'SET entityType = :type, updatedAt = :now ADD appliedCount :one, totalCount :one',
        ExpressionAttributeValues: {
          ':type': 'STATS_APPS',
          ':now': input.createdAtIso,
          ':one': 1,
        },
      },
    },
    {
      Update: {
        TableName: tableName,
        Key: statsDailyKeys(input.institutionId, dateYmd),
        UpdateExpression:
          'SET entityType = :type, #date = :dateVal, updatedAt = :now ADD totalApplications :one, appliedCount :one',
        ExpressionAttributeNames: {
          '#date': 'date',
        },
        ExpressionAttributeValues: {
          ':type': 'STATS_DAILY',
          ':dateVal': dateYmd,
          ':now': input.createdAtIso,
          ':one': 1,
        },
      },
    },
  ];
}

export function buildApplicationStatusUpdateWithStatsTransactionItems(
  tableName: string,
  input: {
    institutionId: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    fromStatus: ApplicationStatus;
    toStatus: ApplicationStatus;
    expectedVersion: number;
    createdAtIso: string;
    updatedAtIso: string;
  },
): TransactItem[] {
  assertValidTransition(
    APPLICATION_TRANSITIONS,
    input.fromStatus,
    input.toStatus,
    'Application',
  );

  const appKey = applicationKeys(input.institutionId, input.applicationId);
  const nextGsiKeys = applicationGsiKeys({
    institutionId: input.institutionId,
    applicationId: input.applicationId,
    driveId: input.driveId,
    studentId: input.studentId,
    status: input.toStatus,
    createdAtIso: input.createdAtIso,
  });

  const fromStatField = APPLICATION_STATUS_TO_STAT_FIELD[input.fromStatus];
  const toStatField = APPLICATION_STATUS_TO_STAT_FIELD[input.toStatus];
  const dateYmd = input.createdAtIso.slice(0, 10);

  return [
    {
      Update: {
        TableName: tableName,
        Key: appKey,
        UpdateExpression:
          'SET #status = :toStatus, GSI1SK = :gsi1sk, GSI2SK = :gsi2sk, updatedAt = :now, #version = #version + :one',
        ConditionExpression:
          'attribute_exists(PK) AND #status = :fromStatus AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':fromStatus': input.fromStatus,
          ':toStatus': input.toStatus,
          ':gsi1sk': nextGsiKeys.GSI1SK,
          ':gsi2sk': nextGsiKeys.GSI2SK,
          ':now': input.updatedAtIso,
          ':expectedVersion': input.expectedVersion,
          ':one': 1,
        },
      },
    },
    {
      Update: {
        TableName: tableName,
        Key: statsAppsKeys(input.institutionId),
        UpdateExpression:
          'SET updatedAt = :now ADD #fromField :dec, #toField :inc',
        ExpressionAttributeNames: {
          '#fromField': fromStatField,
          '#toField': toStatField,
        },
        ExpressionAttributeValues: {
          ':now': input.updatedAtIso,
          ':dec': -1,
          ':inc': 1,
        },
      },
    },
    {
      Update: {
        TableName: tableName,
        Key: statsDailyKeys(input.institutionId, dateYmd),
        UpdateExpression:
          'SET updatedAt = :now ADD #fromField :dec, #toField :inc',
        ExpressionAttributeNames: {
          '#fromField': fromStatField,
          '#toField': toStatField,
        },
        ExpressionAttributeValues: {
          ':now': input.updatedAtIso,
          ':dec': -1,
          ':inc': 1,
        },
      },
    },
  ];
}
