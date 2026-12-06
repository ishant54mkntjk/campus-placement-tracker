import { ApiClientError, type AuthUser } from '@/features/auth/api';
import type { UserRole } from '@/types/roles';

export interface ManagedUser extends AuthUser {
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
  enrollmentNumber?: string;
  companyName?: string;
  createdAt?: string;
  updatedAt?: string;
}

async function callProxy<T>(
  path: string,
  options: { method: 'GET' | 'PATCH'; body?: unknown },
): Promise<T> {
  const res = await fetch(`/api/proxy${path}`, {
    method: options.method,
    headers:
      options.body !== undefined
        ? { 'Content-Type': 'application/json' }
        : undefined,
    credentials: 'same-origin',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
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

export function fetchUsersList(params: {
  role?: UserRole;
  status?: 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED';
  search?: string;
  limit?: number;
  cursor?: string;
}) {
  const qs = new URLSearchParams();
  if (params.role) qs.set('role', params.role);
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.cursor) qs.set('cursor', params.cursor);

  const queryStr = qs.toString();
  return callProxy<{ items: ManagedUser[]; nextCursor?: string }>(
    `/v1/users${queryStr ? `?${queryStr}` : ''}`,
    { method: 'GET' },
  );
}

export function updateMyProfile(payload: {
  fullName?: string;
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
  enrollmentNumber?: string;
  companyName?: string;
}) {
  return callProxy<{ user: ManagedUser }>('/v1/users/me', {
    method: 'PATCH',
    body: payload,
  });
}

export function updateUserStatus(
  userId: string,
  payload: { accountStatus: 'ACTIVE' | 'DISABLED'; reason?: string },
) {
  return callProxy<{ user: ManagedUser }>(
    `/v1/users/${encodeURIComponent(userId)}/status`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
}
