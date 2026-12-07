import crypto from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import { createCognitoClient } from '../../integrations/cognito/client.js';
import { createSesClient } from '../../integrations/ses/client.js';
import {
  authenticateRequest,
  createCognitoJwtVerifier,
  type CognitoTokenVerifier,
} from '../../middleware/jwt-verifier.js';
import { createDynamoDbClients } from '../../repositories/dynamodb-client.js';
import { UsersService } from '../../services/users-service.js';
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

export interface UsersHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: UsersService;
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
  overrides?: UsersHandlerOverrides,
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

    const usersService =
      overrides?.service ??
      new UsersService({
        docClient,
        cognitoClient: createCognitoClient(env.AWS_REGION),
        tableName: env.DYNAMODB_TABLE_NAME,
        userPoolId: env.COGNITO_USER_POOL_ID,
        cursorSecret: env.CURSOR_HMAC_SECRET,
        sesClient: createSesClient(env.AWS_REGION),
        sesFromEmail: env.SES_FROM_EMAIL,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    if (method === 'GET' && normalizedPath === '/v1/users') {
      const res = await usersService.listUsers(
        auth.actor,
        event.queryStringParameters ?? {},
      );
      return successResponse(200, res);
    }

    if (method === 'PATCH' && normalizedPath === '/v1/users/me') {
      const res = await usersService.updateMyProfile(
        auth.actor,
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    const statusMatch = /^\/v1\/users\/([A-Za-z0-9_-]+)\/status$/.exec(
      normalizedPath,
    );
    if (method === 'PATCH' && statusMatch?.[1]) {
      const res = await usersService.updateUserStatus(
        auth.actor,
        statusMatch[1],
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    const detailMatch = /^\/v1\/users\/([A-Za-z0-9_-]+)$/.exec(normalizedPath);
    if (method === 'GET' && detailMatch?.[1]) {
      const res = await usersService.getUserProfile(auth.actor, detailMatch[1]);
      return successResponse(200, res);
    }

    throw new NotFoundError(
      `Unsupported users route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
