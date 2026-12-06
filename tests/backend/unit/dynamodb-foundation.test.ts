import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  beginIdempotentOperation,
  buildApplicationCreateWithStatsTransactionItems,
  buildApplicationStatusUpdateWithStatsTransactionItems,
  buildMarkNotificationReadTransactionItems,
  buildNotificationCreateTransactionItems,
  completeIdempotentOperation,
  createUserWithEmailLockTransaction,
  findUserByEmailAuthoritative,
} from '../../../backend/src/repositories/base-repository.js';
import {
  createDynamoDbClients,
  executeTransaction,
  mapDynamoDbError,
} from '../../../backend/src/repositories/dynamodb-client.js';
import { ConflictError } from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const TABLE_NAME = 'CampusPlacementTable-test';

describe('DynamoDB repository foundation (mocked AWS SDK v3)', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('creates DynamoDB clients targeting ap-south-1 cleanly', () => {
    const { rawClient, docClient } = createDynamoDbClients('ap-south-1');
    expect(rawClient).toBeDefined();
    expect(docClient).toBeDefined();
  });

  it('maps ConditionalCheckFailedException and TransactionCanceledException to ConflictError', () => {
    const condErr = new ConditionalCheckFailedException({
      $metadata: {},
      message: 'Condition failed',
    });
    expect(mapDynamoDbError(condErr)).toBeInstanceOf(ConflictError);

    const txErr = new TransactionCanceledException({
      $metadata: {},
      message: 'Tx cancelled',
      CancellationReasons: [
        { Code: 'None' },
        { Code: 'ConditionalCheckFailed' },
      ],
    });
    expect(mapDynamoDbError(txErr)).toBeInstanceOf(ConflictError);

    const unknownErr = new Error('network timeout');
    expect(mapDynamoDbError(unknownErr)).toBe(unknownErr);
  });

  it('performs authoritative email lookup via EMAIL#<emailLower>/LOCK then USER#<id>/PROFILE', async () => {
    ddbMock
      .on(GetCommand, {
        TableName: TABLE_NAME,
        Key: { PK: 'EMAIL#asha@campus.edu', SK: 'LOCK' },
      })
      .resolves({
        Item: {
          PK: 'EMAIL#asha@campus.edu',
          SK: 'LOCK',
          userId: 'usr_01',
        },
      })
      .on(GetCommand, {
        TableName: TABLE_NAME,
        Key: { PK: 'USER#usr_01', SK: 'PROFILE' },
      })
      .resolves({
        Item: {
          PK: 'USER#usr_01',
          SK: 'PROFILE',
          userId: 'usr_01',
          institutionId: 'inst_mit',
          email: 'asha@campus.edu',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
        },
      });

    const user = await findUserByEmailAuthoritative(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      '  Asha@Campus.EDU ',
    );

    expect(user?.userId).toBe('usr_01');
    expect(user?.institutionId).toBe('inst_mit');
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(2);
  });

  it('returns null on authoritative email lookup when lock is missing', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    const user = await findUserByEmailAuthoritative(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      'missing@campus.edu',
    );
    expect(user).toBeNull();
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(1);
  });

  it('enforces email uniqueness transactionally via EMAIL_LOCK + USER conditional writes', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    await createUserWithEmailLockTransaction(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        userId: 'usr_01',
        institutionId: 'inst_mit',
        email: 'Asha@Campus.EDU',
        fullName: 'Asha Sharma',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        nowIso: '2026-12-07T00:00:00.000Z',
      },
    );

    const calls = ddbMock.commandCalls(TransactWriteCommand);
    expect(calls).toHaveLength(1);
    const items = calls[0]?.args[0].input.TransactItems ?? [];
    expect(items).toHaveLength(2);
    expect(items[0]?.Put?.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(items[0]?.Put?.Item?.PK).toBe('EMAIL#asha@campus.edu');
    expect(items[1]?.Put?.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(items[1]?.Put?.Item?.PK).toBe('USER#usr_01');
  });

  it('maps duplicate email transaction conflict to ConflictError', async () => {
    ddbMock.on(TransactWriteCommand).rejects(
      new TransactionCanceledException({
        $metadata: {},
        message: 'Duplicate email',
        CancellationReasons: [{ Code: 'ConditionalCheckFailed' }],
      }),
    );

    await expect(
      executeTransaction(ddbMock as unknown as DynamoDBDocumentClient, []),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('handles idempotency creation, replay match, and payload-mismatch conflict', async () => {
    ddbMock.on(PutCommand).resolves({});
    const first = await beginIdempotentOperation(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        scope: 'APPLY',
        actorId: 'usr_01',
        idempotencyKey: 'idem_123',
        requestHash: 'hash_abc',
        nowEpochSeconds: 1_700_000_000,
      },
    );
    expect(first.status).toBe('CREATED');

    ddbMock.reset();
    ddbMock.on(PutCommand).rejects(
      new ConditionalCheckFailedException({
        $metadata: {},
        message: 'Already exists',
      }),
    );
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'IDEMP#APPLY#usr_01#idem_123',
        SK: 'RECORD',
        requestHash: 'hash_abc',
        responseStatus: 201,
        responseBody: '{"ok":true}',
      },
    });

    const replay = await beginIdempotentOperation(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        scope: 'APPLY',
        actorId: 'usr_01',
        idempotencyKey: 'idem_123',
        requestHash: 'hash_abc',
        nowEpochSeconds: 1_700_000_010,
      },
    );
    expect(replay).toEqual({
      status: 'REPLAY',
      responseStatus: 201,
      responseBody: '{"ok":true}',
    });

    await expect(
      beginIdempotentOperation(
        ddbMock as unknown as DynamoDBDocumentClient,
        TABLE_NAME,
        {
          scope: 'APPLY',
          actorId: 'usr_01',
          idempotencyKey: 'idem_123',
          requestHash: 'different_hash',
          nowEpochSeconds: 1_700_000_010,
        },
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    ddbMock.on(UpdateCommand).resolves({});
    await completeIdempotentOperation(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        scope: 'APPLY',
        actorId: 'usr_01',
        idempotencyKey: 'idem_123',
        responseStatus: 201,
        responseBody: '{"applicationId":"app_501"}',
      },
    );
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(1);
  });

  it('builds atomic notification feed + UNREAD index transaction items without FilterExpression', () => {
    const createItems = buildNotificationCreateTransactionItems(TABLE_NAME, {
      institutionId: 'inst_mit',
      userId: 'usr_01',
      notificationId: 'ntf_01',
      title: 'Drive Open',
      message: 'Acme Cloud drive is open',
      createdAtIso: '2026-12-08T10:00:00.000Z',
    });
    expect(createItems).toHaveLength(2);
    expect(createItems[0]?.Put?.Item?.SK).toBe(
      'TIME#2026-12-08T10:00:00.000Z#NOTIF#ntf_01',
    );
    expect(createItems[1]?.Put?.Item?.SK).toBe(
      'UNREAD#2026-12-08T10:00:00.000Z#NOTIF#ntf_01',
    );

    const markReadItems = buildMarkNotificationReadTransactionItems(
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        userId: 'usr_01',
        notificationId: 'ntf_01',
        createdAtIso: '2026-12-08T10:00:00.000Z',
        readAtIso: '2026-12-08T11:00:00.000Z',
      },
    );
    expect(markReadItems).toHaveLength(2);
    expect(markReadItems[0]?.Update?.ConditionExpression).toBe(
      'attribute_exists(PK) AND isRead = :false',
    );
    expect(markReadItems[1]?.Delete?.Key?.SK).toBe(
      'UNREAD#2026-12-08T10:00:00.000Z#NOTIF#ntf_01',
    );
  });

  it('builds atomic application create & status transition transaction items with dashboard aggregates', () => {
    const createTx = buildApplicationCreateWithStatsTransactionItems(
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        applicationId: 'app_501',
        driveId: 'drv_101',
        studentId: 'usr_01',
        createdAtIso: '2026-12-08T10:00:00.000Z',
        resumeKey: 'institutions/inst_mit/users/usr_01/resumes/doc_1.pdf',
      },
    );
    expect(createTx).toHaveLength(4);
    expect(createTx[0]?.Put?.Item?.SK).toBe('APPLICANT#usr_01');
    expect(createTx[1]?.Put?.Item?.PK).toBe('INST#inst_mit#APP#app_501');
    expect(createTx[2]?.Update?.Key).toEqual({
      PK: 'INST#inst_mit#STATS',
      SK: 'APPS',
    });
    expect(createTx[3]?.Update?.Key).toEqual({
      PK: 'INST#inst_mit#STATS#DAILY',
      SK: 'DAY#2026-12-08',
    });

    const transitionTx = buildApplicationStatusUpdateWithStatsTransactionItems(
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        applicationId: 'app_501',
        driveId: 'drv_101',
        studentId: 'usr_01',
        fromStatus: 'APPLIED',
        toStatus: 'SHORTLISTED',
        expectedVersion: 1,
        createdAtIso: '2026-12-08T10:00:00.000Z',
        updatedAtIso: '2026-12-09T10:00:00.000Z',
      },
    );
    expect(transitionTx).toHaveLength(3);
    expect(transitionTx[0]?.Update?.ConditionExpression).toBe(
      'attribute_exists(PK) AND #status = :fromStatus AND #version = :expectedVersion',
    );
    expect(transitionTx[1]?.Update?.ExpressionAttributeValues?.[':dec']).toBe(
      -1,
    );
    expect(transitionTx[1]?.Update?.ExpressionAttributeValues?.[':inc']).toBe(
      1,
    );
  });
});
