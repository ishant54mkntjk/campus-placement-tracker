import { MobileApiError, type MobileAuthUser } from '@/services/auth-api';
import { loadMobileSessionTokens } from '@/services/secure-session';
import type { UserRole } from '@/types/roles';
import { parseMobileEnv } from '@/utils/env';

export interface MobileManagedUser extends MobileAuthUser {
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
  enrollmentNumber?: string;
  companyName?: string;
}

function getApiBaseUrl(): string {
  const env = parseMobileEnv();
  if (!env.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is not configured');
  }
  return env.EXPO_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
}

async function callAuthedUsersApi<T>(
  path: string,
  options: { method: 'GET' | 'PATCH'; body?: unknown },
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

export function fetchMobileUsers(params?: {
  role?: UserRole;
  status?: 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED';
  search?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.role) qs.set('role', params.role);
  if (params?.status) qs.set('status', params.status);
  if (params?.search) qs.set('search', params.search);
  const queryStr = qs.toString();

  return callAuthedUsersApi<{
    items: MobileManagedUser[];
    nextCursor?: string;
  }>(`/v1/users${queryStr ? `?${queryStr}` : ''}`, { method: 'GET' });
}

export function updateMobileMyProfile(payload: {
  fullName?: string;
  branch?: string;
  cgpa?: number;
  companyName?: string;
}) {
  return callAuthedUsersApi<{ user: MobileManagedUser }>('/v1/users/me', {
    method: 'PATCH',
    body: payload,
  });
}

export function updateMobileUserStatus(
  userId: string,
  payload: { accountStatus: 'ACTIVE' | 'DISABLED'; reason?: string },
) {
  return callAuthedUsersApi<{ user: MobileManagedUser }>(
    `/v1/users/${encodeURIComponent(userId)}/status`,
    { method: 'PATCH', body: payload },
  );
}
