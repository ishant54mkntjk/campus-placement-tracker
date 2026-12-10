import { MobileApiError } from '@/services/auth-api';
import { loadMobileSessionTokens } from '@/services/secure-session';
import { parseMobileEnv } from '@/utils/env';

export function getMobileApiBaseUrl(): string {
  const env = parseMobileEnv();
  if (!env.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is not configured');
  }
  return env.EXPO_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
}

export async function callAuthedMobileApi<T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    idempotencyKey?: string;
  },
): Promise<T> {
  const tokens = await loadMobileSessionTokens();
  if (!tokens?.accessToken) {
    throw new MobileApiError(401, 'UNAUTHORIZED', 'Not authenticated');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${tokens.accessToken}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const res = await fetch(`${getMobileApiBaseUrl()}${path}`, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new MobileApiError(
      res.status,
      typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
      typeof json.message === 'string' ? json.message : 'Request failed',
    );
  }
  return json as T;
}
