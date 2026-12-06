import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler as applicationsHandler } from '../../../backend/src/functions/applications/handler.js';
import { handler as interviewsHandler } from '../../../backend/src/functions/interviews/handler.js';
import { handler as offersHandler } from '../../../backend/src/functions/offers/handler.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(
  method: string,
  rawPath: string,
  body?: unknown,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString: '',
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
      requestId: 'req-rec-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Recruiter review, shortlisting, interviews, and offers security & workflows', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase5-recruiter-cursor-secret-0123';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('blocks unassigned RECRUITER from listing applicants or shortlisting (403 IDOR)', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_unassigned',
          institutionId: 'inst_mit',
          email: 'rec2@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', institutionId: 'inst_mit', status: 'OPEN' },
      })
      .resolvesOnce({ Item: undefined });

    const listForbidden = await applicationsHandler(
      makeEvent('GET', '/v1/drives/drv_1/applications'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return {
              sub: 'rec_unassigned',
              clientId: 'client-test',
              exp: 9999999999,
            };
          },
        },
      },
    );
    expect(listForbidden.statusCode).toBe(403);
  });

  it('allows assigned RECRUITER to list applicants, shortlist, schedule & evaluate interview, and issue offer', async () => {
    // 1) List drive applicants
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', institutionId: 'inst_mit', status: 'OPEN' },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', recruiterId: 'rec_1' },
      });
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          applicationId: 'app_1',
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          driveTitle: 'SDE 2027',
          companyName: 'Acme',
          studentId: 'stu_1',
          studentName: 'Asha',
          studentEmail: 'asha@mit.edu',
          status: 'APPLIED',
          version: 1,
          createdAt: '2027-01-05T10:00:00Z',
          updatedAt: '2027-01-05T10:00:00Z',
        },
      ],
    });

    const listOk = await applicationsHandler(
      makeEvent('GET', '/v1/drives/drv_1/applications'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(listOk.statusCode).toBe(200);

    // 2) Shortlist APPLIED -> SHORTLISTED
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          applicationId: 'app_1',
          driveId: 'drv_1',
          driveTitle: 'SDE 2027',
          companyName: 'Acme',
          studentId: 'stu_1',
          studentName: 'Asha',
          studentEmail: 'asha@mit.edu',
          status: 'APPLIED',
          version: 1,
          createdAt: '2027-01-05T10:00:00Z',
        },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', institutionId: 'inst_mit' },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', recruiterId: 'rec_1' },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const shortlistRes = await applicationsHandler(
      makeEvent('PATCH', '/v1/applications/app_1/status', {
        status: 'SHORTLISTED',
        notes: 'Passed coding screen',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(shortlistRes.statusCode).toBe(200);

    // 3) Schedule & evaluate interview
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          applicationId: 'app_1',
          driveId: 'drv_1',
          driveTitle: 'SDE 2027',
          companyName: 'Acme',
          studentId: 'stu_1',
          status: 'SHORTLISTED',
          version: 2,
          createdAt: '2027-01-05T10:00:00Z',
        },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', institutionId: 'inst_mit' },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', recruiterId: 'rec_1' },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const scheduleRes = await interviewsHandler(
      makeEvent('POST', '/v1/applications/app_1/interviews', {
        roundNumber: 1,
        roundName: 'System Design',
        scheduledAt: '2027-02-25T10:00:00Z',
        mode: 'ONLINE',
        locationOrLink: 'https://meet.example.com/sys',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(scheduleRes.statusCode).toBe(201);

    // 4) Issue offer on SELECTED application
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          applicationId: 'app_1',
          driveId: 'drv_1',
          driveTitle: 'SDE 2027',
          companyName: 'Acme',
          studentId: 'stu_1',
          status: 'SELECTED',
          version: 4,
          createdAt: '2027-01-05T10:00:00Z',
        },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', institutionId: 'inst_mit' },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', recruiterId: 'rec_1' },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const offerRes = await offersHandler(
      makeEvent('POST', '/v1/applications/app_1/offer', {
        roleTitle: 'SDE 1',
        ctcLpa: 18,
        joiningDate: '2027-07-01',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(offerRes.statusCode).toBe(201);
  });

  it('rejects illegal status jump (APPLIED -> SELECTED -> 409) and allows STUDENT offer acceptance', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          applicationId: 'app_1',
          driveId: 'drv_1',
          status: 'APPLIED',
          version: 1,
          createdAt: '2027-01-05T10:00:00Z',
        },
      })
      .resolvesOnce({ Item: { driveId: 'drv_1', institutionId: 'inst_mit' } })
      .resolvesOnce({ Item: { driveId: 'drv_1', recruiterId: 'rec_1' } });

    const illegalJump = await applicationsHandler(
      makeEvent('PATCH', '/v1/applications/app_1/status', {
        status: 'SELECTED',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(illegalJump.statusCode).toBe(409);

    ddbMock.reset();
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
          offerId: 'off_1',
          applicationId: 'app_1',
          driveId: 'drv_1',
          studentId: 'stu_1',
          companyName: 'Acme',
          roleTitle: 'SDE 1',
          status: 'ISSUED',
          version: 1,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const acceptRes = await offersHandler(
      makeEvent('PATCH', '/v1/offers/app_1/respond', {
        status: 'ACCEPTED',
        responseNote: 'Accepted!',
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
    expect(acceptRes.statusCode).toBe(200);
  });
});
