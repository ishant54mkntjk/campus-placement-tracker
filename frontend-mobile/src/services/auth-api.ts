import type { UserRole } from '@/types/roles';
import { parseMobileEnv } from '@/utils/env';
import type { MobileSessionTokens } from './secure-session';

export interface MobileAuthUser {
  userId: string;
  institutionId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accountStatus: 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED';
  emailVerified: boolean;
}

export class MobileApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getApiBaseUrl(): string {
  const env = parseMobileEnv();
  if (!env.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is not configured');
  }
  return env.EXPO_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
}

async function requestJson<T>(
  path: string,
  options: {
    method: 'GET' | 'POST';
    body?: unknown;
    accessToken?: string;
  },
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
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

export function registerMobile(payload: {
  email: string;
  fullName: string;
  role: 'STUDENT' | 'RECRUITER';
}) {
  return requestJson<{ email: string; message: string }>('/v1/auth/register', {
    method: 'POST',
    body: payload,
  });
}

export function confirmSignupMobile(payload: {
  email: string;
  otpCode: string;
}) {
  return requestJson<{
    email: string;
    emailVerified: boolean;
    message: string;
  }>('/v1/auth/confirm-signup', { method: 'POST', body: payload });
}

export function resendConfirmationMobile(payload: { email: string }) {
  return requestJson<{ message: string }>('/v1/auth/resend-confirmation', {
    method: 'POST',
    body: payload,
  });
}

export function sendLoginOtpMobile(payload: { email: string }) {
  return requestJson<{
    challengeName: string;
    session: string;
    message: string;
  }>('/v1/auth/login/send-otp', { method: 'POST', body: payload });
}

export function verifyLoginOtpMobile(payload: {
  email: string;
  session: string;
  otpCode: string;
}) {
  return requestJson<{ tokens: MobileSessionTokens; user: MobileAuthUser }>(
    '/v1/auth/login/verify-otp',
    { method: 'POST', body: payload },
  );
}

export function fetchMobileMe(accessToken: string) {
  return requestJson<{ user: MobileAuthUser }>('/v1/auth/me', {
    method: 'GET',
    accessToken,
  });
}

export function logoutMobile(accessToken: string, refreshToken?: string) {
  return requestJson<{ message: string }>('/v1/auth/logout', {
    method: 'POST',
    accessToken,
    body: refreshToken ? { refreshToken } : {},
  });
}
