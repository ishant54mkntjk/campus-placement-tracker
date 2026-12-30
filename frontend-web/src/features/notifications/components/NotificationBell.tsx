'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../api';

export function NotificationBell({ wsUrl }: { wsUrl?: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchNotifications({ limit: 15 })
        .then((res) => {
          if (cancelled) return;
          setItems(res.items);
          setUnreadCount(res.unreadCount);
          setErrorMsg(null);
        })
        .catch((err) => {
          if (!cancelled) {
            setErrorMsg(
              err instanceof ApiClientError
                ? err.message
                : 'Failed to load notifications.',
            );
          }
        });
    };

    load();

    const rawWsUrl = wsUrl ?? process.env.NEXT_PUBLIC_WS_URL;
    if (!rawWsUrl || typeof WebSocket === 'undefined') {
      return () => {
        cancelled = true;
      };
    }

    const buildWsUrl = (base: string, token?: string): string | null => {
      try {
        const parsed = new URL(base);
        if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
          return null;
        }
        if (
          parsed.hostname.endsWith('.amazonaws.com') &&
          (parsed.pathname === '' || parsed.pathname === '/')
        ) {
          parsed.pathname = '/dev';
        }
        if (token && !parsed.searchParams.has('token')) {
          parsed.searchParams.set('token', token);
        }
        return parsed.toString();
      } catch {
        return null;
      }
    };

    const MAX_RECONNECT_ATTEMPTS = 5;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const connect = async () => {
      if (cancelled) return;
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      let resolvedToken: string | undefined;
      try {
        const parsedBase = new URL(rawWsUrl);
        if (!parsedBase.searchParams.has('token')) {
          const tokenRes = await fetch('/api/auth/ws-token', {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!tokenRes.ok) {
            return;
          }
          const tokenJson = (await tokenRes.json()) as { token?: string };
          if (!tokenJson.token) {
            return;
          }
          resolvedToken = tokenJson.token;
        }
      } catch {
        return;
      }

      if (cancelled) return;
      const targetWsUrl = buildWsUrl(rawWsUrl, resolvedToken);
      if (!targetWsUrl) return;

      let opened = false;
      const ws = new WebSocket(targetWsUrl);
      socket = ws;
      ws.onopen = () => {
        opened = true;
        attempts = 0;
        load();
      };
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as { type?: string };
          if (data.type === 'NOTIFICATION_CREATED') {
            load();
          }
        } catch {
          // Ignore malformed real-time hint frames.
        }
      };
      ws.onerror = () => {
        // Handled cleanly by onclose backoff.
      };
      ws.onclose = (event) => {
        if (socket === ws) {
          socket = null;
        }
        if (cancelled) return;
        // Stop on policy/auth closures, or if the handshake failed before opening (e.g. HTTP 401/403 -> browser code 1006) after 1 retry.
        if (
          event.code === 1008 ||
          event.code === 4401 ||
          event.code === 4403 ||
          (!opened && attempts >= 1) ||
          attempts >= MAX_RECONNECT_ATTEMPTS
        ) {
          return;
        }
        attempts += 1;
        const delayMs = Math.min(30_000, 1000 * 2 ** Math.min(attempts, 5));
        reconnectTimer = setTimeout(() => {
          void connect();
        }, delayMs);
      };
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        socket.close();
        socket = null;
      }
    };
  }, [wsUrl]);

  const handleMarkRead = async (n: NotificationItem) => {
    try {
      const res = await markNotificationRead(n.notificationId, n.createdAt);
      setItems((prev) =>
        prev.map((item) =>
          item.notificationId === n.notificationId ? res.notification : item,
        ),
      );
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Mark read failed.',
      );
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await markAllNotificationsRead();
      setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Mark all read failed.',
      );
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Notifications"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
      >
        <span>Notifications</span>
        {unreadCount > 0 && (
          <span
            data-testid="notif-unread-badge"
            className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-bold text-white"
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Notifications
            </h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>

          {errorMsg && <p className="mb-2 text-xs text-red-600">{errorMsg}</p>}

          {items.length === 0 ? (
            <p className="text-xs text-slate-500">No notifications yet.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {items.map((n) => (
                <div
                  key={n.notificationId}
                  className={`rounded-lg border p-2.5 text-xs ${
                    n.isRead
                      ? 'border-slate-200 bg-white'
                      : 'border-indigo-200 bg-indigo-50/50'
                  }`}
                >
                  <p className="font-semibold text-slate-900">{n.title}</p>
                  <p className="mt-0.5 text-slate-600">{n.message}</p>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(n)}
                      className="mt-1.5 font-semibold text-indigo-600 hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
