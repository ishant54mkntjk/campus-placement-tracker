import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handler as authHandler } from '../../../backend/src/functions/auth/handler.js';
import {
  authenticateRequest,
  type CognitoTokenVerifier,
} from '../../../backend/src/middleware/jwt-verifier.js';
import {
  ForbiddenError,
  UnauthorizedError,
} from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeAuthEvent(
  routeKey: string,
  method: string,
  path: string,
  body?: unknown,
  authHeader?: string,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey,
    rawPath: path,
    rawQueryString: '',
    headers: authHeader ? { authorization: authHeader } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'localhost',
      domainPrefix: 'localhost',
      http: {
        method,
        path,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest',
      },
      requestId: 'req-sec-auth',
      routeKey,
      stage: 'dev',
      time: '07/Dec/2026:00:00:00 +0000',
      timeEpoch: 1796601600000,
    },
    isBase64Encoded: false,
  };
}

describe('Phase 3 auth security checks (JWT, disabled users, XSS-like inputs, handler validation)', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('rejects missing, malformed, wrong-issuer/audience, or expired JWTs with 401', async () => {
    const verifier: CognitoTokenVerifier = {
      verifyAccessToken: vi.fn(async (token) => {
        if (token === 'expired-jwt') {
          throw new Error('Token expired');
        }
        if (token === 'wrong-issuer-jwt') {
          throw new Error('Unexpected issuer');
        }
        return {
          sub: 'sub_1',
          clientId: 'client_1',
          exp: Math.floor(Date.now() / 1000) + 600,
        };
      }),
    };

    for (const badHeader of [
      undefined,
      '',
      'Basic abc',
      'Bearer ',
      'Bearer expired-jwt',
      'Bearer wrong-issuer-jwt',
    ]) {
      await expect(
        authenticateRequest({
          authorizationHeader: badHeader,
          docClient: ddbMock as unknown as DynamoDBDocumentClient,
          tableName: 'tbl',
          tokenVerifier: verifier,
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    }
  });

  it('rejects disabled or missing DynamoDB users even when JWT signature is valid', async () => {
    const verifier: CognitoTokenVerifier = {
      verifyAccessToken: vi.fn(async () => ({
        sub: 'sub_disabled',
        clientId: 'client_1',
        exp: Math.floor(Date.now() / 1000) + 600,
      })),
    };

    ddbMock
      .on(GetCommand)
      .resolvesOnce({ Item: undefined })
      .resolvesOnce({
        Item: {
          userId: 'sub_disabled',
          institutionId: 'inst_default',
          email: 'disabled@campus.edu',
          role: 'STUDENT',
          accountStatus: 'DISABLED',
          emailVerified: true,
        },
      });
    await expect(
      authenticateRequest({
        authorizationHeader: 'Bearer good-jwt',
        docClient: ddbMock as unknown as DynamoDBDocumentClient,
        tableName: 'tbl',
        tokenVerifier: verifier,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    await expect(
      authenticateRequest({
        authorizationHeader: 'Bearer good-jwt',
        docClient: ddbMock as unknown as DynamoDBDocumentClient,
        tableName: 'tbl',
        tokenVerifier: verifier,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects TPO_ADMIN self-assignment and XSS/injection-like inputs at the HTTP handler boundary', async () => {
    vi.stubEnv('DYNAMODB_TABLE_NAME', 'tbl');
    vi.stubEnv('COGNITO_USER_POOL_ID', 'ap-south-1_testpool');
    vi.stubEnv('COGNITO_CLIENT_ID', 'client_123');

    const resAdmin = await authHandler(
      makeAuthEvent('POST /v1/auth/register', 'POST', '/v1/auth/register', {
        email: 'admin@campus.edu',
        fullName: 'Attacker',
        role: 'TPO_ADMIN',
      }),
    );
    expect(resAdmin.statusCode).toBe(400);

    const resXss = await authHandler(
      makeAuthEvent('POST /v1/auth/register', 'POST', '/v1/auth/register', {
        email: 'stu@campus.edu',
        fullName: '<script>alert(1)</script>',
        role: 'STUDENT',
      }),
    );
    expect(resXss.statusCode).toBe(400);

    const resUnauthMe = await authHandler(
      makeAuthEvent('GET /v1/auth/me', 'GET', '/v1/auth/me'),
    );
    expect(resUnauthMe.statusCode).toBe(401);

    vi.unstubAllEnvs();
  });
});
