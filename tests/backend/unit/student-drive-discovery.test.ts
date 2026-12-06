import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler } from '../../../backend/src/functions/drives/handler.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(
  method: string,
  rawPath: string,
  queryStringParameters?: Record<string, string>,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString: '',
    queryStringParameters,
    headers: { authorization: 'Bearer test-jwt' },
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
      requestId: 'req-stu-drv-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Student Drive Discovery & Eligibility APIs', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase5-discovery-cursor-secret-0123';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('lists OPEN institution drives for STUDENT with computed eligibility and hasApplied', async () => {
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
          branch: 'CSE',
          cgpa: 8.4,
          graduationYear: 2027,
        },
      })
      .resolvesOnce({ Item: undefined });

    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          driveId: 'drv_open',
          institutionId: 'inst_mit',
          title: 'SDE 2027',
          companyName: 'Acme Corp',
          description: 'Software Engineering drive',
          jobRole: 'SDE',
          location: 'Remote',
          packageLpa: 18,
          minCgpa: 7.5,
          allowedBranches: ['CSE', 'IT'],
          graduationYears: [2027],
          driveDate: '2027-03-01T09:00:00Z',
          applicationDeadline: '2099-02-20T23:59:59Z',
          status: 'OPEN',
          createdBy: 'tpo_1',
          version: 1,
          createdAt: '2027-01-01T00:00:00Z',
          updatedAt: '2027-01-01T00:00:00Z',
        },
      ],
    });

    const res = await handler(makeEvent('GET', '/v1/drives'), undefined, {
      tokenVerifier: {
        async verifyAccessToken() {
          return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
        },
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? '{}') as {
      items: Array<{
        driveId: string;
        hasApplied: boolean;
        eligibility: { eligible: boolean; reasons: string[] };
      }>;
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.hasApplied).toBe(false);
    expect(body.items[0]?.eligibility.eligible).toBe(true);
  });

  it('forbids STUDENT from querying DRAFT drives or accessing DRAFT drive details', async () => {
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

    const draftQueryRes = await handler(
      makeEvent('GET', '/v1/drives', { status: 'DRAFT' }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(draftQueryRes.statusCode).toBe(403);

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
          driveId: 'drv_draft',
          institutionId: 'inst_mit',
          status: 'DRAFT',
        },
      });

    const draftDetailRes = await handler(
      makeEvent('GET', '/v1/drives/drv_draft'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(draftDetailRes.statusCode).toBe(403);
  });

  it('evaluates /v1/drives/{driveId}/eligibility and blocks already-applied students cleanly', async () => {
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
          branch: 'CSE',
          cgpa: 7.0,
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
        Item: {
          applicationId: 'app_existing',
        },
      });

    const res = await handler(
      makeEvent('GET', '/v1/drives/drv_1/eligibility'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? '{}') as {
      eligible: boolean;
      hasApplied: boolean;
      reasons: string[];
    };
    expect(body.eligible).toBe(false);
    expect(body.hasApplied).toBe(true);
    expect(body.reasons.some((r) => r.includes('CGPA'))).toBe(true);
    expect(body.reasons.some((r) => r.includes('Already applied'))).toBe(true);
  });
});
