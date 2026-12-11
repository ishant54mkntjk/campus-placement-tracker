import crypto from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import { createCognitoClient } from '../../integrations/cognito/client.js';
import { createSesClient } from '../../integrations/ses/client.js';
import { createCognitoJwtVerifier } from '../../middleware/jwt-verifier.js';
import { createDynamoDbClients } from '../../repositories/dynamodb-client.js';
import { AuthService } from '../../services/auth-service.js';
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

let cachedService: AuthService | undefined;

function getAuthService(logger: ReturnType<typeof createLogger>): AuthService {
  if (cachedService && process.env.APP_ENV !== 'test') {
    return cachedService;
  }
  const env = parseBackendEnv();
  if (
    !env.DYNAMODB_TABLE_NAME ||
    !env.COGNITO_USER_POOL_ID ||
    !env.COGNITO_CLIENT_ID
  ) {
    throw new Error(
      'Missing required DYNAMODB_TABLE_NAME, COGNITO_USER_POOL_ID, or COGNITO_CLIENT_ID',
    );
  }

  const { docClient } = createDynamoDbClients(env.AWS_REGION);
  const cognitoClient = createCognitoClient(env.AWS_REGION);
  const sesClient = createSesClient(env.AWS_REGION);
  const tokenVerifier = createCognitoJwtVerifier(
    env.COGNITO_USER_POOL_ID,
    env.COGNITO_CLIENT_ID,
  );

  const instance = new AuthService({
    cognitoClient,
    docClient,
    tableName: env.DYNAMODB_TABLE_NAME,
    clientId: env.COGNITO_CLIENT_ID,
    userPoolId: env.COGNITO_USER_POOL_ID,
    sesClient,
    emailDeliveryProvider: env.EMAIL_DELIVERY_PROVIDER,
    tokenVerifier,
    logger,
  });

  if (process.env.APP_ENV !== 'test') {
    cachedService = instance;
  }
  return instance;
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
): Promise<APIGatewayProxyStructuredResultV2> {
  const requestId =
    event.requestContext?.requestId ||
    context?.awsRequestId ||
    crypto.randomUUID();
  const env = parseBackendEnv();
  const logger = createLogger(env.LOG_LEVEL);

  try {
    const authService = getAuthService(logger);
    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );
    const route = `${method} ${normalizedPath}`;

    switch (route) {
      case 'POST /v1/auth/register': {
        const res = await authService.register(parseJsonBody(event), requestId);
        return successResponse(201, res);
      }
      case 'POST /v1/auth/confirm-signup': {
        const res = await authService.confirmSignup(
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
      case 'POST /v1/auth/resend-confirmation': {
        const res = await authService.resendConfirmation(parseJsonBody(event));
        return successResponse(200, res);
      }
      case 'POST /v1/auth/login/send-otp': {
        const res = await authService.sendLoginOtp(
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
      case 'POST /v1/auth/login/verify-otp': {
        const res = await authService.verifyLoginOtp(
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
      case 'POST /v1/auth/refresh': {
        const res = await authService.refreshSession(parseJsonBody(event));
        return successResponse(200, res);
      }
      case 'GET /v1/auth/me': {
        const res = await authService.getMe(getAuthorizationHeader(event));
        return successResponse(200, res);
      }
      case 'POST /v1/auth/logout': {
        const res = await authService.logout(
          getAuthorizationHeader(event),
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
      default:
        throw new NotFoundError(`Unsupported auth route: ${route}`);
    }
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
