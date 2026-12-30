'use client';

import { useEffect, useState } from 'react';
import type {
  InterviewItem,
  InterviewOutcome,
  InterviewRoundType,
} from '@/features/drives/api';

export interface InterviewFormSubmitPayload {
  roundNumber: number;
  roundName: string;
  roundType: InterviewRoundType;
  scheduledAt: string;
  endAt: string;
  timezone: string;
  mode: 'ONLINE' | 'IN_PERSON';
  locationOrLink: string;
  meetingUrl?: string;
  venue?: string;
  address?: string;
  instructions?: string;
  contactPerson?: string;
  contactEmail?: string;
  outcome?: InterviewOutcome;
}

const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'Europe/London',
  'Asia/Singapore',
] as const;

const ROUND_TYPES: InterviewRoundType[] = [
  'Aptitude',
  'Technical',
  'HR',
  'Managerial',
  'Other',
];

function getDefaultDateAndTimes(isoStart?: string, isoEnd?: string) {
  const start = isoStart
    ? new Date(isoStart)
    : new Date(Date.now() + 2 * 86400 * 1000);
  const end = isoEnd
    ? new Date(isoEnd)
    : new Date(start.getTime() + 45 * 60 * 1000);

  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const startTime = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
  const endTime = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
  return { dateStr, startTime, endTime };
}

function toUtcIso(dateStr: string, timeStr: string, timezone: string): string {
  // Construct local or IST offset cleanly: for Asia/Kolkata use +05:30; for UTC use Z; otherwise local Date
  if (timezone === 'Asia/Kolkata') {
    return new Date(`${dateStr}T${timeStr}:00+05:30`).toISOString();
  }
  if (timezone === 'UTC') {
    return new Date(`${dateStr}T${timeStr}:00Z`).toISOString();
  }
  return new Date(`${dateStr}T${timeStr}:00`).toISOString();
}

