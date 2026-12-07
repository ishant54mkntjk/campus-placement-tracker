import { MobileApiError } from '@/services/auth-api';
import { loadMobileSessionTokens } from '@/services/secure-session';
import { parseMobileEnv } from '@/utils/env';

export interface MobileNotificationItem {
  notificationId: string;
  title: string;
  message: string;
  isRead?: boolean;
  createdAt: string;
}

function getApiBaseUrl(): string {
  const env = parseMobileEnv();
  if (!env.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is not configured');
  }
  return env.EXPO_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
}

async function callAuthedNotifApi<T>(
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

export function fetchMobileNotifications() {
  return callAuthedNotifApi<{
    items: MobileNotificationItem[];
    unreadCount: number;
  }>('/v1/notifications?limit=15', { method: 'GET' });
}

export function markMobileNotificationRead(
  notificationId: string,
  createdAt: string,
) {
  return callAuthedNotifApi<{
    notification: MobileNotificationItem;
    unreadCount: number;
  }>(`/v1/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
    body: { createdAt },
  });
}

export function markAllMobileNotificationsRead() {
  return callAuthedNotifApi<{ clearedCount: number; unreadCount: number }>(
    '/v1/notifications/read-all',
    { method: 'PATCH' },
  );
}
