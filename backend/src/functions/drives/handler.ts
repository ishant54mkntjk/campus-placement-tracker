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
import { DrivesService } from '../../services/drives-service.js';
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

export interface DrivesHandlerOverrides {
  tokenVerifier?: CognitoTokenVerifier;
  service?: DrivesService;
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
  overrides?: DrivesHandlerOverrides,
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

    const drivesService =
      overrides?.service ??
      new DrivesService({
        docClient,
        tableName: env.DYNAMODB_TABLE_NAME,
        cursorSecret: env.CURSOR_HMAC_SECRET,
      });

    const method = event.requestContext.http.method.toUpperCase();
    const normalizedPath = event.rawPath.replace(
      /^\/(dev|staging|prod)(?=\/v1\/)/,
      '',
    );

    if (method === 'POST' && normalizedPath === '/v1/drives') {
      const res = await drivesService.createDrive(
        auth.actor,
        parseJsonBody(event),
        requestId,
      );
      return successResponse(201, res);
    }

    if (method === 'GET' && normalizedPath === '/v1/drives') {
      const res = await drivesService.listDrives(
        auth.actor,
        event.queryStringParameters ?? {},
        auth.profile,
      );
      return successResponse(200, res);
    }

    const eligibilityMatch =
      /^\/v1\/drives\/([A-Za-z0-9_-]+)\/eligibility$/.exec(normalizedPath);
    if (method === 'GET' && eligibilityMatch?.[1]) {
      const res = await drivesService.checkStudentEligibility(
        auth.actor,
        eligibilityMatch[1],
        auth.profile,
      );
      return successResponse(200, res);
    }

    const statusMatch = /^\/v1\/drives\/([A-Za-z0-9_-]+)\/status$/.exec(
      normalizedPath,
    );
    if (method === 'PATCH' && statusMatch?.[1]) {
      const res = await drivesService.updateDriveStatus(
        auth.actor,
        statusMatch[1],
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    const recruitersAssignMatch =
      /^\/v1\/drives\/([A-Za-z0-9_-]+)\/recruiters$/.exec(normalizedPath);
    if (method === 'POST' && recruitersAssignMatch?.[1]) {
      const res = await drivesService.assignRecruiters(
        auth.actor,
        recruitersAssignMatch[1],
        parseJsonBody(event),
        requestId,
      );
      return successResponse(200, res);
    }

    const recruiterRemoveMatch =
      /^\/v1\/drives\/([A-Za-z0-9_-]+)\/recruiters\/([A-Za-z0-9_-]+)$/.exec(
        normalizedPath,
      );
    if (
      method === 'DELETE' &&
      recruiterRemoveMatch?.[1] &&
      recruiterRemoveMatch?.[2]
    ) {
      const res = await drivesService.unassignRecruiter(
        auth.actor,
        recruiterRemoveMatch[1],
        recruiterRemoveMatch[2],
        requestId,
      );
      return successResponse(200, res);
    }

    const detailMatch = /^\/v1\/drives\/([A-Za-z0-9_-]+)$/.exec(normalizedPath);
    if (detailMatch?.[1]) {
      if (method === 'GET') {
        const res = await drivesService.getDriveDetail(
          auth.actor,
          detailMatch[1],
          auth.profile,
        );
        return successResponse(200, res);
      }
      if (method === 'PATCH') {
        const res = await drivesService.updateDrive(
          auth.actor,
          detailMatch[1],
          parseJsonBody(event),
          requestId,
        );
        return successResponse(200, res);
      }
      if (method === 'DELETE') {
        const res = await drivesService.deleteDrive(
          auth.actor,
          detailMatch[1],
          requestId,
        );
        return successResponse(200, res);
      }
    }

    throw new NotFoundError(
      `Unsupported drives route: ${method} ${normalizedPath}`,
    );
  } catch (error) {
    return errorResponse(error, requestId, logger);
  }
}
