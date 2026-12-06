import { describe, expect, it } from 'vitest';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';

describe('AppError hierarchy', () => {
  it('creates base AppError with optional fieldErrors', () => {
    const err = new AppError(422, 'UNPROCESSABLE', 'Bad entity', {
      cgpa: ['Must be <= 10'],
    });
    expect(err.statusCode).toBe(422);
    expect(err.code).toBe('UNPROCESSABLE');
    expect(err.message).toBe('Bad entity');
    expect(err.fieldErrors).toEqual({ cgpa: ['Must be <= 10'] });
    expect(err.isOperational).toBe(true);
  });

  it('creates typed HTTP error subclasses with expected status codes', () => {
    expect(new ValidationError().statusCode).toBe(400);
    expect(new UnauthorizedError().statusCode).toBe(401);
    expect(new ForbiddenError().statusCode).toBe(403);
    expect(new NotFoundError().statusCode).toBe(404);
    expect(new ConflictError().statusCode).toBe(409);
    expect(new RateLimitError().statusCode).toBe(429);
  });
});
