import type { UserRole } from '@/types/roles';

export interface AuthUser {
  userId: string;
  institutionId: string;
  email: string;
  fullName: string;
  role: UserRole;
  accountStatus: 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED';
  emailVerified: boolean;
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
  enrollmentNumber?: string;
  companyName?: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function postBff<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
      typeof json.message === 'string' ? json.message : 'Request failed',
    );
  }
  return json as T;
}

export function registerAccount(payload: {
  email: string;
  fullName: string;
  role: 'STUDENT' | 'RECRUITER';
  companyName?: string;
  enrollmentNumber?: string;
}) {
  return postBff<{ email: string; message: string }>(
    '/api/auth/register',
    payload,
  );
}

export function confirmSignupOtp(payload: { email: string; otpCode: string }) {
  return postBff<{ email: string; emailVerified: boolean; message: string }>(
    '/api/auth/confirm-signup',
    payload,
  );
}

export function resendSignupOtp(payload: { email: string }) {
  return postBff<{ message: string }>('/api/auth/resend-confirmation', payload);
}

export function sendLoginOtp(payload: { email: string }) {
  return postBff<{ challengeName: string; session: string; message: string }>(
    '/api/auth/login/send-otp',
    payload,
  );
}

export function verifyLoginOtp(payload: {
  email: string;
  session: string;
  otpCode: string;
}) {
  return postBff<{ user: AuthUser }>('/api/auth/login/verify-otp', payload);
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser }> {
  const res = await fetch('/api/auth/me', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      typeof json.code === 'string' ? json.code : 'UNAUTHORIZED',
      typeof json.message === 'string' ? json.message : 'Not authenticated',
    );
  }
  return json as { user: AuthUser };
}

export function logoutSession() {
  return postBff<{ message: string }>('/api/auth/logout', {});
}
