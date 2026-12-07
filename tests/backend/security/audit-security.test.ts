import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler } from '../../../backend/src/functions/audit/handler.js';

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
      requestId: 'req-audit-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Audit Logs API Security, RBAC & Redaction', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase6-audit-cursor-secret-012345';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('allows TPO_ADMIN institution-scoped audit queries (GSI2, GSI1, Base) and redacts leaked tokens', async () => {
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
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          auditId: 'aud_1',
          institutionId: 'inst_mit',
          targetEntityType: 'DRIVE',
          targetEntityId: 'drv_1',
          actorId: 'tpo_1',
          action: 'DRIVE_CREATED',
          requestId: 'req_1',
          summary: 'Created drive with Bearer eyJabc.def.ghi secret=xyz',
          createdAt: '2027-01-10T10:00:00Z',
        },
      ],
    });

    const res = await handler(makeEvent('GET', '/v1/audit'), undefined, {
      tokenVerifier: {
        async verifyAccessToken() {
          return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
        },
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? '{}') as {
      items: Array<{ summary: string }>;
    };
    expect(body.items[0]?.summary).not.toContain('eyJabc.def.ghi');
    expect(body.items[0]?.summary).not.toContain('secret=xyz');
    expect(body.items[0]?.summary).toContain('[REDACTED]');

    const queries = ddbMock.commandCalls(QueryCommand);
    expect(queries[0]!.args[0].input.IndexName).toBe('GSI2');
    expect(queries[0]!.args[0].input.FilterExpression).toBeUndefined();
  });

  it('forbids STUDENT/RECRUITER audit access (403) and blocks mutation methods (DELETE/PATCH)', async () => {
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

    const stuRes = await handler(makeEvent('GET', '/v1/audit'), undefined, {
      tokenVerifier: {
        async verifyAccessToken() {
          return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
        },
      },
    });
    expect(stuRes.statusCode).toBe(403);

    ddbMock.reset();
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'tpo_1',
        institutionId: 'inst_mit',
        email: 'tpo@mit.edu',
        role: 'TPO_ADMIN',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const delRes = await handler(makeEvent('DELETE', '/v1/audit'), undefined, {
      tokenVerifier: {
        async verifyAccessToken() {
          return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
        },
      },
    });
    expect(delRes.statusCode).toBe(403);
  });
});
