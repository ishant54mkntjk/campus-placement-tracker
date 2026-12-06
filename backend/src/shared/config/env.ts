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
