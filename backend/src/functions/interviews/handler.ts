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
import { InterviewsOffersService } from '../../services/interviews-offers-service.js';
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

export interface InterviewsHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: InterviewsOffersService;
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
  overrides?: InterviewsHandlerOverrides,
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
      new InterviewsOffersService({
        docClient,
        tableName: env.DYNAMODB_TABLE_NAME,
        cursorSecret: env.CURSOR_HMAC_SECRET,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    if (method === 'GET' && normalizedPath === '/v1/interviews') {
      const res = await service.listInterviews(
        auth.actor,
        event.queryStringParameters ?? {},
      );
      return successResponse(200, res);
    }

    const listOrScheduleMatch =
      /^\/v1\/applications\/([A-Za-z0-9_-]+)\/interviews$/.exec(normalizedPath);
    if (listOrScheduleMatch?.[1]) {
      if (method === 'POST') {
        const res = await service.scheduleInterview(
          auth.actor,
          listOrScheduleMatch[1],
          parseJsonBody(event),
          requestId,
        );
        return successResponse(201, res);
      }
      if (method === 'GET') {
        const res = await service.listApplicationInterviews(
          auth.actor,
          listOrScheduleMatch[1],
        );
        return successResponse(200, res);
      }
    }

    const evalMatch =
      /^\/v1\/applications\/([A-Za-z0-9_-]+)\/interviews\/(\d+)\/([A-Za-z0-9_-]+)$/.exec(
        normalizedPath,
      );
    if (evalMatch?.[1] && evalMatch?.[2] && evalMatch?.[3]) {
      if (method === 'PATCH') {
        const res = await service.evaluateInterview(
          auth.actor,
          evalMatch[1],
          Number.parseInt(evalMatch[2], 10),
          evalMatch[3],
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
      if (method === 'PUT') {
        const res = await service.rescheduleInterview(
          auth.actor,
          evalMatch[1],
          Number.parseInt(evalMatch[2], 10),
          evalMatch[3],
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
    }

    throw new NotFoundError(
      `Unsupported interviews route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
