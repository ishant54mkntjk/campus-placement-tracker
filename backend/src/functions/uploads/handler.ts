import crypto from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import { createS3Client } from '../../integrations/s3/client.js';
import {
  authenticateRequest,
  createCognitoJwtVerifier,
  type CognitoTokenVerifier,
} from '../../middleware/jwt-verifier.js';
import { createDynamoDbClients } from '../../repositories/dynamodb-client.js';
import { UploadsService } from '../../services/uploads-service.js';
import { parseBackendEnv } from '../../shared/config/env.js';
import {
  NotFoundError,
  ValidationError,
} from '../../shared/errors/app-error.js';
import { createLogger } from '../../shared/logger/logger.js';
import {
  errorResponse,
  successResponse,
} from '../../shared/response/api-response.js';

export interface UploadsHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: UploadsService;
}

function parseJsonBody(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('Invalid JSON request body');
  }
}

function getAuthorizationHeader(
  event: APIGatewayProxyEventV2,
): string | undefined {
  for (const [k, v] of Object.entries(event.headers ?? {})) {
    if (k.toLowerCase() === 'authorization') return v;
  }
  return undefined;
}

export async function handler(
  event: APIGatewayProxyEventV2,
  context?: Partial<Context>,
  overrides?: UploadsHandlerOverrides,
): Promise<APIGatewayProxyStructuredResultV2> {
  const requestId =
    event.requestContext?.requestId ||
    context?.awsRequestId ||
    crypto.randomUUID();
  const env = parseBackendEnv();
  const logger = createLogger(env.LOG_LEVEL);

  try {
    if (
      !env.DYNAMODB_TABLE_NAME ||
      !env.S3_BUCKET_NAME ||
      !env.COGNITO_USER_POOL_ID ||
      !env.COGNITO_CLIENT_ID ||
      !env.CURSOR_HMAC_SECRET
    ) {
      throw new Error(
        'Missing required DYNAMODB_TABLE_NAME, S3_BUCKET_NAME, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID, or CURSOR_HMAC_SECRET',
      );
    }

    const { docClient } = createDynamoDbClients(env.AWS_REGION);
    const tokenVerifier =
      overrides?.tokenVerifier ??
      createCognitoJwtVerifier(env.COGNITO_USER_POOL_ID, env.COGNITO_CLIENT_ID);

    const auth = await authenticateRequest({
      authorizationHeader: getAuthorizationHeader(event),
      docClient,
      tableName: env.DYNAMODB_TABLE_NAME,
      tokenVerifier,
    });

    const service =
      overrides?.service ??
      new UploadsService({
        docClient,
        s3Client: createS3Client(env.AWS_REGION),
        tableName: env.DYNAMODB_TABLE_NAME,
        bucketName: env.S3_BUCKET_NAME,
        cursorSecret: env.CURSOR_HMAC_SECRET,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    if (method === 'POST' && normalizedPath === '/v1/uploads/intent') {
      const res = await service.createUploadIntent(
        auth.actor,
        parseJsonBody(event),
        requestId,
      );
      return successResponse(201, res);
    }

    if (method === 'GET' && normalizedPath === '/v1/uploads/me') {
      const res = await service.listMyUploads(
        auth.actor,
        event.queryStringParameters ?? {},
      );
      return successResponse(200, res);
    }

    const completeMatch = /^\/v1\/uploads\/([A-Za-z0-9_-]+)\/complete$/.exec(
      normalizedPath,
    );
    if (method === 'POST' && completeMatch?.[1]) {
      const res = await service.completeUpload(
        auth.actor,
        completeMatch[1],
        requestId,
      );
      return successResponse(200, res);
    }

    const downloadMatch = /^\/v1\/uploads\/([A-Za-z0-9_-]+)\/download$/.exec(
      normalizedPath,
    );
    if (method === 'GET' && downloadMatch?.[1]) {
      const res = await service.getDownloadUrl(auth.actor, downloadMatch[1]);
      return successResponse(200, res);
    }

    const deleteMatch = /^\/v1\/uploads\/([A-Za-z0-9_-]+)$/.exec(
      normalizedPath,
    );
    if (method === 'DELETE' && deleteMatch?.[1]) {
      const res = await service.deleteUpload(
        auth.actor,
        deleteMatch[1],
        requestId,
      );
      return successResponse(200, res);
    }

    throw new NotFoundError(
      `Unsupported uploads route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
