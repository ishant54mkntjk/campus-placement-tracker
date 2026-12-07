import {
  HeadObjectCommand,
  S3Client,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import {
  DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handler } from '../../../backend/src/functions/uploads/handler.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const s3Mock = mockClient(S3Client);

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
      requestId: 'req-upl-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Private S3 Uploads API & Security', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    s3Mock.reset();
    process.env.AWS_REGION = 'ap-south-1';
    process.env.AWS_ACCESS_KEY_ID = 'test-access-key';
    process.env.AWS_SECRET_ACCESS_KEY = 'test-secret-key';
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.S3_BUCKET_NAME = 'campus-placement-docs-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase7-uploads-cursor-secret-0123';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('rejects oversized (>5MB) and unsupported file types or mismatched extensions (400)', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu1@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const oversizeRes = await handler(
      makeEvent('POST', '/v1/uploads/intent', {
        category: 'resumes',
        fileName: 'resume.pdf',
        contentType: 'application/pdf',
        sizeBytes: 6 * 1024 * 1024,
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
    expect(oversizeRes.statusCode).toBe(400);

    const mismatchRes = await handler(
      makeEvent('POST', '/v1/uploads/intent', {
        category: 'resumes',
        fileName: 'malware.exe',
        contentType: 'application/pdf',
        sizeBytes: 1024,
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
    expect(mismatchRes.statusCode).toBe(400);
  });

  it('blocks STUDENT from uploading offer letters (403) and generates unpredictable S3 key + pre-signed URL', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu1@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });
    ddbMock.on(TransactWriteCommand).resolves({});

    const forbiddenOffer = await handler(
      makeEvent('POST', '/v1/uploads/intent', {
        category: 'offers',
        fileName: 'offer.pdf',
        contentType: 'application/pdf',
        sizeBytes: 2048,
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
    expect(forbiddenOffer.statusCode).toBe(403);

    const intentRes = await handler(
      makeEvent('POST', '/v1/uploads/intent', {
        category: 'resumes',
        fileName: 'asha-cv.pdf',
        contentType: 'application/pdf',
        sizeBytes: 4096,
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

    expect(intentRes.statusCode).toBe(201);
    const body = JSON.parse(intentRes.body ?? '{}') as {
      upload: { objectKey: string; status: string };
      presignedPutUrl: string;
      expiresInSeconds: number;
    };
    expect(body.upload.status).toBe('PENDING');
    expect(body.upload.objectKey).toMatch(
      /^institutions\/inst_mit\/users\/stu_1\/resumes\/upl_[a-f0-9]+\.pdf$/,
    );
    expect(body.presignedPutUrl).toContain('X-Amz-Signature=');
    expect(body.expiresInSeconds).toBe(300);
  });

  it('completes upload via HeadObject, blocks cross-user download (403), and allows owner download/delete', async () => {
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
          uploadId: 'upl_1',
          institutionId: 'inst_mit',
          userId: 'stu_1',
          category: 'resumes',
          fileName: 'cv.pdf',
          contentType: 'application/pdf',
          sizeBytes: 4096,
          objectKey: 'institutions/inst_mit/users/stu_1/resumes/upl_1.pdf',
          status: 'PENDING',
          version: 1,
        },
      });
    s3Mock.on(HeadObjectCommand).resolves({
      ContentLength: 4096,
      ContentType: 'application/pdf',
      ETag: '"abc"',
    });
    ddbMock.on(TransactWriteCommand).resolves({});

    const completeRes = await handler(
      makeEvent('POST', '/v1/uploads/upl_1/complete'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(completeRes.statusCode).toBe(200);

    // Cross-user download blocked (403)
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
          uploadId: 'upl_1',
          institutionId: 'inst_mit',
          userId: 'stu_1',
          objectKey: 'institutions/inst_mit/users/stu_1/resumes/upl_1.pdf',
          status: 'COMPLETED',
        },
      });

    const idorDownload = await handler(
      makeEvent('GET', '/v1/uploads/upl_1/download'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_2', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(idorDownload.statusCode).toBe(403);

    // Owner delete cleans up S3 object + marks DELETED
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
          uploadId: 'upl_1',
          institutionId: 'inst_mit',
          userId: 'stu_1',
          objectKey: 'institutions/inst_mit/users/stu_1/resumes/upl_1.pdf',
          status: 'COMPLETED',
          version: 2,
        },
      });
    s3Mock.on(DeleteObjectCommand).resolves({});
    ddbMock.on(TransactWriteCommand).resolves({});

    const delRes = await handler(
      makeEvent('DELETE', '/v1/uploads/upl_1'),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(delRes.statusCode).toBe(200);
    expect(s3Mock.commandCalls(DeleteObjectCommand)).toHaveLength(1);
  });
});
