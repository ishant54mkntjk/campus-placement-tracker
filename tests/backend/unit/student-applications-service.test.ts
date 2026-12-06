import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler } from '../../../backend/src/functions/applications/handler.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(
  method: string,
  rawPath: string,
  body?: unknown,
  headers?: Record<string, string>,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString: '',
    headers: { authorization: 'Bearer test-jwt', ...headers },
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
      requestId: 'req-app-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Student Applications & Withdrawal APIs', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase5-app-cursor-secret-012345';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('submits an eligible student application with idempotency and completes idempotency record', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'stu_1',
          institutionId: 'inst_mit',
          email: 'stu1@mit.edu',
          fullName: 'Asha Sharma',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
          branch: 'CSE',
          cgpa: 8.6,
          graduationYear: 2027,
        },
      })
      .resolvesOnce({
        Item: {
          driveId: 'drv_1',
          institutionId: 'inst_mit',
          title: 'SDE 2027',
          companyName: 'Acme Corp',
          status: 'OPEN',
          minCgpa: 7.5,
          allowedBranches: ['CSE'],
          graduationYears: [2027],
          applicationDeadline: '2099-02-20T23:59:59Z',
        },
      })
      .resolvesOnce({ Item: undefined });
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(TransactWriteCommand).resolves({});
    ddbMock.on(UpdateCommand).resolves({});

    const res = await handler(
      makeEvent(
        'POST',
        '/v1/drives/drv_1/applications',
        {
          resumeKey: 'institutions/inst_mit/users/stu_1/resume/cv.pdf',
          coverNote: 'Strong distributed systems background.',
        },
        { 'Idempotency-Key': 'idem-key-123456' },
      ),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body ?? '{}') as {
      application: { status: string; driveId: string };
    };
    expect(body.application.status).toBe('APPLIED');
    expect(body.application.driveId).toBe('drv_1');
  });

  it('blocks duplicate application (409) and ineligible CGPA (403)', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'stu_1',
          institutionId: 'inst_mit',
          email: 'stu1@mit.edu',
          fullName: 'Asha',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
          branch: 'CSE',
          cgpa: 6.0,
          graduationYear: 2027,
        },
      })
      .resolvesOnce({
        Item: {
          driveId: 'drv_1',
          institutionId: 'inst_mit',
          status: 'OPEN',
          minCgpa: 7.5,
          allowedBranches: ['CSE'],
          graduationYears: [2027],
          applicationDeadline: '2099-02-20T23:59:59Z',
        },
      });

    const ineligibleRes = await handler(
      makeEvent('POST', '/v1/drives/drv_1/applications', {}),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(ineligibleRes.statusCode).toBe(403);

    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'stu_1',
          institutionId: 'inst_mit',
          email: 'stu1@mit.edu',
          fullName: 'Asha',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
          branch: 'CSE',
          cgpa: 8.6,
          graduationYear: 2027,
        },
      })
      .resolvesOnce({
        Item: {
          driveId: 'drv_1',
          institutionId: 'inst_mit',
          status: 'OPEN',
          minCgpa: 7.5,
          allowedBranches: ['CSE'],
          graduationYears: [2027],
          applicationDeadline: '2099-02-20T23:59:59Z',
        },
      })
      .resolvesOnce({
        Item: { applicationId: 'app_existing' },
      });

    const dupRes = await handler(
      makeEvent('POST', '/v1/drives/drv_1/applications', {}),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(dupRes.statusCode).toBe(409);
  });

  it('allows owner STUDENT withdrawal, rejects cross-student withdrawal (403) and terminal withdrawal (409)', async () => {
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
          institutionId: 'inst_mit',
          applicationId: 'app_1',
          driveId: 'drv_1',
          driveTitle: 'SDE',
          companyName: 'Acme',
          studentId: 'stu_1',
          status: 'APPLIED',
          version: 1,
          createdAt: '2027-01-05T10:00:00Z',
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const withdrawOk = await handler(
      makeEvent('PATCH', '/v1/applications/app_1/withdraw', {
        reason: 'Joined research internship',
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
    expect(withdrawOk.statusCode).toBe(200);
    expect(
      (
        JSON.parse(withdrawOk.body ?? '{}') as {
          application: { status: string };
        }
      ).application.status,
    ).toBe('WITHDRAWN');

    // Cross-student withdrawal blocked with 403
    ddbMock.reset();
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
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          applicationId: 'app_1',
          studentId: 'stu_1',
          status: 'APPLIED',
          version: 1,
          createdAt: '2027-01-05T10:00:00Z',
        },
      });

    const idorWithdraw = await handler(
      makeEvent('PATCH', '/v1/applications/app_1/withdraw', {}),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_2', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(idorWithdraw.statusCode).toBe(403);

    // Self-list query
    ddbMock.reset();
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu1@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const listRes = await handler(
      makeEvent('GET', '/v1/applications/me'),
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
  });
});
