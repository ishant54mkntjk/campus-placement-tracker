import crypto from 'node:crypto';
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import { createRazorpayClient } from '../../integrations/razorpay/client.js';
import {
  authenticateRequest,
  createCognitoJwtVerifier,
  type CognitoTokenVerifier,
} from '../../middleware/jwt-verifier.js';
import { createDynamoDbClients } from '../../repositories/dynamodb-client.js';
import { PaymentsService } from '../../services/payments-service.js';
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

export interface PaymentsHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: PaymentsService;
}

let cachedRazorpaySecret: { arn: string; value: string } | undefined;

async function resolveRazorpayKeySecret(
  region: string,
  secretArn?: string,
  fallbackEnvSecret?: string,
): Promise<string | undefined> {
  if (secretArn) {
    if (cachedRazorpaySecret?.arn === secretArn) {
      return cachedRazorpaySecret.value;
    }
    const smClient = new SecretsManagerClient({ region });
    const res = await smClient.send(
      new GetSecretValueCommand({ SecretId: secretArn }),
    );
    const val = res.SecretString?.trim();
    if (val) {
      cachedRazorpaySecret = { arn: secretArn, value: val };
      return val;
    }
  }
  return fallbackEnvSecret;
}

function getRawBody(event: APIGatewayProxyEventV2): string {
  if (!event.body) return '';
  return event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
}

function parseJsonBody(event: APIGatewayProxyEventV2): unknown {
  const raw = getRawBody(event);
  if (!raw) return {};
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
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

export async function handler(
  event: APIGatewayProxyEventV2,
  context?: Partial<Context>,
  overrides?: PaymentsHandlerOverrides,
): Promise<APIGatewayProxyStructuredResultV2> {
  const requestId =
    event.requestContext?.requestId ||
    context?.awsRequestId ||
    crypto.randomUUID();
  const env = parseBackendEnv();
  const logger = createLogger(env.LOG_LEVEL);

  try {
    if (!env.DYNAMODB_TABLE_NAME || !env.CURSOR_HMAC_SECRET) {
      throw new Error(
        'Missing required DYNAMODB_TABLE_NAME or CURSOR_HMAC_SECRET',
      );
    }

    const { docClient } = createDynamoDbClients(env.AWS_REGION);
    const razorpayKeySecret = overrides?.service
      ? env.RAZORPAY_KEY_SECRET
      : await resolveRazorpayKeySecret(
          env.AWS_REGION,
          env.RAZORPAY_KEY_SECRET_ARN,
          env.RAZORPAY_KEY_SECRET,
        );
    const razorpayClient =
      env.RAZORPAY_KEY_ID && razorpayKeySecret
        ? createRazorpayClient({
            keyId: env.RAZORPAY_KEY_ID,
            keySecret: razorpayKeySecret,
          })
        : undefined;

    const service =
      overrides?.service ??
      new PaymentsService({
        docClient,
        tableName: env.DYNAMODB_TABLE_NAME,
        cursorSecret: env.CURSOR_HMAC_SECRET,
        razorpayClient,
        razorpayKeyId: env.RAZORPAY_KEY_ID,
        razorpayKeySecret,
        razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    if (method === 'POST' && normalizedPath === '/v1/payments/webhook') {
      const res = await service.handleWebhook(
        getRawBody(event),
        getHeader(event, 'x-razorpay-signature'),
        requestId,
      );
      return successResponse(200, res);
    }

    if (!env.COGNITO_USER_POOL_ID || !env.COGNITO_CLIENT_ID) {
      throw new Error(
        'Missing required COGNITO_USER_POOL_ID or COGNITO_CLIENT_ID',
      );
    }

    const tokenVerifier =
      overrides?.tokenVerifier ??
      createCognitoJwtVerifier(env.COGNITO_USER_POOL_ID, env.COGNITO_CLIENT_ID);

    const auth = await authenticateRequest({
      authorizationHeader: getHeader(event, 'authorization'),
      docClient,
      tableName: env.DYNAMODB_TABLE_NAME,
      tokenVerifier,
    });

    if (method === 'POST' && normalizedPath === '/v1/payments/orders') {
      const res = await service.createDriveParticipationOrder(
        auth.actor,
        parseJsonBody(event),
        getHeader(event, 'idempotency-key'),
        requestId,
      );
      return successResponse(201, res);
    }

    if (method === 'POST' && normalizedPath === '/v1/payments/verify') {
      const res = await service.verifyClientPayment(
        auth.actor,
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    if (method === 'POST' && normalizedPath === '/v1/payments/fail') {
      const res = await service.failClientPayment(
        auth.actor,
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    if (method === 'GET' && normalizedPath === '/v1/payments') {
      const res = await service.listPayments(
        auth.actor,
        event.queryStringParameters ?? {},
      );
      return successResponse(200, res);
    }

    const refundMatch = /^\/v1\/payments\/([A-Za-z0-9_-]+)\/refund$/.exec(
      normalizedPath,
    );
    if (method === 'POST' && refundMatch?.[1]) {
      const res = await service.refundPayment(
        auth.actor,
        refundMatch[1],
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    throw new NotFoundError(
      `Unsupported payments route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
