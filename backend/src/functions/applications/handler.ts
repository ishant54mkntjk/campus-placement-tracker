import crypto from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import {
  authenticateRequest,
  createCognitoJwtVerifier,
  type CognitoTokenVerifier,
} from '../../middleware/jwt-verifier.js';
import { createDynamoDbClients } from '../../repositories/dynamodb-client.js';
import { ApplicationsService } from '../../services/applications-service.js';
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

export interface ApplicationsHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: ApplicationsService;
}

function parseJsonBody(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) {
    return {};
  }
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('Invalid JSON request body');
  }
}

function getHeader(
  event: APIGatewayProxyEventV2,
  targetName: string,
): string | undefined {
  const lower = targetName.toLowerCase();
  for (const [k, v] of Object.entries(event.headers ?? {})) {
    if (k.toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

export async function handler(
  event: APIGatewayProxyEventV2,
  context?: Partial<Context>,
  overrides?: ApplicationsHandlerOverrides,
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
      !env.COGNITO_USER_POOL_ID ||
      !env.COGNITO_CLIENT_ID ||
      !env.CURSOR_HMAC_SECRET
    ) {
      throw new Error(
        'Missing required DYNAMODB_TABLE_NAME, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID, or CURSOR_HMAC_SECRET',
      );
    }

    const { docClient } = createDynamoDbClients(env.AWS_REGION);
    const tokenVerifier =
      overrides?.tokenVerifier ??
      createCognitoJwtVerifier(env.COGNITO_USER_POOL_ID, env.COGNITO_CLIENT_ID);

    const auth = await authenticateRequest({
      authorizationHeader: getHeader(event, 'authorization'),
      docClient,
      tableName: env.DYNAMODB_TABLE_NAME,
      tokenVerifier,
    });

    const service =
      overrides?.service ??
      new ApplicationsService({
        docClient,
        tableName: env.DYNAMODB_TABLE_NAME,
        cursorSecret: env.CURSOR_HMAC_SECRET,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    const applyMatch = /^\/v1\/drives\/([A-Za-z0-9_-]+)\/applications$/.exec(
      normalizedPath,
    );
    if (applyMatch?.[1]) {
      if (method === 'POST') {
        const res = await service.applyToDrive(
          auth.actor,
          applyMatch[1],
          parseJsonBody(event),
          auth.profile,
          getHeader(event, 'idempotency-key'),
          requestId,
        );
        return successResponse(201, res);
      }
      if (method === 'GET') {
        const res = await service.listDriveApplications(
          auth.actor,
          applyMatch[1],
          event.queryStringParameters ?? {},
        );
        return successResponse(200, res);
      }
    }

    if (method === 'GET' && normalizedPath === '/v1/applications/me') {
      const res = await service.listMyApplications(
        auth.actor,
        event.queryStringParameters ?? {},
      );
      return successResponse(200, res);
    }

    const statusMatch = /^\/v1\/applications\/([A-Za-z0-9_-]+)\/status$/.exec(
      normalizedPath,
    );
    if (method === 'PATCH' && statusMatch?.[1]) {
      const res = await service.updateApplicationStatus(
        auth.actor,
        statusMatch[1],
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    const withdrawMatch =
      /^\/v1\/applications\/([A-Za-z0-9_-]+)\/withdraw$/.exec(normalizedPath);
    if (method === 'PATCH' && withdrawMatch?.[1]) {
      const res = await service.withdrawApplication(
        auth.actor,
        withdrawMatch[1],
        parseJsonBody(event),
        requestId,
        getHeader(event, 'idempotency-key'),
      );
      return successResponse(200, res);
    }

    const detailMatch = /^\/v1\/applications\/([A-Za-z0-9_-]+)$/.exec(
      normalizedPath,
    );
    if (method === 'GET' && detailMatch?.[1]) {
      const res = await service.getApplicationDetail(
        auth.actor,
        detailMatch[1],
      );
      return successResponse(200, res);
    }

    throw new NotFoundError(
      `Unsupported applications route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
