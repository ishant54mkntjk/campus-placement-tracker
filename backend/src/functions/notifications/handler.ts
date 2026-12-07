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
import { NotificationsService } from '../../services/notifications-service.js';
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

export interface NotificationsHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: NotificationsService;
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

function getAuthorizationHeader(
  event: APIGatewayProxyEventV2,
): string | undefined {
  for (const [k, v] of Object.entries(event.headers ?? {})) {
    if (k.toLowerCase() === 'authorization') {
      return v;
    }
  }
  return undefined;
}

export async function handler(
  event: APIGatewayProxyEventV2,
  context?: Partial<Context>,
  overrides?: NotificationsHandlerOverrides,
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
      authorizationHeader: getAuthorizationHeader(event),
      docClient,
      tableName: env.DYNAMODB_TABLE_NAME,
      tokenVerifier,
    });

    const service =
      overrides?.service ??
      new NotificationsService({
        docClient,
        tableName: env.DYNAMODB_TABLE_NAME,
        cursorSecret: env.CURSOR_HMAC_SECRET,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    if (method === 'GET' && normalizedPath === '/v1/notifications') {
      const res = await service.listNotifications(
        auth.actor,
        event.queryStringParameters ?? {},
      );
      return successResponse(200, res);
    }

    if (
      method === 'GET' &&
      normalizedPath === '/v1/notifications/unread-count'
    ) {
      const res = await service.getUnreadCount(auth.actor);
      return successResponse(200, res);
    }

    if (method === 'PATCH' && normalizedPath === '/v1/notifications/read-all') {
      const res = await service.markAllRead(auth.actor);
      return successResponse(200, res);
    }

    const readMatch = /^\/v1\/notifications\/([A-Za-z0-9_-]+)\/read$/.exec(
      normalizedPath,
    );
    if (method === 'PATCH' && readMatch?.[1]) {
      const res = await service.markRead(
        auth.actor,
        readMatch[1],
        parseJsonBody(event),
      );
      return successResponse(200, res);
    }

    throw new NotFoundError(
      `Unsupported notifications route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
