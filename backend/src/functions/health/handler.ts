import crypto from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import { parseBackendEnv } from '../../shared/config/env.js';
import { createLogger } from '../../shared/logger/logger.js';
import {
  errorResponse,
  successResponse,
} from '../../shared/response/api-response.js';

export interface HealthResponse {
  status: 'ok';
  service: 'campus-placement-tracker-api';
  timestamp: string;
  requestId: string;
}

export async function handler(
  event: APIGatewayProxyEventV2,
  context?: Partial<Context>,
): Promise<APIGatewayProxyStructuredResultV2> {
  const requestId =
    event.requestContext?.requestId ||
    context?.awsRequestId ||
    crypto.randomUUID();

  let logger = createLogger('info');

  try {
    const env = parseBackendEnv();
    logger = createLogger(env.LOG_LEVEL);
    logger.debug('Health check invoked', { requestId });

    const payload: HealthResponse = {
      status: 'ok',
      service: 'campus-placement-tracker-api',
      timestamp: new Date().toISOString(),
      requestId,
    };

    return successResponse(200, payload);
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
