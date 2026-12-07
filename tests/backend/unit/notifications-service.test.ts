import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler } from '../../../backend/src/functions/notifications/handler.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(
  method: string,
  rawPath: string,
  body?: unknown,
  queryStringParameters?: Record<string, string>,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString: '',
    queryStringParameters,
    headers: { authorization: 'Bearer test-jwt' },
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-id',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method,
        path: rawPath,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest',
      },
      requestId: 'req-notif-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Notifications Lambda API', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase6-notif-api-cursor-secret-01';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('lists notifications with unreadCount and marks a notification as read', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'stu_1',
          institutionId: 'inst_mit',
          email: 'stu1@mit.edu',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          userId: 'stu_1',
          institutionId: 'inst_mit',
          email: 'stu1@mit.edu',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          notificationId: 'notif_1',
          institutionId: 'inst_mit',
          userId: 'stu_1',
          title: 'Shortlisted',
          message: 'You were shortlisted',
          isRead: false,
          createdAt: '2027-01-10T10:00:00Z',
        },
      });

    ddbMock
      .on(QueryCommand)
      .resolvesOnce({
        Items: [
          {
            notificationId: 'notif_1',
            title: 'Shortlisted',
            isRead: false,
            createdAt: '2027-01-10T10:00:00Z',
          },
        ],
      })
      .resolvesOnce({ Count: 1 })
      .resolvesOnce({ Count: 0 });
    ddbMock.on(TransactWriteCommand).resolves({});

    const listRes = await handler(
      makeEvent('GET', '/v1/notifications'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body ?? '{}') as {
      items: unknown[];
      unreadCount: number;
    };
    expect(listBody.items).toHaveLength(1);
    expect(listBody.unreadCount).toBe(1);

    const readRes = await handler(
      makeEvent('PATCH', '/v1/notifications/notif_1/read', {
        createdAt: '2027-01-10T10:00:00Z',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(readRes.statusCode).toBe(200);
    const readBody = JSON.parse(readRes.body ?? '{}') as {
      notification: { isRead: boolean };
      unreadCount: number;
    };
    expect(readBody.notification.isRead).toBe(true);
    expect(readBody.unreadCount).toBe(0);
  });

  it('returns 404 when marking another user or missing notification as read', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'stu_2',
          institutionId: 'inst_mit',
          email: 'stu2@mit.edu',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({ Item: undefined });

    const res = await handler(
      makeEvent('PATCH', '/v1/notifications/notif_1/read', {
        createdAt: '2027-01-10T10:00:00Z',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_2', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(res.statusCode).toBe(404);
  });
});
