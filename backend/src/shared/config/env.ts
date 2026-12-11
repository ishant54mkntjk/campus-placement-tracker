import { z } from 'zod';

function blankToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

const optionalNonEmptyString = z.preprocess(
  blankToUndefined,
  z.string().trim().min(1).optional(),
);

const optionalEmailString = z.preprocess(
  blankToUndefined,
  z.string().trim().email().optional(),
);

const optionalSecretString = z.preprocess(
  blankToUndefined,
  z.string().trim().min(16).optional(),
);

export const backendEnvSchema = z.object({
  APP_ENV: z.preprocess(
    blankToUndefined,
    z.enum(['dev', 'staging', 'prod']).default('dev'),
  ),
  AWS_REGION: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1).default('ap-south-1'),
  ),
  LOG_LEVEL: z.preprocess(
    blankToUndefined,
    z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ),
  DYNAMODB_TABLE_NAME: optionalNonEmptyString,
  S3_BUCKET_NAME: optionalNonEmptyString,
  COGNITO_USER_POOL_ID: optionalNonEmptyString,
  COGNITO_CLIENT_ID: optionalNonEmptyString,
  SES_FROM_EMAIL: optionalEmailString,
  SES_VERIFIED_IDENTITY_ARN: optionalNonEmptyString,
  EMAIL_DELIVERY_PROVIDER: z.preprocess(
    blankToUndefined,
    z.enum(['SES', 'CUSTOM_EMAIL_SENDER']).default('SES'),
  ),
  COGNITO_KMS_KEY_ARN: optionalNonEmptyString,
  GMAIL_SMTP_SECRET_ARN: optionalNonEmptyString,
  GMAIL_SENDER_EMAIL: optionalEmailString,
  ALLOWED_CORS_ORIGINS: optionalNonEmptyString,
  CURSOR_HMAC_SECRET: optionalSecretString,
  WEBSOCKET_MANAGEMENT_ENDPOINT: optionalNonEmptyString,
  RAZORPAY_KEY_ID: optionalNonEmptyString,
  RAZORPAY_KEY_SECRET: optionalNonEmptyString,
  RAZORPAY_KEY_SECRET_ARN: optionalNonEmptyString,
  RAZORPAY_WEBHOOK_SECRET: optionalNonEmptyString,
});

export type BackendEnv = z.infer<typeof backendEnvSchema>;

export class EnvValidationError extends Error {
  public readonly issues: Record<string, string[]>;

  constructor(message: string, issues: Record<string, string[]>) {
    super(message);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

export function parseBackendEnv(
  source: Record<string, string | undefined> = process.env,
): BackendEnv {
  const result = backendEnvSchema.safeParse(source);
  if (!result.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_root';
      const existing = fieldErrors[key] ?? [];
      existing.push(issue.message);
      fieldErrors[key] = existing;
    }
    throw new EnvValidationError(
      'Invalid backend environment configuration',
      fieldErrors,
    );
  }
  return result.data;
}
