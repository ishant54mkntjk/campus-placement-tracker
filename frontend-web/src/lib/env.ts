import { z } from 'zod';

function blankToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

const optionalUrl = z.preprocess(
  blankToUndefined,
  z.string().trim().url().optional(),
);

const optionalNonEmpty = z.preprocess(
  blankToUndefined,
  z.string().trim().min(1).optional(),
);

export const publicWebEnvSchema = z.object({
  NEXT_PUBLIC_API_BASE_URL: optionalUrl,
  NEXT_PUBLIC_WS_URL: optionalUrl,
  NEXT_PUBLIC_COGNITO_USER_POOL_ID: optionalNonEmpty,
  NEXT_PUBLIC_COGNITO_CLIENT_ID: optionalNonEmpty,
});

export type PublicWebEnv = z.infer<typeof publicWebEnvSchema>;

export function parsePublicWebEnv(
  source: Record<string, string | undefined> = {
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
    NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL,
    NEXT_PUBLIC_COGNITO_USER_POOL_ID:
      process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID,
    NEXT_PUBLIC_COGNITO_CLIENT_ID: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID,
  },
): PublicWebEnv {
  const result = publicWebEnvSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid public web environment configuration: ${details}`);
  }
  return result.data;
}

export const serverWebEnvSchema = z.object({
  AWS_REGION: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1).default('ap-south-1'),
  ),
  API_BASE_URL: optionalUrl,
  COGNITO_USER_POOL_ID: optionalNonEmpty,
  COGNITO_CLIENT_ID: optionalNonEmpty,
});

export type ServerWebEnv = z.infer<typeof serverWebEnvSchema>;

export function parseServerWebEnv(
  source: Record<string, string | undefined> = process.env,
): ServerWebEnv {
  if (typeof window !== 'undefined') {
    throw new Error('parseServerWebEnv must only run on the server');
  }

  const result = serverWebEnvSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server web environment configuration: ${details}`);
  }
  return result.data;
}
