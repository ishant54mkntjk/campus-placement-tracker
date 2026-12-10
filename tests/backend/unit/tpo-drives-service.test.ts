import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler } from '../../../backend/src/functions/drives/handler.js';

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
      requestId: 'req-drv-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('TPO Drives API & RBAC enforcement', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase5-drives-cursor-secret-012345';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('creates a drive with assigned ACTIVE recruiter when called by TPO_ADMIN', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          fullName: 'Riya HR',
          email: 'riya@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const res = await handler(
      makeEvent('POST', '/v1/drives', {
        title: 'Acme SDE 2027',
        companyName: 'Acme Corp',
        description: 'Campus placement drive for SDE roles.',
        jobRole: 'SDE 1',
        location: 'Bengaluru',
        packageLpa: 18,
        minCgpa: 7.5,
        allowedBranches: ['CSE'],
        graduationYears: [2027],
        driveDate: '2027-02-20T09:00:00Z',
        applicationDeadline: '2027-02-15T23:59:59Z',
        recruiterIds: ['rec_1'],
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body ?? '{}') as {
      drive: { status: string; companyName: string };
      recruiters: Array<{ recruiterId: string }>;
    };
    expect(body.drive.status).toBe('DRAFT');
    expect(body.drive.companyName).toBe('Acme Corp');
    expect(body.recruiters[0]?.recruiterId).toBe('rec_1');
  });

  it('blocks STUDENT or cross-institution RECRUITER assignment with 403', async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const studentCreateRes = await handler(
      makeEvent('POST', '/v1/drives', {
        title: 'Acme SDE',
        companyName: 'Acme Corp',
        description: 'Campus placement drive for SDE roles.',
        jobRole: 'SDE 1',
        location: 'Bengaluru',
        packageLpa: 18,
        driveDate: '2027-02-20T09:00:00Z',
        applicationDeadline: '2027-02-15T23:59:59Z',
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
    expect(studentCreateRes.statusCode).toBe(403);

    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          title: 'Drive 1',
          companyName: 'Acme',
          driveDate: '2027-02-20T09:00:00Z',
          applicationDeadline: '2027-02-15T23:59:59Z',
          status: 'DRAFT',
          version: 1,
        },
      })
      .resolvesOnce({
        Item: {
          userId: 'rec_other',
          institutionId: 'inst_other',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
        },
      });

    const crossInstAssignRes = await handler(
      makeEvent('POST', '/v1/drives/drv_1/recruiters', {
        recruiterIds: ['rec_other'],
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(crossInstAssignRes.statusCode).toBe(403);
  });

  it('transitions drive status DRAFT -> OPEN and blocks RECRUITER from unassigned drive detail', async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          title: 'Drive 1',
          companyName: 'Acme',
          driveDate: '2027-02-20T09:00:00Z',
          applicationDeadline: '2027-02-15T23:59:59Z',
          status: 'DRAFT',
          version: 1,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const statusRes = await handler(
      makeEvent('PATCH', '/v1/drives/drv_1/status', {
        status: 'OPEN',
        reason: 'Approved by placement cell',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(statusRes.statusCode).toBe(200);
    expect(
      (JSON.parse(statusRes.body ?? '{}') as { drive: { status: string } })
        .drive.status,
    ).toBe('OPEN');

    // Recruiter without assignment gets 403
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_unassigned',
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
          driveId: 'drv_1',
          status: 'OPEN',
        },
      })
      .resolvesOnce({ Item: undefined });
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const forbiddenDetail = await handler(
      makeEvent('GET', '/v1/drives/drv_1'),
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
    expect(forbiddenDetail.statusCode).toBe(403);
  });

  it('rejects email-formatted recruiterIds (400) and invalid status transitions (409)', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        userId: 'tpo_1',
        institutionId: 'inst_mit',
        email: 'tpo@mit.edu',
        role: 'TPO_ADMIN',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const badRecruiterRes = await handler(
      makeEvent('POST', '/v1/drives/drv_1/recruiters', {
        recruiterIds: ['ishant3010y@gmail.com'],
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(badRecruiterRes.statusCode).toBe(400);
    expect(badRecruiterRes.body).toContain('VALIDATION_ERROR');
    expect(badRecruiterRes.body).toContain('recruiterIds.0');

    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          status: 'OPEN',
          version: 2,
          driveDate: '2027-02-20T09:00:00Z',
          companyName: 'Acme Corp',
        },
      });

    const conflictStatusRes = await handler(
      makeEvent('PATCH', '/v1/drives/drv_1/status', { status: 'OPEN' }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(conflictStatusRes.statusCode).toBe(409);
    expect(conflictStatusRes.body).toContain('CONFLICT');
  });

  it('hard-deletes CLOSED drive with no dependencies, soft-archives drive with applications/payments, blocks OPEN drive deletion, and enforces TPO_ADMIN role', async () => {
    // 1. Non-TPO_ADMIN (STUDENT) gets 403
    ddbMock.reset();
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });
    const studentDeleteRes = await handler(
      makeEvent('DELETE', '/v1/drives/drv_1'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(studentDeleteRes.statusCode).toBe(403);

    // 2. OPEN drive deletion is blocked with 409
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_open',
          title: 'Open Drive',
          status: 'OPEN',
          version: 2,
        },
      });
    const openDeleteRes = await handler(
      makeEvent('DELETE', '/v1/drives/drv_open'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(openDeleteRes.statusCode).toBe(409);

    // 3. CLOSED drive with no applications or payments -> HARD_DELETE
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_closed_clean',
          title: 'Clean Closed Drive',
          status: 'CLOSED',
          version: 3,
        },
      })
      .resolvesOnce({ Item: undefined }); // PAYMENT_GUARD absent
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [] }) // APPLICANT#
      .resolvesOnce({ Items: [] }) // APPS GSI2
      .resolvesOnce({ Items: [] }); // listDriveRecruiters
    ddbMock.on(TransactWriteCommand).resolves({});

    const hardDeleteRes = await handler(
      makeEvent('DELETE', '/v1/drives/drv_closed_clean'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(hardDeleteRes.statusCode).toBe(200);
    expect(
      (JSON.parse(hardDeleteRes.body ?? '{}') as { deletionMode: string })
        .deletionMode,
    ).toBe('HARD_DELETE');

    // 4. CLOSED drive with payment guard / applications -> SOFT_DELETE (archive)
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_with_apps',
          title: 'Busy Closed Drive',
          status: 'CLOSED',
          version: 3,
        },
      })
      .resolvesOnce({
        Item: { PK: 'INST#inst_mit#DRIVE#drv_with_apps', SK: 'PAYMENT_GUARD' },
      });
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    ddbMock.on(TransactWriteCommand).resolves({});

    const softDeleteRes = await handler(
      makeEvent('DELETE', '/v1/drives/drv_with_apps'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(softDeleteRes.statusCode).toBe(200);
    expect(
      (JSON.parse(softDeleteRes.body ?? '{}') as { deletionMode: string })
        .deletionMode,
    ).toBe('SOFT_DELETE');
  });
});
