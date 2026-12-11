import { describe, expect, it } from 'vitest';
import {
  EnvValidationError,
  parseBackendEnv,
} from '../../../backend/src/shared/config/env.js';

describe('parseBackendEnv', () => {
  it('uses ap-south-1 as default region and treats blank placeholders as undefined', () => {
    const env = parseBackendEnv({
      APP_ENV: '',
      AWS_REGION: '',
      LOG_LEVEL: '',
      DYNAMODB_TABLE_NAME: '',
      SES_FROM_EMAIL: '',
    });

    expect(env).toEqual({
      APP_ENV: 'dev',
      AWS_REGION: 'ap-south-1',
      LOG_LEVEL: 'info',
      DYNAMODB_TABLE_NAME: undefined,
      S3_BUCKET_NAME: undefined,
      COGNITO_USER_POOL_ID: undefined,
      COGNITO_CLIENT_ID: undefined,
      SES_FROM_EMAIL: undefined,
      EMAIL_DELIVERY_PROVIDER: 'SES',
    });
  });

  it('reads AWS_REGION from Lambda runtime environment when provided', () => {
    const env = parseBackendEnv({
      APP_ENV: 'prod',
      AWS_REGION: 'ap-south-1',
      LOG_LEVEL: 'warn',
      DYNAMODB_TABLE_NAME: 'campus-placement-prod',
      SES_FROM_EMAIL: 'noreply@college.edu',
    });

    expect(env.APP_ENV).toBe('prod');
    expect(env.AWS_REGION).toBe('ap-south-1');
    expect(env.LOG_LEVEL).toBe('warn');
    expect(env.DYNAMODB_TABLE_NAME).toBe('campus-placement-prod');
    expect(env.SES_FROM_EMAIL).toBe('noreply@college.edu');
  });

  it('throws EnvValidationError on invalid configuration', () => {
    expect(() =>
      parseBackendEnv({
        APP_ENV: 'invalid-stage',
        SES_FROM_EMAIL: 'not-an-email',
      }),
    ).toThrow(EnvValidationError);

    try {
      parseBackendEnv({
        APP_ENV: 'invalid-stage',
        SES_FROM_EMAIL: 'not-an-email',
      });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const envError = error as EnvValidationError;
      expect(envError.issues.APP_ENV).toBeDefined();
      expect(envError.issues.SES_FROM_EMAIL).toBeDefined();
    }
  });
});
