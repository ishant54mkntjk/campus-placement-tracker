import {
  DynamoDBDocumentClient,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createNotificationsBatch,
  getUnreadNotificationCount,
  listNotificationsByUser,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../../../backend/src/repositories/notification-repository.js';
import { ValidationError } from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const TABLE_NAME = 'CampusPlacementTable-test';
const CURSOR_SECRET = 'phase6-notif-cursor-secret-012345';

describe('Notification DynamoDB repository', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('creates feed and unread index items transactionally in chunks', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const items = await createNotificationsBatch(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      [
        {
          institutionId: 'inst_mit',
          userId: 'stu_1',
          notificationId: 'notif_1',
          eventType: 'DRIVE_PUBLISHED',
          title: 'New Drive Published',
          message: 'Acme Corp SDE 2027 is now OPEN.',
          entityKind: 'DRIVE',
          entityId: 'drv_1',
          createdAtIso: '2027-01-10T10:00:00Z',
        },
      ],
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.PK).toBe('INST#inst_mit#USER#stu_1#NOTIFS');
    expect(items[0]?.SK).toBe('TIME#2027-01-10T10:00:00Z#NOTIF#notif_1');

    const tx = ddbMock.commandCalls(TransactWriteCommand);
    expect(tx).toHaveLength(1);
    expect(tx[0]!.args[0].input.TransactItems).toHaveLength(2);
  });

  it('queries TIME# vs UNREAD# with zero FilterExpression and binds cursor to user partition', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({
        Items: [
          {
            notificationId: 'notif_1',
            title: 'Test',
            createdAt: '2027-01-10T10:00:00Z',
          },
        ],
        LastEvaluatedKey: {
          PK: 'INST#inst_mit#USER#stu_1#NOTIFS',
          SK: 'TIME#2027-01-10T10:00:00Z#NOTIF#notif_1',
        },
      })
      .resolvesOnce({
        Items: [],
      });

    const page1 = await listNotificationsByUser(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        userId: 'stu_1',
        unreadOnly: false,
        limit: 20,
        cursorSecret: CURSOR_SECRET,
      },
    );
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).toBeDefined();

    // Cross-user cursor replay must fail
    await expect(
      listNotificationsByUser(
        ddbMock as unknown as DynamoDBDocumentClient,
        TABLE_NAME,
        {
          institutionId: 'inst_mit',
          userId: 'stu_2',
          unreadOnly: false,
          limit: 20,
          cursor: page1.nextCursor,
          cursorSecret: CURSOR_SECRET,
        },
      ),
    ).rejects.toThrow(ValidationError);

    await listNotificationsByUser(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        userId: 'stu_1',
        unreadOnly: true,
        limit: 20,
        cursorSecret: CURSOR_SECRET,
      },
    );

    const queries = ddbMock.commandCalls(QueryCommand);
    expect(queries[0]!.args[0].input.FilterExpression).toBeUndefined();
    expect(
      queries[1]!.args[0].input.ExpressionAttributeValues?.[':skPrefix'],
    ).toBe('UNREAD#');
  });

  it('counts unread notifications via Select COUNT and marks single/all as read transactionally', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Count: 3 })
      .resolvesOnce({
        Items: [
          {
            notificationId: 'notif_1',
            createdAt: '2027-01-10T10:00:00Z',
          },
          {
            notificationId: 'notif_2',
            createdAt: '2027-01-10T10:05:00Z',
          },
        ],
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const count = await getUnreadNotificationCount(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      'inst_mit',
      'stu_1',
    );
    expect(count).toBe(3);

    await markNotificationAsRead(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        userId: 'stu_1',
        notificationId: 'notif_1',
        createdAtIso: '2027-01-10T10:00:00Z',
        readAtIso: '2027-01-10T11:00:00Z',
      },
    );

    const cleared = await markAllNotificationsAsRead(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        userId: 'stu_1',
        readAtIso: '2027-01-10T11:05:00Z',
      },
    );
    expect(cleared).toBe(2);
  });
});
