'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  fetchInterviews,
  rescheduleInterview,
  type InterviewItem,
  type InterviewOutcome,
} from '@/features/drives/api';
import {
  InterviewScheduleModal,
  type InterviewFormSubmitPayload,
} from './InterviewScheduleModal';

function formatInterviewRange(item: InterviewItem): string {
  const tz = item.timezone || 'Asia/Kolkata';
  const start = new Date(item.scheduledAt);
  if (Number.isNaN(start.getTime())) return item.scheduledAt;
  try {
    const dateStr = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeZone: tz,
    }).format(start);
    const startStr = new Intl.DateTimeFormat('en-IN', {
      timeStyle: 'short',
      timeZone: tz,
    }).format(start);
    if (item.endAt) {
      const end = new Date(item.endAt);
      if (!Number.isNaN(end.getTime())) {
        const endStr = new Intl.DateTimeFormat('en-IN', {
          timeStyle: 'short',
          timeZone: tz,
        }).format(end);
        return `${dateStr} · ${startStr} – ${endStr} (${tz})`;
      }
    }
    return `${dateStr} · ${startStr} (${tz})`;
  } catch {
    return item.scheduledAt;
  }
}

function getOutcomeBadge(outcome: InterviewOutcome): string {
  switch (outcome) {
    case 'PASSED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'FAILED':
    case 'CANCELLED':
    case 'NO_SHOW':
      return 'border-rose-200 bg-rose-50 text-rose-700';
    case 'SCHEDULED':
    default:
      return 'border-sky-200 bg-sky-50 text-sky-700';
  }
}

export function TpoInterviewsPanel() {
  const [items, setItems] = useState<InterviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | InterviewOutcome>(
    'ALL',
  );
  const [editing, setEditing] = useState<InterviewItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadInterviews = useCallback(async () => {
    setErrorMsg(null);
    try {
      const res = await fetchInterviews();
      setItems(res.items);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load scheduled interviews.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchInterviews()
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load scheduled interviews.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (outcomeFilter !== 'ALL' && item.outcome !== outcomeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (item.companyName ?? '').toLowerCase().includes(q) ||
        (item.driveTitle ?? '').toLowerCase().includes(q) ||
        (item.studentName ?? '').toLowerCase().includes(q) ||
        item.roundName.toLowerCase().includes(q)
      );
    });
  }, [items, search, outcomeFilter]);

  async function handleSaveReschedule(payload: InterviewFormSubmitPayload) {
    if (!editing) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await rescheduleInterview(
        editing.applicationId,
        editing.roundNumber,
        editing.interviewId,
        {
          roundName: payload.roundName,
          roundType: payload.roundType,
          scheduledAt: payload.scheduledAt,
          endAt: payload.endAt,
          timezone: payload.timezone,
          mode: payload.mode,
          locationOrLink: payload.locationOrLink,
          meetingUrl: payload.meetingUrl,
          venue: payload.venue,
          address: payload.address,
          instructions: payload.instructions,
          contactPerson: payload.contactPerson,
          contactEmail: payload.contactEmail,
          outcome: payload.outcome,
        },
      );
      setItems((prev) =>
        prev.map((i) =>
          i.interviewId === editing.interviewId ? res.interview : i,
        ),
      );
      setStatusMsg(
        `Updated interview schedule for ${editing.studentName ?? editing.applicationId}.`,
      );
      setEditing(null);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to update interview schedule.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Scheduled Interviews Overview
          </h2>
          <p className="text-xs text-slate-500">
            Monitor upcoming interviews across placement drives and reschedule
            when needed.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            aria-label="Search scheduled interviews"
            placeholder="Search student, company, round..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
          />
          <select
            aria-label="Filter interviews by status"
            value={outcomeFilter}
            onChange={(e) =>
              setOutcomeFilter(e.target.value as 'ALL' | InterviewOutcome)
            }
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
          >
            <option value="ALL">All statuses</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="PASSED">Passed</option>
            <option value="FAILED">Failed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <button
            type="button"
            onClick={() => void loadInterviews()}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {errorMsg ? (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {errorMsg}
        </p>
      ) : null}
      {statusMsg ? (
        <p role="status" className="text-xs font-medium text-emerald-700">
          {statusMsg}
        </p>
      ) : null}

      {loading ? (
        <p className="text-xs text-slate-500">
          Loading scheduled interviews...
        </p>
      ) : filtered.length === 0 ? (
        <p className="py-4 text-xs text-slate-500">
          No interviews scheduled across institution drives yet.
        </p>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <article
              key={item.interviewId}
              className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {item.studentName ?? item.studentId}
                  </span>
                  <span className="text-xs text-slate-400">·</span>
                  <span className="text-xs font-medium text-slate-700">
                    {item.companyName ?? 'Company'} —{' '}
                    {item.driveTitle ?? item.driveId}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${getOutcomeBadge(item.outcome)}`}
                  >
                    {item.outcome}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Round {item.roundNumber}: {item.roundName}
                  {item.roundType ? ` (${item.roundType})` : ''} ·{' '}
                  {item.mode === 'ONLINE' ? 'Online' : 'Offline'} ·{' '}
                  {formatInterviewRange(item)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {item.mode === 'ONLINE'
                    ? `Link: ${item.meetingUrl ?? item.locationOrLink}`
                    : `Venue: ${item.venue ?? item.locationOrLink}${item.address ? ` (${item.address})` : ''}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(item)}
                className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reschedule / Edit
              </button>
            </article>
          ))}
        </div>
      )}

      {editing ? (
        <InterviewScheduleModal
          title="Reschedule / Update Interview"
          subtitle={`${editing.studentName ?? editing.studentId} · ${editing.companyName ?? ''} (${editing.driveTitle ?? ''})`}
          existingInterview={editing}
          allowStatusEdit
          submitting={saving}
          onClose={() => setEditing(null)}
          onSubmit={handleSaveReschedule}
        />
      ) : null}
    </section>
  );
}
