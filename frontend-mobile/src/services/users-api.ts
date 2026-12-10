import { type MobileAuthUser } from '@/services/auth-api';
import type { UserRole } from '@/types/roles';
import { callAuthedMobileApi } from './api-client';

export interface MobileManagedUser extends MobileAuthUser {
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
  enrollmentNumber?: string;
  companyName?: string;
}

function callAuthedUsersApi<T>(
  path: string,
  options: { method: 'GET' | 'PATCH'; body?: unknown },
): Promise<T> {
  return callAuthedMobileApi<T>(path, options);
}

export function fetchMobileUsers(params?: {
  role?: UserRole;
  status?: 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED';
  search?: string;
  cursor?: string;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.role) qs.set('role', params.role);
  if (params?.status) qs.set('status', params.status);
  if (params?.search) qs.set('search', params.search);
  if (params?.cursor) qs.set('cursor', params.cursor);
  if (params?.limit) qs.set('limit', String(params.limit));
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
