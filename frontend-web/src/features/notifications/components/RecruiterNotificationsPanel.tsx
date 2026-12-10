'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import { formatDateTime } from '@/features/payments/utils';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../api';

export function RecruiterNotificationsPanel() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchNotifications({ limit: 10 })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setUnreadCount(res.unreadCount);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load notifications.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleMarkRead(item: NotificationItem) {
    if (busyId || item.isRead) return;
    setBusyId(item.notificationId);
    setErrorMsg(null);
    try {
      const res = await markNotificationRead(
        item.notificationId,
        item.createdAt,
      );
      setItems((prev) =>
        prev.map((n) =>
          n.notificationId === item.notificationId ? res.notification : n,
        ),
      );
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Mark read failed.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setErrorMsg(null);
    try {
      const res = await markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Mark all read failed.',
      );
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Notifications
          </h3>
          {unreadCount > 0 ? (
            <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white">
              {unreadCount} unread
            </span>
          ) : null}
        </div>
        {unreadCount > 0 ? (
          <button
            type="button"
            disabled={markingAll}
            onClick={() => void handleMarkAllRead()}
            className="text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline disabled:opacity-50"
          >
            {markingAll ? 'Marking...' : 'Mark all read'}
          </button>
        ) : null}
      </div>

      {errorMsg ? (
        <p role="alert" className="mt-3 text-xs text-rose-600">
          {errorMsg}
        </p>
      ) : null}

      <div className="mt-3 space-y-2.5">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 animate-pulse rounded-lg border border-slate-100 bg-slate-50"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            No notifications yet.
          </p>
        ) : (
          items.map((n) => (
            <div
              key={n.notificationId}
              className={`rounded-lg border p-3 text-xs transition-colors ${
                n.isRead
                  ? 'border-slate-100 bg-white'
                  : 'border-slate-200 bg-slate-50/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {!n.isRead ? (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-600"
                      />
                    ) : null}
                    <p className="truncate font-semibold text-slate-900">
                      {n.title}
                    </p>
                  </div>
                  <p className="mt-1 text-slate-600">{n.message}</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {formatDateTime(n.createdAt)}
                  </p>
                </div>
                {!n.isRead ? (
                  <button
                    type="button"
                    disabled={busyId === n.notificationId}
                    onClick={() => void handleMarkRead(n)}
                    className="shrink-0 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
