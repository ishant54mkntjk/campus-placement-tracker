'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import { fetchAuditLogs, type AuditLogItem } from '../api';

const ACTION_LABELS: Readonly<Record<string, string>> = {
  LOGIN_SUCCEEDED: 'Login Succeeded',
  LOGIN_FAILED: 'Login Failed',
  LOGIN_OTP_REQUESTED: 'Login OTP Requested',
  USER_LOGOUT: 'User Logged Out',
  USER_REGISTERED: 'User Registered',
  USER_EMAIL_VERIFIED: 'Email Verified',
  USER_STATUS_UPDATED: 'User Status Updated',
  TPO_ADMIN_BOOTSTRAPPED: 'TPO Admin Bootstrapped',
  DRIVE_CREATED: 'Drive Created',
  DRIVE_UPDATED: 'Drive Updated',
  DRIVE_STATUS_UPDATED: 'Drive Status Updated',
  DRIVE_RECRUITER_ASSIGNED: 'Recruiter Assigned',
  DRIVE_RECRUITER_UNASSIGNED: 'Recruiter Unassigned',
  DRIVE_DELETED: 'Drive Deleted',
  DRIVE_ARCHIVED: 'Drive Archived',
  PAYMENT_PENDING: 'Payment Initiated',
  PAYMENT_SUCCEEDED: 'Payment Succeeded',
  PAYMENT_FAILED: 'Payment Failed',
  PAYMENT_REFUNDED: 'Payment Refunded',
  PAYMENT_REFUND_FAILED: 'Payment Refund Failed',
};

function getActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .split('_')
    .map((part) =>
      part.length > 0
        ? part[0]!.toUpperCase() + part.slice(1).toLowerCase()
        : part,
    )
    .join(' ');
}

