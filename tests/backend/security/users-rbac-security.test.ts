import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeSignedCursor } from '../../../backend/src/repositories/cursor.js';
import type { CognitoTokenVerifier } from '../../../backend/src/middleware/jwt-verifier.js';
import { UsersService } from '../../../backend/src/services/users-service.js';
import { handler as usersHandler } from '../../../backend/src/functions/users/handler.js';
import {
  ForbiddenError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';
import type { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';

const ddbMock = mockClient(DynamoDBDocumentClient);
const CURSOR_SECRET = 'test-cursor-hmac-secret-at-least-32-chars';

function makeUsersEvent(
  method: string,
  path: string,
  body?: unknown,
  authHeader?: string,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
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
      requestId: 'req-users-sec',
      routeKey: `${method} ${path}`,
      stage: 'dev',
      time: '07/Dec/2026:00:00:00 +0000',
      timeEpoch: 1796601600000,
    },
    isBase64Encoded: false,
  };
}

describe('Phase 4 RBAC, IDOR, cross-institution, and cursor security checks', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('blocks student/recruiter privilege escalation, IDOR, and cross-institution access with 403', async () => {
    const service = new UsersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      cognitoClient: {} as CognitoIdentityProviderClient,
      tableName: 'tbl',
      userPoolId: 'pool',
      cursorSecret: CURSOR_SECRET,
    });

    const student = {
      userId: 'usr_stu_1',
      institutionId: 'inst_mit',
      role: 'STUDENT' as const,
      accountStatus: 'ACTIVE' as const,
      email: 'asha@mit.edu',
    };

    // Student listing all users -> 403
    await expect(service.listUsers(student, {})).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    // Student approving recruiter -> 403
    await expect(
      service.updateUserStatus(
        student,
        'usr_rec_1',
        { accountStatus: 'ACTIVE' },
        'req-1',
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Student reading another student's profile (IDOR) -> 403
    // TPO reading user from different institution -> 403
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'usr_stu_2',
          institutionId: 'inst_mit',
          email: 'other@mit.edu',
          fullName: 'Other Student',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          userId: 'usr_stu_other',
          institutionId: 'inst_other',
          email: 'x@other.edu',
          fullName: 'Cross Tenant',
          role: 'STUDENT',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      });

    await expect(
      service.getUserProfile(student, 'usr_stu_2'),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      service.getUserProfile(
        {
          userId: 'usr_tpo_1',
          institutionId: 'inst_mit',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          email: 'tpo@mit.edu',
        },
        'usr_stu_other',
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects cross-institution and wrong-index cursors on GET /v1/users', async () => {
    const service = new UsersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      cognitoClient: {} as CognitoIdentityProviderClient,
      tableName: 'tbl',
      userPoolId: 'pool',
      cursorSecret: CURSOR_SECRET,
    });

    const tpo = {
      userId: 'usr_tpo_1',
      institutionId: 'inst_mit',
      role: 'TPO_ADMIN' as const,
      accountStatus: 'ACTIVE' as const,
      email: 'tpo@mit.edu',
    };

    const crossInstCursor = encodeSignedCursor({
      index: 'GSI2',
      partitionKey: 'INST#inst_other#USERS',
      lastEvaluatedKey: { PK: 'USER#1', SK: 'PROFILE' },
      secret: CURSOR_SECRET,
    });

    await expect(
      service.listUsers(tpo, { cursor: crossInstCursor }),
    ).rejects.toBeInstanceOf(ValidationError);

    const gsi2CursorUsedOnSearch = encodeSignedCursor({
      index: 'GSI2',
      partitionKey: 'INST#inst_mit#USERS',
      lastEvaluatedKey: { PK: 'USER#1', SK: 'PROFILE' },
      secret: CURSOR_SECRET,
    });

    await expect(
      service.listUsers(tpo, {
        search: 'Asha',
        cursor: gsi2CursorUsedOnSearch,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects unauthenticated requests at users Lambda handler boundary with 401', async () => {
    vi.stubEnv('DYNAMODB_TABLE_NAME', 'tbl');
    vi.stubEnv('COGNITO_USER_POOL_ID', 'ap-south-1_testpool');
    vi.stubEnv('COGNITO_CLIENT_ID', 'client_123');
    vi.stubEnv('CURSOR_HMAC_SECRET', CURSOR_SECRET);

    const verifier: CognitoTokenVerifier = {
      verifyAccessToken: vi.fn(async () => {
        throw new Error('Bad token');
      }),
    };

    const res = await usersHandler(
      makeUsersEvent('GET', '/v1/users'),
      undefined,
      { tokenVerifier: verifier },
    );
    expect(res.statusCode).toBe(401);

    vi.unstubAllEnvs();
  });
});
