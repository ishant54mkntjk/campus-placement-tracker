import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ValidationError } from '../../../backend/src/shared/errors/app-error.js';
import { createLogger } from '../../../backend/src/shared/logger/logger.js';
import {
  errorResponse,
  SECURITY_HEADERS,
  successResponse,
} from '../../../backend/src/shared/response/api-response.js';

describe('api-response helpers', () => {
  it('formats success responses with security headers', () => {
    const res = successResponse(200, { ok: true });
    expect(res.statusCode).toBe(200);
    expect(res.headers).toEqual(SECURITY_HEADERS);
    expect(JSON.parse(res.body ?? '')).toEqual({ ok: true });
  });

  it('serializes AppError with fieldErrors when provided', () => {
    const res = errorResponse(
      new ValidationError('Invalid input', { email: ['Required'] }),
      'req-1',
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body ?? '')).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Invalid input',
      fieldErrors: { email: ['Required'] },
      requestId: 'req-1',
    });
  });

  it('serializes ZodError into 400 VALIDATION_ERROR', () => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse({ email: 'bad' });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const res = errorResponse(parsed.error, 'req-2');
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body ?? '') as Record<string, unknown>;
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.requestId).toBe('req-2');
    expect(body.fieldErrors).toBeDefined();
  });

  it('hides internal details on unexpected errors and logs safely', () => {
    const logger = createLogger('error');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = errorResponse(
      new Error('sensitive db string'),
      'req-3',
      logger,
    );
    expect(res.statusCode).toBe(500);
    expect(JSON.parse(res.body ?? '')).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      requestId: 'req-3',
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});
