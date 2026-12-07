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

export const mobileEnvSchema = z.object({
  EXPO_PUBLIC_API_BASE_URL: optionalUrl,
  EXPO_PUBLIC_WS_URL: optionalUrl,
  EXPO_PUBLIC_COGNITO_USER_POOL_ID: optionalNonEmpty,
  EXPO_PUBLIC_COGNITO_CLIENT_ID: optionalNonEmpty,
});

export type MobileEnv = z.infer<typeof mobileEnvSchema>;

export function parseMobileEnv(
  source: Record<string, string | undefined> = {
    EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
    EXPO_PUBLIC_WS_URL: process.env.EXPO_PUBLIC_WS_URL,
    EXPO_PUBLIC_COGNITO_USER_POOL_ID:
      process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID,
    EXPO_PUBLIC_COGNITO_CLIENT_ID: process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID,
  },
): MobileEnv {
  const result = mobileEnvSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid mobile environment configuration: ${details}`);
  }
  return result.data;
}