function getActionBadgeClass(action: string): string {
  switch (action) {
    case 'LOGIN_SUCCEEDED':
    case 'PAYMENT_SUCCEEDED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'LOGIN_OTP_REQUESTED':
      return 'border-sky-200 bg-sky-50 text-sky-700';
    case 'USER_LOGOUT':
      return 'border-slate-200 bg-slate-100 text-slate-700';
    case 'PAYMENT_FAILED':
    case 'PAYMENT_REFUND_FAILED':
    case 'LOGIN_FAILED':
      return 'border-rose-200 bg-rose-50 text-rose-700';
    case 'PAYMENT_REFUNDED':
      return 'border-purple-200 bg-purple-50 text-purple-700';
    default:
      return 'border-slate-200 bg-slate-50 text-slate-700';
  }
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AuditActivityPanel() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [actorFilter, setActorFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [entityIdFilter, setEntityIdFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [selectedEvent, setSelectedEvent] = useState<AuditLogItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const buildQueryParams = useCallback(
    (cursor?: string) => {
      const cleanActor = actorFilter.trim();
      const cleanType = entityTypeFilter.trim();
      const cleanId = entityIdFilter.trim();
      return {
        ...(cleanActor
          ? { actorId: cleanActor }
          : cleanType && cleanId
            ? { entityType: cleanType, entityId: cleanId }
            : {}),
        ...(cursor ? { cursor } : {}),
        limit: 20,
      };
    },
    [actorFilter, entityTypeFilter, entityIdFilter],
  );

  const loadInitial = useCallback(
    async (isRefresh = false) => {
      const cleanType = entityTypeFilter.trim();
      const cleanId = entityIdFilter.trim();
      if ((cleanType && !cleanId) || (!cleanType && cleanId)) {
        return;
      }

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await fetchAuditLogs(buildQueryParams());
        setItems(res.items);
        setNextCursor(res.nextCursor);
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load audit logs.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildQueryParams, entityTypeFilter, entityIdFilter],
  );

  useEffect(() => {
    let cancelled = false;
    const cleanType = entityTypeFilter.trim();
    const cleanId = entityIdFilter.trim();
    if ((cleanType && !cleanId) || (!cleanType && cleanId)) {
      return;
    }

    fetchAuditLogs(buildQueryParams())
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setNextCursor(res.nextCursor);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load audit logs.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buildQueryParams, entityTypeFilter, entityIdFilter]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setErrorMsg(null);
    setLoadingMore(true);
    try {
      const res = await fetchAuditLogs(buildQueryParams(nextCursor));
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load next audit page.',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleClearFilters = () => {
    setActorFilter('');
    setEntityTypeFilter('');
    setEntityIdFilter('');
    setActionFilter('ALL');
  };

  const availableActions = useMemo(() => {
    const unique = new Set<string>();
    for (const item of items) {
      if (item.action) unique.add(item.action);
    }
    return [...unique].sort();
  }, [items]);

  const filteredItems = useMemo(() => {
    if (actionFilter === 'ALL') return items;
    return items.filter((item) => item.action === actionFilter);
  }, [items, actionFilter]);

  const hasActiveFilters = Boolean(
    actorFilter.trim() ||
    entityTypeFilter.trim() ||
    entityIdFilter.trim() ||
    actionFilter !== 'ALL',
  );

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Institution Audit Activity
            </h2>
            {!loading && (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {filteredItems.length}{' '}
                {filteredItems.length === 1 ? 'event' : 'events'} loaded
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Monitor and review important activities across your institution.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || refreshing}
          onClick={() => void loadInitial(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
        >
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block text-xs font-medium text-slate-600">
          Actor ID
          <input
            aria-label="Filter by Actor ID"
            value={actorFilter}
            onChange={(e) => {
              setActorFilter(e.target.value);
              if (e.target.value) {
                setEntityTypeFilter('');
                setEntityIdFilter('');
              }
            }}
            placeholder="Search Actor ID..."
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </label>

        <label className="block text-xs font-medium text-slate-600">
          Entity Type
          <input
            aria-label="Entity Type"
            value={entityTypeFilter}
            onChange={(e) => {
              setEntityTypeFilter(e.target.value);
              if (e.target.value) setActorFilter('');
            }}
            placeholder="e.g. DRIVE, USER, PAYMENT"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </label>

        <label className="block text-xs font-medium text-slate-600">
          Entity ID
          <input
            aria-label="Entity ID"
            value={entityIdFilter}
            onChange={(e) => {
              setEntityIdFilter(e.target.value);
              if (e.target.value) setActorFilter('');
            }}
            placeholder="e.g. drv_1"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </label>

        <label className="block text-xs font-medium text-slate-600">
          Event Action
          <select
            aria-label="Filter by Event Action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Actions</option>
            {availableActions.map((act) => (
              <option key={act} value={act}>
                {getActionLabel(act)}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-end">
          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={handleClearFilters}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear Filters
          </button>
        </div>
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {errorMsg}
        </p>
      )}

      {/* Table */}
      {loading ? (
        <div className="rounded-lg border border-slate-100 bg-slate-50/50 py-10 text-center text-sm text-slate-500">
          Loading audit logs...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
          No audit records found.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3.5 py-3">Event / Action</th>
                <th className="px-3.5 py-3">Actor</th>
                <th className="px-3.5 py-3">Entity</th>
                <th className="px-3.5 py-3">Description</th>
                <th className="px-3.5 py-3">Date &amp; Time</th>
                <th className="px-3.5 py-3">Request ID</th>
                <th className="px-3.5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredItems.map((item) => (
                <tr
                  key={item.auditId}
                  className="transition hover:bg-slate-50/80"
                >
                  <td className="px-3.5 py-3 align-top">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getActionBadgeClass(
                        item.action,
                      )}`}
                    >
                      {getActionLabel(item.action)}
                    </span>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      {item.action}
                    </div>
                  </td>
                  <td className="px-3.5 py-3 align-top font-mono text-slate-700">
                    <span
                      title={item.actorId}
                      className="block max-w-[140px] truncate"
                    >
                      {item.actorId || 'Not available'}
                    </span>
                  </td>
                  <td className="px-3.5 py-3 align-top">
                    <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                      {item.targetEntityType || 'Not available'}
                    </span>
                    <div
                      title={item.targetEntityId}
                      className="mt-0.5 max-w-[140px] truncate font-mono text-[11px] text-slate-500"
                    >
                      {item.targetEntityId || 'Not available'}
                    </div>
                  </td>
                  <td className="max-w-[260px] px-3.5 py-3 align-top text-slate-700">
                    {item.summary || 'Not available'}
                  </td>
                  <td
                    title={item.createdAt}
                    className="whitespace-nowrap px-3.5 py-3 align-top text-slate-600"
                  >
                    {formatDateTime(item.createdAt)}
                  </td>
                  <td className="px-3.5 py-3 align-top font-mono text-[11px] text-slate-500">
                    <span
                      title={item.requestId}
                      className="block max-w-[110px] truncate"
                    >
                      {item.requestId || 'Not available'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-3 text-right align-top">
                    <button
                      type="button"
                      onClick={() => setSelectedEvent(item)}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-600 shadow-2xs transition hover:border-indigo-200 hover:bg-indigo-50"
                    >
                      View Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextCursor && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loadingMore ? 'Loading more...' : 'Load More'}
          </button>
        </div>
      )}

      {/* Read-only Event Details Side Drawer */}
      {selectedEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-drawer-title"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getActionBadgeClass(
                      selectedEvent.action,
                    )}`}
                  >
                    {getActionLabel(selectedEvent.action)}
                  </span>
                  <h3
                    id="audit-drawer-title"
                    className="mt-2 text-base font-semibold text-slate-900"
                  >
                    Audit Event Details
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>

              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Event Name
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-900">
                    {selectedEvent.action}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Description
                  </dt>
                  <dd className="mt-0.5 text-slate-800">
                    {selectedEvent.summary || 'Not available'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Actor ID
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-slate-800">
                    {selectedEvent.actorId || 'Not available'}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Entity Type
                    </dt>
                    <dd className="mt-0.5 text-xs font-semibold text-slate-800">
                      {selectedEvent.targetEntityType || 'Not available'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Entity ID
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-xs text-slate-800">
                      {selectedEvent.targetEntityId || 'Not available'}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Exact Timestamp
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-800">
                    {selectedEvent.createdAt || 'Not available'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Request ID
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-slate-800">
                    {selectedEvent.requestId || 'Not available'}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Audit ID
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-xs text-slate-600">
                      {selectedEvent.auditId || 'Not available'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Institution ID
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-xs text-slate-600">
                      {selectedEvent.institutionId || 'Not available'}
                    </dd>
                  </div>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
