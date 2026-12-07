'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import { fetchAuditLogs, type AuditLogItem } from '../api';

export function AuditActivityPanel() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [actorFilter, setActorFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [entityIdFilter, setEntityIdFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cleanActor = actorFilter.trim();
    const cleanType = entityTypeFilter.trim();
    const cleanId = entityIdFilter.trim();

    if ((cleanType && !cleanId) || (!cleanType && cleanId)) {
      return;
    }

    fetchAuditLogs({
      ...(cleanActor
        ? { actorId: cleanActor }
        : cleanType && cleanId
          ? { entityType: cleanType, entityId: cleanId }
          : {}),
      limit: 20,
    })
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
  }, [actorFilter, entityTypeFilter, entityIdFilter]);

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    setErrorMsg(null);
    try {
      const res = await fetchAuditLogs({
        ...(actorFilter.trim()
          ? { actorId: actorFilter.trim() }
          : entityTypeFilter.trim() && entityIdFilter.trim()
            ? {
                entityType: entityTypeFilter.trim(),
                entityId: entityIdFilter.trim(),
              }
            : {}),
        cursor: nextCursor,
        limit: 20,
      });
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load next audit page.',
      );
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">
        Institution Audit Activity
      </h2>

      <div className="grid gap-3 sm:grid-cols-3">
        <input
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value);
            if (e.target.value) {
              setEntityTypeFilter('');
              setEntityIdFilter('');
            }
          }}
          placeholder="Filter by Actor ID"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <input
          value={entityTypeFilter}
          onChange={(e) => {
            setEntityTypeFilter(e.target.value);
            if (e.target.value) setActorFilter('');
          }}
          placeholder="Entity Type (e.g. DRIVE)"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <input
          value={entityIdFilter}
          onChange={(e) => {
            setEntityIdFilter(e.target.value);
            if (e.target.value) setActorFilter('');
          }}
          placeholder="Entity ID (e.g. drv_1)"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
      </div>

      {errorMsg && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMsg}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading audit logs...</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500">No audit records found.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.auditId}
              className="rounded-lg border border-slate-200 p-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {item.action} · {item.targetEntityType}/{item.targetEntityId}
                </span>
                <span className="text-xs text-slate-500">{item.createdAt}</span>
              </div>
              <p className="mt-1 text-xs text-slate-700">{item.summary}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Actor: {item.actorId} · Request: {item.requestId}
              </p>
            </div>
          ))}
        </div>
      )}

      {nextCursor && (
        <button
          type="button"
          onClick={() => void handleLoadMore()}
          className="rounded-md border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-700"
        >
          Load More
        </button>
      )}
    </section>
  );
}