export function InterviewScheduleModal({
  title,
  subtitle,
  existingInterview,
  defaultRoundNumber = 1,
  allowStatusEdit = false,
  submitting = false,
  onClose,
  onSubmit,
}: {
  title: string;
  subtitle?: string;
  existingInterview?: InterviewItem | null;
  defaultRoundNumber?: number;
  allowStatusEdit?: boolean;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (payload: InterviewFormSubmitPayload) => Promise<void> | void;
}) {
  const initialTimes = getDefaultDateAndTimes(
    existingInterview?.scheduledAt,
    existingInterview?.endAt,
  );

  const [interviewDate, setInterviewDate] = useState(initialTimes.dateStr);
  const [startTime, setStartTime] = useState(
    existingInterview ? initialTimes.startTime : '10:00',
  );
  const [endTime, setEndTime] = useState(
    existingInterview ? initialTimes.endTime : '10:45',
  );
  const [timezone, setTimezone] = useState(
    existingInterview?.timezone || 'Asia/Kolkata',
  );
  const [mode, setMode] = useState<'ONLINE' | 'IN_PERSON'>(
    existingInterview?.mode ?? 'ONLINE',
  );
  const [roundType, setRoundType] = useState<InterviewRoundType>(
    existingInterview?.roundType ?? 'Technical',
  );
  const [roundNumber, setRoundNumber] = useState(
    existingInterview?.roundNumber ?? defaultRoundNumber,
  );
  const [roundName, setRoundName] = useState(
    existingInterview?.roundName ?? 'Technical Interview',
  );
  const [meetingUrl, setMeetingUrl] = useState(
    existingInterview?.meetingUrl ??
      (existingInterview?.mode === 'ONLINE'
        ? existingInterview.locationOrLink
        : ''),
  );
  const [venue, setVenue] = useState(
    existingInterview?.venue ??
      (existingInterview?.mode === 'IN_PERSON'
        ? existingInterview.locationOrLink
        : ''),
  );
  const [address, setAddress] = useState(existingInterview?.address ?? '');
  const [instructions, setInstructions] = useState(
    existingInterview?.instructions ?? '',
  );
  const [contactPerson, setContactPerson] = useState(
    existingInterview?.contactPerson ?? '',
  );
  const [contactEmail, setContactEmail] = useState(
    existingInterview?.contactEmail ?? '',
  );
  const [outcome, setOutcome] = useState<InterviewOutcome>(
    existingInterview?.outcome ?? 'SCHEDULED',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!interviewDate || !startTime || !endTime) {
      setErrorMsg('Please select interview date, start time, and end time.');
      return;
    }

    const scheduledAt = toUtcIso(interviewDate, startTime, timezone);
    const endAt = toUtcIso(interviewDate, endTime, timezone);
    if (new Date(endAt).getTime() <= new Date(scheduledAt).getTime()) {
      setErrorMsg('End time must be after start time.');
      return;
    }

    if (mode === 'ONLINE') {
      const trimmedUrl = meetingUrl.trim();
      if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
        setErrorMsg(
          'Please enter a valid meeting URL starting with https:// or http://.',
        );
        return;
      }
    } else if (venue.trim().length < 2) {
      setErrorMsg('Please enter the interview venue.');
      return;
    }

    if (
      contactEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())
    ) {
      setErrorMsg('Please enter a valid contact email address.');
      return;
    }

    const resolvedLocation =
      mode === 'ONLINE'
        ? meetingUrl.trim()
        : address.trim()
          ? `${venue.trim()}, ${address.trim()}`
          : venue.trim();

    await onSubmit({
      roundNumber,
      roundName: roundName.trim() || `${roundType} Interview`,
      roundType,
      scheduledAt,
      endAt,
      timezone,
      mode,
      locationOrLink: resolvedLocation,
      ...(mode === 'ONLINE'
        ? { meetingUrl: meetingUrl.trim() }
        : {
            venue: venue.trim(),
            ...(address.trim() ? { address: address.trim() } : {}),
          }),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      ...(contactPerson.trim() ? { contactPerson: contactPerson.trim() } : {}),
      ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}),
      ...(allowStatusEdit ? { outcome } : {}),
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="int-round-type"
                className="block text-xs font-medium text-slate-700"
              >
                Interview Round
              </label>
              <select
                id="int-round-type"
                value={roundType}
                onChange={(e) => {
                  const next = e.target.value as InterviewRoundType;
                  setRoundType(next);
                  if (!existingInterview) {
                    setRoundName(`${next} Round`);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              >
                {ROUND_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="int-round-number"
                className="block text-xs font-medium text-slate-700"
              >
                Round #
              </label>
              <input
                id="int-round-number"
                type="number"
                min={1}
                max={20}
                disabled={Boolean(existingInterview)}
                value={roundNumber}
                onChange={(e) =>
                  setRoundNumber(Math.max(1, Number(e.target.value) || 1))
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="int-round-name"
                className="block text-xs font-medium text-slate-700"
              >
                Round Label
              </label>
              <input
                id="int-round-name"
                value={roundName}
                onChange={(e) => setRoundName(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="int-date"
                className="block text-xs font-medium text-slate-700"
              >
                Interview Date
              </label>
              <input
                id="int-date"
                type="date"
                required
                value={interviewDate}
                onChange={(e) => setInterviewDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="int-start-time"
                className="block text-xs font-medium text-slate-700"
              >
                Start Time
              </label>
              <input
                id="int-start-time"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="int-end-time"
                className="block text-xs font-medium text-slate-700"
              >
                End Time
              </label>
              <input
                id="int-end-time"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="int-timezone"
                className="block text-xs font-medium text-slate-700"
              >
                Time Zone
              </label>
              <select
                id="int-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="int-mode"
                className="block text-xs font-medium text-slate-700"
              >
                Interview Mode
              </label>
              <select
                id="int-mode"
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as 'ONLINE' | 'IN_PERSON')
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="ONLINE">Online</option>
                <option value="IN_PERSON">Offline (In Person)</option>
              </select>
            </div>
          </div>

          {mode === 'ONLINE' ? (
            <div>
              <label
                htmlFor="int-meeting-url"
                className="block text-xs font-medium text-slate-700"
              >
                Meeting URL
              </label>
              <input
                id="int-meeting-url"
                type="url"
                required
                placeholder="https://meet.google.com/abc-defg-hij"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="int-venue"
                  className="block text-xs font-medium text-slate-700"
                >
                  Venue
                </label>
                <input
                  id="int-venue"
                  required
                  placeholder="Placement Seminar Hall B"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="int-address"
                  className="block text-xs font-medium text-slate-700"
                >
                  Address / Room Details
                </label>
                <input
                  id="int-address"
                  placeholder="Block C, 2nd Floor"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="int-instructions"
              className="block text-xs font-medium text-slate-700"
            >
              Interview Instructions
            </label>
            <textarea
              id="int-instructions"
              rows={3}
              placeholder="Carry college ID, updated resume, and join 10 minutes early."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="int-contact-person"
                className="block text-xs font-medium text-slate-700"
              >
                Contact Person (Optional)
              </label>
              <input
                id="int-contact-person"
                placeholder="Riya HR"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="int-contact-email"
                className="block text-xs font-medium text-slate-700"
              >
                Contact Email (Optional)
              </label>
              <input
                id="int-contact-email"
                type="email"
                placeholder="talent@company.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
              />
            </div>
          </div>

          {allowStatusEdit ? (
            <div>
              <label
                htmlFor="int-outcome"
                className="block text-xs font-medium text-slate-700"
              >
                Interview Status
              </label>
              <select
                id="int-outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as InterviewOutcome)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="SCHEDULED">Scheduled</option>
                <option value="PASSED">Passed</option>
                <option value="FAILED">Failed</option>
                <option value="CANCELLED">Cancelled</option>
                <option value="NO_SHOW">No Show</option>
              </select>
            </div>
          ) : null}

          {errorMsg ? (
            <p role="alert" className="text-xs font-medium text-rose-600">
              {errorMsg}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting
                ? 'Saving...'
                : existingInterview
                  ? 'Save Changes'
                  : 'Schedule Interview'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
