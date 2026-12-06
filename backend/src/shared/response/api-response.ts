import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ZodError } from 'zod';
import { AppError, type FieldErrors } from '../errors/app-error.js';
import type { Logger } from '../logger/logger.js';

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

export interface ErrorResponseBody {
  code: string;
  message: string;
  fieldErrors?: FieldErrors;
  requestId: string;
}

export function successResponse<T>(
  statusCode: number,
  payload: T,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { ...SECURITY_HEADERS },
    body: JSON.stringify(payload),
  };
}

function mapZodIssues(error: ZodError): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_root';
    const existing = fieldErrors[key] ?? [];
    existing.push(issue.message);
    fieldErrors[key] = existing;
  }
  return fieldErrors;
}

export function errorResponse(
  error: unknown,
  requestId: string,
  logger?: Logger,
): APIGatewayProxyStructuredResultV2 {
  if (error instanceof AppError) {
    const body: ErrorResponseBody = {
      code: error.code,
      message: error.message,
      requestId,
    };
    if (error.fieldErrors !== undefined) {
      body.fieldErrors = error.fieldErrors;
    }
    return {
      statusCode: error.statusCode,
      headers: { ...SECURITY_HEADERS },
      body: JSON.stringify(body),
    };
  }

  if (error instanceof ZodError) {
    const body: ErrorResponseBody = {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      fieldErrors: mapZodIssues(error),
      requestId,
    };
    return {
      statusCode: 400,
      headers: { ...SECURITY_HEADERS },
      body: JSON.stringify(body),
    };
  }

  logger?.error('Unhandled internal error', {
    requestId,
    error,
  });

  const body: ErrorResponseBody = {
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred.',
    requestId,
  };

  return {
    statusCode: 500,
    headers: { ...SECURITY_HEADERS },
    body: JSON.stringify(body),
  };
}
