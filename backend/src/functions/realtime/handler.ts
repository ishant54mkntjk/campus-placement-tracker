import crypto from 'node:crypto';
import type {
  APIGatewayProxyResultV2,
  APIGatewayProxyWebsocketEventV2,
  Context,
} from 'aws-lambda';
import {
  authenticateRequest,
  createCognitoJwtVerifier,
  type CognitoTokenVerifier,
} from '../../middleware/jwt-verifier.js';
import { createDynamoDbClients } from '../../repositories/dynamodb-client.js';
import {
  deleteWsConnection,
  getWsConnection,
  saveWsConnection,
} from '../../repositories/ws-repository.js';
import { parseBackendEnv } from '../../shared/config/env.js';
import { AppError, ValidationError } from '../../shared/errors/app-error.js';
import { createLogger } from '../../shared/logger/logger.js';

export interface WebSocketEventWithExtras extends APIGatewayProxyWebsocketEventV2 {
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined>;
}

export interface RealtimeHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
}

function resolveBearerHeader(
  event: WebSocketEventWithExtras,
): string | undefined {
  for (const [k, v] of Object.entries(event.headers ?? {})) {
    if (k.toLowerCase() === 'authorization' && v) {
      return v;
    }
  }
  const tokenParam = event.queryStringParameters?.token?.trim();
  if (tokenParam) {
    return `Bearer ${tokenParam}`;
  }
  return undefined;
}

export async function handler(
  event: WebSocketEventWithExtras,
  context?: Partial<Context>,
  overrides?: RealtimeHandlerOverrides,
): Promise<APIGatewayProxyResultV2> {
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
      !env.COGNITO_CLIENT_ID
    ) {
      throw new Error(
        'Missing required DYNAMODB_TABLE_NAME, COGNITO_USER_POOL_ID, or COGNITO_CLIENT_ID',
      );
    }

    const { docClient } = createDynamoDbClients(env.AWS_REGION);
    const routeKey = event.requestContext.routeKey;
    const connectionId = event.requestContext.connectionId;

    if (routeKey === '$connect') {
      const tokenVerifier =
        overrides?.tokenVerifier ??
        createCognitoJwtVerifier(
          env.COGNITO_USER_POOL_ID,
          env.COGNITO_CLIENT_ID,
        );

      const auth = await authenticateRequest({
        authorizationHeader: resolveBearerHeader(event),
        docClient,
        tableName: env.DYNAMODB_TABLE_NAME,
        tokenVerifier,
      });

      await saveWsConnection(docClient, env.DYNAMODB_TABLE_NAME, {
        connectionId,
        institutionId: auth.actor.institutionId,
        userId: auth.actor.userId,
        role: auth.actor.role,
      });

      return { statusCode: 200, body: 'Connected' };
    }

    if (routeKey === '$disconnect') {
      await deleteWsConnection(
        docClient,
        env.DYNAMODB_TABLE_NAME,
        connectionId,
      );
      return { statusCode: 200, body: 'Disconnected' };
    }

    const conn = await getWsConnection(
      docClient,
      env.DYNAMODB_TABLE_NAME,
      connectionId,
    );
    if (!conn) {
      return { statusCode: 401, body: 'Unknown WebSocket connection' };
    }

    if (event.body) {
      let parsed: { action?: string };
      try {
        parsed = JSON.parse(event.body) as { action?: string };
      } catch {
        throw new ValidationError('Invalid WebSocket message JSON');
      }
      if (parsed.action === 'ping') {
        return {
          statusCode: 200,
          body: JSON.stringify({
            type: 'PONG',
            timestamp: new Date().toISOString(),
          }),
        };
      }
    }

    return { statusCode: 200, body: JSON.stringify({ ok: true }) };
  } catch (err) {
    if (err instanceof AppError) {
      return {
        statusCode: err.statusCode,
        body: JSON.stringify({ code: err.code, message: err.message }),
      };
    }
    logger.error('WebSocket handler error', { requestId, error: err });
    return { statusCode: 500, body: 'Internal server error' };
  }
}
