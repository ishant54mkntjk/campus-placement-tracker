import { ApiClientError } from '@/features/auth/api';

export interface NotificationItem {
  notificationId: string;
  institutionId: string;
  userId: string;
  eventType?: string;
  title: string;
  message: string;
  isRead?: boolean;
  readAt?: string;
  createdAt: string;
}

async function callNotifProxy<T>(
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

export function fetchNotifications(params?: {
  unreadOnly?: boolean;
  cursor?: string;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.unreadOnly) qs.set('unreadOnly', 'true');
  if (params?.cursor) qs.set('cursor', params.cursor);
  if (params?.limit) qs.set('limit', String(params.limit));
  const query = qs.toString();

  return callNotifProxy<{
    items: NotificationItem[];
    unreadCount: number;
    nextCursor?: string;
  }>(`/v1/notifications${query ? `?${query}` : ''}`, { method: 'GET' });
}

export function markNotificationRead(
  notificationId: string,
  createdAt: string,
) {
  return callNotifProxy<{
    notification: NotificationItem;
    unreadCount: number;
  }>(`/v1/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
    body: { createdAt },
  });
}

export function markAllNotificationsRead() {
  return callNotifProxy<{ clearedCount: number; unreadCount: number }>(
    '/v1/notifications/read-all',
    { method: 'PATCH' },
  );
}
