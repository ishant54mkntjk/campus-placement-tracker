'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClientError, logoutSession } from '@/features/auth/api';
import {
  applyToDrive,
  fetchDrives,
  fetchInterviews,
  fetchMyApplications,
  fetchMyOffers,
  respondToOffer,
  withdrawApplication,
  type ApplicationItem,
  type ApplicationStatus,
  type DriveItem,
  type InterviewItem,
  type OfferItem,
} from '@/features/drives/api';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { RecruiterNotificationsPanel } from '@/features/notifications/components/RecruiterNotificationsPanel';
import { formatShortDate, getCompanyInitials } from '@/features/payments/utils';
import { FileUploadPanel } from '@/features/uploads/components/FileUploadPanel';
import { type ManagedUser } from '@/features/users/api';
import { ProfileCard } from '@/features/users/components/ProfileCard';

export type StudentTab =
  'overview' | 'drives' | 'applications' | 'resumes' | 'profile';

type DriveFilter = 'ALL' | 'ELIGIBLE' | 'APPLIED' | 'NOT_ELIGIBLE';

const WITHDRAWABLE_STATUSES = new Set<ApplicationStatus>([
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
]);

function getAppStatusMeta(status: ApplicationStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'SELECTED':
    case 'OFFER_ISSUED':
      return {
        label: status === 'OFFER_ISSUED' ? 'Offer Issued' : 'Selected',
        badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      };
    case 'SHORTLISTED':
      return {
        label: 'Shortlisted',
        badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
      };
    case 'INTERVIEW_SCHEDULED':
      return {
        label: 'Interview Scheduled',
        badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
      };
    case 'REJECTED':
    case 'WITHDRAWN':
      return {
        label: status === 'REJECTED' ? 'Rejected' : 'Withdrawn',
        badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
      };
    case 'APPLIED':
    default:
      return {
        label: 'Applied',
        badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
      };
  }
}

function isDeadlinePassed(deadlineIso: string): boolean {
  const ms = new Date(deadlineIso).getTime();
  return Number.isNaN(ms) || Date.now() > ms;
}

function getDriveEligibilityBadge(drive: DriveItem): {
  kind: 'APPLIED' | 'DEADLINE_PASSED' | 'ELIGIBLE' | 'NOT_ELIGIBLE';
  label: string;
  badgeClass: string;
} {
  if (drive.hasApplied) {
    return {
      kind: 'APPLIED',
      label: 'Applied',
      badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    };
  }
  if (isDeadlinePassed(drive.applicationDeadline)) {
    return {
      kind: 'DEADLINE_PASSED',
      label: 'Deadline Passed',
      badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
    };
  }
  if (drive.eligibility?.eligible !== false) {
    return {
      kind: 'ELIGIBLE',
      label: 'Eligible',
      badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    };
  }
  return {
    kind: 'NOT_ELIGIBLE',
    label: 'Not Eligible',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
  };
}

function formatInterviewSchedule(item: InterviewItem): string {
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

function getCountdownLabel(
  scheduledAt: string,
  outcome: InterviewItem['outcome'],
): string | null {
  if (outcome !== 'SCHEDULED') return null;
  const diffMs = new Date(scheduledAt).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs < 0) return null;
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 2) return 'Starting soon';
  if (diffHours < 24) return 'Today';
  const days = Math.ceil(diffHours / 24);
  return `In ${days} day${days === 1 ? '' : 's'}`;
}

export function StudentWorkspace({
  initialUser,
}: {
  initialUser: ManagedUser;
}) {
  const router = useRouter();
  const [user, setUser] = useState<ManagedUser>(initialUser);
  const [activeTab, setActiveTab] = useState<StudentTab>('overview');
  const tabRefs = useRef<Partial<Record<StudentTab, HTMLButtonElement | null>>>(
    {},
  );

  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [interviews, setInterviews] = useState<InterviewItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);

  const [driveSearch, setDriveSearch] = useState('');
  const [driveFilter, setDriveFilter] = useState<DriveFilter>('ALL');

  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<
    'ALL' | ApplicationStatus
  >('ALL');

  const [inspectedDrive, setInspectedDrive] = useState<DriveItem | null>(null);
  const [pendingWithdraw, setPendingWithdraw] =
    useState<ApplicationItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const fetchSnapshot = useCallback(async () => {
    const [dRes, aRes, oRes, iRes] = await Promise.all([
      fetchDrives(),
      fetchMyApplications(),
      fetchMyOffers(),
      fetchInterviews().catch(() => ({ items: [] as InterviewItem[] })),
    ]);
    return {
      drives: dRes.items,
      applications: aRes.items,
      offers: oRes.items,
      interviews: iRes.items,
    };
  }, []);

  const loadWorkspaceData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      setErrorMsg(null);
      try {
        const snapshot = await fetchSnapshot();
        setDrives(snapshot.drives);
        setApplications(snapshot.applications);
        setOffers(snapshot.offers);
        setInterviews(snapshot.interviews);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load placement data.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchSnapshot],
  );

  useEffect(() => {
    let cancelled = false;
    fetchSnapshot()
      .then((snapshot) => {
        if (cancelled) return;
        setDrives(snapshot.drives);
        setApplications(snapshot.applications);
        setOffers(snapshot.offers);
        setInterviews(snapshot.interviews);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load placement data.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchSnapshot]);

  useEffect(() => {
    const activeEl = tabRefs.current[activeTab];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({
        behavior: 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    }
  }, [activeTab]);

  useEffect(() => {
    if (!inspectedDrive && !pendingWithdraw) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectedDrive(null);
        setPendingWithdraw(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedDrive, pendingWithdraw]);

  const profileCompletion = useMemo(() => {
    const missing: string[] = [];
    if (!user.branch?.trim()) missing.push('Branch');
    if (typeof user.cgpa !== 'number') missing.push('CGPA');
    if (typeof user.graduationYear !== 'number')
      missing.push('Graduation Year');
    const completed = 3 - missing.length;
    return {
      completed,
      total: 3,
      isComplete: missing.length === 0,
      missing,
    };
  }, [user.branch, user.cgpa, user.graduationYear]);

  const eligibleDrivesCount = useMemo(
    () =>
      drives.filter((d) => getDriveEligibilityBadge(d).kind === 'ELIGIBLE')
        .length,
    [drives],
  );

  const filteredDrives = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    return drives.filter((d) => {
      const badge = getDriveEligibilityBadge(d);
      if (driveFilter === 'ELIGIBLE' && badge.kind !== 'ELIGIBLE') {
        return false;
      }
      if (driveFilter === 'APPLIED' && badge.kind !== 'APPLIED') {
        return false;
      }
      if (
        driveFilter === 'NOT_ELIGIBLE' &&
        badge.kind !== 'NOT_ELIGIBLE' &&
        badge.kind !== 'DEADLINE_PASSED'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.companyName.toLowerCase().includes(q) ||
        d.jobRole.toLowerCase().includes(q) ||
        d.location.toLowerCase().includes(q)
      );
    });
  }, [drives, driveSearch, driveFilter]);

  const driveById = useMemo(() => {
    const map = new Map<string, DriveItem>();
    for (const d of drives) {
      map.set(d.driveId, d);
    }
    return map;
  }, [drives]);

  const interviewsByAppId = useMemo(() => {
    const map = new Map<string, InterviewItem[]>();
    for (const item of interviews) {
      const list = map.get(item.applicationId) ?? [];
      list.push(item);
      map.set(item.applicationId, list);
    }
    return map;
  }, [interviews]);

  const interviewScheduledApps = useMemo(
    () =>
      applications.filter(
        (a) =>
          a.status === 'INTERVIEW_SCHEDULED' ||
          (interviewsByAppId.get(a.applicationId)?.length ?? 0) > 0,
      ),
    [applications, interviewsByAppId],
  );

  const filteredApplications = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return applications.filter((a) => {
      if (appStatusFilter !== 'ALL' && a.status !== appStatusFilter) {
        return false;
      }
      if (!q) return true;
      const role = driveById.get(a.driveId)?.jobRole ?? '';
      return (
        a.companyName.toLowerCase().includes(q) ||
        a.driveTitle.toLowerCase().includes(q) ||
        role.toLowerCase().includes(q)
      );
    });
  }, [applications, appSearch, appStatusFilter, driveById]);

  async function handleApply(driveId: string) {
    const target = drives.find((d) => d.driveId === driveId);
    if (target) {
      const badge = getDriveEligibilityBadge(target);
      if (badge.kind !== 'ELIGIBLE') return;
    }

    setBusyId(driveId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await applyToDrive(driveId);
      setApplications((prev) => [res.application, ...prev]);
      setDrives((prev) =>
        prev.map((d) =>
          d.driveId === driveId
            ? {
                ...d,
                hasApplied: true,
                eligibility: {
                  eligible: false,
                  reasons: ['Already applied to this drive'],
                },
              }
            : d,
        ),
      );
      setStatusMsg(
        `Application submitted for ${res.application.driveTitle} (${res.application.companyName}).`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Application failed.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function confirmWithdraw() {
    if (!pendingWithdraw) return;
    const target = pendingWithdraw;
    setBusyId(target.applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await withdrawApplication(target.applicationId);
      if (res.application) {
        setApplications((prev) =>
          prev.map((a) =>
            a.applicationId === target.applicationId ? res.application : a,
          ),
        );
      }
      setPendingWithdraw(null);
      setStatusMsg(
        `Withdrew application for ${target.driveTitle} (${target.companyName}).`,
      );
    } catch (err) {
      setPendingWithdraw(null);
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Withdrawal failed.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleOfferRespond(
    applicationId: string,
    status: 'ACCEPTED' | 'DECLINED',
  ) {
    setBusyId(applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await respondToOffer(applicationId, status);
      setOffers((prev) =>
        prev.map((o) => (o.applicationId === applicationId ? res.offer : o)),
      );
      setStatusMsg(
        `Offer ${status === 'ACCEPTED' ? 'accepted' : 'declined'} successfully.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Offer response failed.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleLogout() {
    await logoutSession();
    router.push('/login');
  }

  const tabs: Array<{ id: StudentTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'drives', label: 'Placement Drives', count: drives.length },
    {
      id: 'applications',
      label: 'My Applications',
      count: applications.length,
    },
    { id: 'resumes', label: 'Resumes' },
    { id: 'profile', label: 'Profile' },
  ];

  const batchSummary = [
    user.branch?.trim() || 'Branch not set',
    typeof user.cgpa === 'number' ? `CGPA ${user.cgpa}` : 'CGPA not set',
    typeof user.graduationYear === 'number'
      ? `Batch ${user.graduationYear}`
      : 'Batch not set',
  ].join(' · ');

  return (
    <div className="space-y-6">
      {/* A. Dashboard Header */}
      <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                Student Workspace
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                {batchSummary}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Welcome back, {user.fullName}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Track your academic eligibility, apply to open placement drives,
              manage resumes, and follow application outcomes.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <div className="flex items-center justify-center sm:block">
              <NotificationBell />
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadWorkspaceData(true)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:w-auto"
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-50 sm:w-auto"
            >
              Profile
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-100 sm:w-auto"
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* Section Navigation */}
        <nav
          aria-label="Student sections"
          className="mt-5 flex scroll-smooth gap-1.5 overflow-x-auto border-t border-slate-100 pt-3 pb-1"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Global workspace feedback */}
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {errorMsg}
        </div>
      ) : null}
      {statusMsg ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {statusMsg}
        </div>
      ) : null}

      {/* B. Overview Tab */}
      {activeTab === 'overview' ? (
        <div className="space-y-6">
          <section aria-label="Student overview metrics">
            {loading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Profile Completion
                  </p>
                  <p
                    className={`mt-1 text-2xl font-semibold tabular-nums ${
                      profileCompletion.isComplete
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {profileCompletion.completed}/{profileCompletion.total}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {profileCompletion.isComplete
                      ? 'Academic profile complete →'
                      : `Missing: ${profileCompletion.missing.join(', ')} →`}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDriveFilter('ELIGIBLE');
                    setActiveTab('drives');
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Eligible Drives
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700">
                    {eligibleDrivesCount}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Ready to apply now →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('applications')}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    My Applications
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-indigo-700">
                    {applications.length}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Track application status →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('applications')}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Offers Received
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                    {offers.length}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    View offer responses →
                  </p>
                </button>
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Open Placement Drives Snapshot
                  </h2>
                  <p className="text-xs text-slate-500">
                    Real-time eligibility based on your saved academic profile.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDriveFilter('ALL');
                    setActiveTab('drives');
                  }}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  All drives
                </button>
              </div>

              {loading ? (
                <div className="space-y-2.5">
                  {Array.from({ length: 2 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-20 animate-pulse rounded-lg border border-slate-100 bg-slate-50"
                    />
                  ))}
                </div>
              ) : drives.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No open placement drives available right now.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {drives.slice(0, 4).map((d) => {
                    const badge = getDriveEligibilityBadge(d);
                    return (
                      <div
                        key={d.driveId}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-3.5 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {d.title}
                            </p>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {d.companyName} · {d.jobRole} · {d.packageLpa} LPA ·
                            Min CGPA {d.minCgpa}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectedDrive(d)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Details
                          </button>
                          {badge.kind === 'ELIGIBLE' ? (
                            <button
                              type="button"
                              disabled={busyId === d.driveId}
                              onClick={() => void handleApply(d.driveId)}
                              className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {busyId === d.driveId
                                ? 'Applying...'
                                : 'Apply Now'}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <RecruiterNotificationsPanel />
          </div>

          {interviewScheduledApps.length > 0 ? (
            <section
              aria-label="Upcoming interviews"
              className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/40 p-5 shadow-sm"
            >
              <div className="flex items-center justify-between border-b border-sky-100 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Upcoming Interviews
                  </h2>
                  <p className="text-xs text-slate-600">
                    Schedule details, meeting links, and instructions for your
                    active interview rounds.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('applications')}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {interviewScheduledApps.map((app) => {
                  const appInterviews =
                    interviewsByAppId.get(app.applicationId) ?? [];
                  const latest = appInterviews[appInterviews.length - 1];
                  const roleTitle =
                    latest?.jobRole ??
                    driveById.get(app.driveId)?.jobRole ??
                    app.driveTitle;
                  const countdown = latest
                    ? getCountdownLabel(latest.scheduledAt, latest.outcome)
                    : null;

                  return (
                    <div
                      key={app.applicationId}
                      className="rounded-lg border border-sky-200 bg-white p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {app.companyName} — {roleTitle}
                          </p>
                          <p className="text-xs text-slate-500">
                            {app.driveTitle}
                          </p>
                        </div>
                        {countdown ? (
                          <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                            {countdown}
                          </span>
                        ) : null}
                      </div>

                      {latest ? (
                        <div className="mt-2.5 space-y-1.5 text-xs text-slate-600">
                          <p>
                            <span className="font-medium text-slate-800">
                              Round {latest.roundNumber}: {latest.roundName}
                            </span>
                            {latest.roundType ? ` (${latest.roundType})` : ''} ·{' '}
                            {latest.mode === 'ONLINE'
                              ? 'Online'
                              : 'Offline (In Person)'}
                          </p>
                          <p>{formatInterviewSchedule(latest)}</p>
                          {latest.mode === 'ONLINE' &&
                          (latest.meetingUrl || latest.locationOrLink) ? (
                            <a
                              href={latest.meetingUrl ?? latest.locationOrLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Join Interview
                            </a>
                          ) : (
                            <p className="text-slate-700">
                              Venue: {latest.venue ?? latest.locationOrLink}
                              {latest.address ? ` · ${latest.address}` : ''}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-slate-600">
                          Your interview has been scheduled. Interview details
                          will be shared by the recruiter.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* C. Open Placement Drives Tab */}
      {activeTab === 'drives' ? (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Open Placement Drives
              </h2>
              <p className="text-xs text-slate-500">
                Review eligibility criteria, deadlines, and submit applications
                for eligible drives.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Search placement drives"
                placeholder="Search company, role, location..."
                value={driveSearch}
                onChange={(e) => setDriveSearch(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
              />
              <select
                aria-label="Filter drives by eligibility"
                value={driveFilter}
                onChange={(e) => setDriveFilter(e.target.value as DriveFilter)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                <option value="ALL">All drives</option>
                <option value="ELIGIBLE">Eligible only</option>
                <option value="APPLIED">Applied</option>
                <option value="NOT_ELIGIBLE">Not eligible</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 2 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-48 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : filteredDrives.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                {drives.length === 0
                  ? 'No open drives available'
                  : 'No drives match your filters'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {drives.length === 0
                  ? 'Open placement drives published by your TPO will appear here.'
                  : 'Try clearing your search or eligibility filter.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredDrives.map((d) => {
                const badge = getDriveEligibilityBadge(d);
                const canApply = badge.kind === 'ELIGIBLE';
                const showReasons =
                  !d.hasApplied &&
                  d.eligibility &&
                  !d.eligibility.eligible &&
                  d.eligibility.reasons.length > 0;

                return (
                  <article
                    key={d.driveId}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <div
                            aria-hidden="true"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-700"
                          >
                            {getCompanyInitials(d.companyName)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-slate-900">
                              {d.title}
                            </h3>
                            <p className="truncate text-xs text-slate-500">
                              {d.companyName} · {d.jobRole} · {d.location}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.badgeClass}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-[11px] text-slate-600">
                        <div>
                          <span className="text-slate-400">Package:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {d.packageLpa} LPA
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Min CGPA:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {d.minCgpa}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Branches:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {d.allowedBranches.length > 0
                              ? d.allowedBranches.join(', ')
                              : 'All'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Batch:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {d.graduationYears.length > 0
                              ? d.graduationYears.join(', ')
                              : 'All'}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-400">Deadline:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {d.applicationDeadline
                              ? formatShortDate(d.applicationDeadline)
                              : 'Not set'}
                          </span>
                        </div>
                      </div>

                      {showReasons && d.eligibility ? (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
                          <p className="text-[11px] font-semibold text-amber-900">
                            Missing requirements:
                          </p>
                          <ul
                            aria-label="Eligibility requirements"
                            className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-800"
                          >
                            {d.eligibility.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => setInspectedDrive(d)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        View Details
                      </button>

                      <button
                        type="button"
                        disabled={busyId === d.driveId || !canApply}
                        onClick={() => void handleApply(d.driveId)}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                          canApply
                            ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                            : 'bg-slate-200 text-slate-500'
                        } disabled:cursor-not-allowed`}
                      >
                        {busyId === d.driveId
                          ? 'Applying...'
                          : badge.kind === 'APPLIED'
                            ? 'Applied'
                            : badge.kind === 'DEADLINE_PASSED'
                              ? 'Deadline Passed'
                              : 'Apply Now'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* D. My Applications & Offers Tab */}
      {activeTab === 'applications' ? (
        <div className="space-y-6">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  My Applications
                </h2>
                <p className="text-xs text-slate-500">
                  Track status updates or withdraw active applications before
                  final selection.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  aria-label="Search my applications"
                  placeholder="Search company or drive..."
                  value={appSearch}
                  onChange={(e) => setAppSearch(e.target.value)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                />
                <select
                  aria-label="Filter applications by status"
                  value={appStatusFilter}
                  onChange={(e) =>
                    setAppStatusFilter(
                      e.target.value as 'ALL' | ApplicationStatus,
                    )
                  }
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
                >
                  <option value="ALL">All statuses</option>
                  <option value="APPLIED">Applied</option>
                  <option value="SHORTLISTED">Shortlisted</option>
                  <option value="INTERVIEW_SCHEDULED">
                    Interview Scheduled
                  </option>
                  <option value="SELECTED">Selected</option>
                  <option value="OFFER_ISSUED">Offer Issued</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="WITHDRAWN">Withdrawn</option>
                </select>
              </div>
            </div>

            {filteredApplications.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center">
                <p className="text-sm font-medium text-slate-700">
                  {applications.length === 0
                    ? 'No applications submitted yet'
                    : 'No applications match your filters'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {applications.length === 0
                    ? 'Browse Open Placement Drives to submit your first application.'
                    : 'Try adjusting your search or status filter.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-4">Company & Drive</th>
                      <th className="py-2.5 pr-4">Role</th>
                      <th className="py-2.5 pr-4">Applied On</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredApplications.map((a) => {
                      const statusMeta = getAppStatusMeta(a.status);
                      const roleTitle =
                        driveById.get(a.driveId)?.jobRole ?? 'Placement Role';
                      const canWithdraw = WITHDRAWABLE_STATUSES.has(a.status);

                      return (
                        <tr key={a.applicationId}>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-slate-900">
                              {a.companyName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {a.driveTitle}
                            </p>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">
                            {roleTitle}
                          </td>
                          <td className="py-3 pr-4 text-slate-600">
                            {formatShortDate(a.createdAt)}
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            {canWithdraw ? (
                              <button
                                type="button"
                                disabled={busyId === a.applicationId}
                                onClick={() => setPendingWithdraw(a)}
                                className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                              >
                                Withdraw
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                —
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {interviewScheduledApps.length > 0 ? (
            <section
              aria-label="Interview Details"
              className="space-y-4 rounded-xl border border-sky-200 bg-sky-50/30 p-5 shadow-sm sm:p-6"
            >
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Interview Details
                </h2>
                <p className="text-xs text-slate-600">
                  Review scheduled interview rounds, join links, venues, and
                  instructions.
                </p>
              </div>
              <div className="space-y-3">
                {interviewScheduledApps.map((app) => {
                  const appInterviews =
                    interviewsByAppId.get(app.applicationId) ?? [];
                  const driveRole =
                    driveById.get(app.driveId)?.jobRole ?? app.driveTitle;

                  if (appInterviews.length === 0) {
                    return (
                      <article
                        key={app.applicationId}
                        className="rounded-xl border border-sky-200 bg-white p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900">
                              {app.companyName} — {driveRole}
                            </h3>
                            <p className="text-xs text-slate-500">
                              {app.driveTitle}
                            </p>
                          </div>
                          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-700">
                            Interview Scheduled
                          </span>
                        </div>
                        <p className="mt-3 text-xs text-slate-600">
                          Your interview has been scheduled. Interview details
                          will be shared by the recruiter.
                        </p>
                      </article>
                    );
                  }

                  return appInterviews.map((item) => {
                    const countdown = getCountdownLabel(
                      item.scheduledAt,
                      item.outcome,
                    );
                    const joinUrl = item.meetingUrl ?? item.locationOrLink;
                    const venueText = item.venue ?? item.locationOrLink;

                    return (
                      <article
                        key={item.interviewId}
                        className="space-y-3 rounded-xl border border-sky-200 bg-white p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900">
                              {item.companyName ?? app.companyName} —{' '}
                              {item.jobRole ?? driveRole}
                            </h3>
                            <p className="text-xs text-slate-500">
                              Round {item.roundNumber}: {item.roundName}
                              {item.roundType ? ` (${item.roundType})` : ''}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {countdown ? (
                              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                                {countdown}
                              </span>
                            ) : null}
                            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-700">
                              {item.outcome}
                            </span>
                          </div>
                        </div>

                        <div className="grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
                          <div>
                            <span className="text-slate-400">Date & Time:</span>{' '}
                            <span className="font-medium text-slate-900">
                              {formatInterviewSchedule(item)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Mode:</span>{' '}
                            <span className="font-medium text-slate-900">
                              {item.mode === 'ONLINE'
                                ? 'Online'
                                : 'Offline (In Person)'}
                            </span>
                          </div>
                          {item.mode === 'IN_PERSON' ? (
                            <div className="sm:col-span-2">
                              <span className="text-slate-400">Venue:</span>{' '}
                              <span className="font-medium text-slate-900">
                                {venueText}
                                {item.address ? ` — ${item.address}` : ''}
                              </span>
                            </div>
                          ) : null}
                          {item.contactPerson || item.contactEmail ? (
                            <div className="sm:col-span-2">
                              <span className="text-slate-400">Contact:</span>{' '}
                              <span className="font-medium text-slate-900">
                                {[item.contactPerson, item.contactEmail]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {item.instructions ? (
                          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                            <span className="font-semibold text-slate-900">
                              Instructions:{' '}
                            </span>
                            {item.instructions}
                          </div>
                        ) : null}

                        {item.mode === 'ONLINE' && joinUrl ? (
                          <div>
                            <a
                              href={joinUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Join Interview
                            </a>
                          </div>
                        ) : null}
                      </article>
                    );
                  });
                })}
              </div>
            </section>
          ) : null}

          {offers.length > 0 ? (
            <section className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm sm:p-6">
              <h2 className="text-base font-semibold text-slate-900">
                My Offers
              </h2>
              <div className="space-y-2.5">
                {offers.map((o) => (
                  <div
                    key={o.offerId}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-emerald-200 bg-white p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {o.companyName} — {o.roleTitle} ({o.ctcLpa} LPA)
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Joining: {o.joiningDate} · Status: {o.status}
                      </p>
                    </div>
                    {o.status === 'ISSUED' ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === o.applicationId}
                          onClick={() =>
                            void handleOfferRespond(o.applicationId, 'ACCEPTED')
                          }
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Accept Offer
                        </button>
                        <button
                          type="button"
                          disabled={busyId === o.applicationId}
                          onClick={() =>
                            void handleOfferRespond(o.applicationId, 'DECLINED')
                          }
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* E. Resumes Tab */}
      {activeTab === 'resumes' ? (
        <FileUploadPanel
          category="resumes"
          title="Resume Management (PDF / JPG / PNG <= 5 MB)"
        />
      ) : null}

      {/* F. Profile Tab */}
      {activeTab === 'profile' ? (
        <ProfileCard
          initialUser={user}
          onProfileUpdated={(updated) => {
            setUser(updated);
            void loadWorkspaceData(true);
          }}
        />
      ) : null}

      {/* Drive Details Modal */}
      {inspectedDrive ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Drive details for ${inspectedDrive.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {inspectedDrive.title}
                </h3>
                <p className="text-xs text-slate-500">
                  {inspectedDrive.companyName} · {inspectedDrive.jobRole} ·{' '}
                  {inspectedDrive.location}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedDrive(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs text-slate-700">
              {inspectedDrive.description ? (
                <p className="leading-relaxed text-slate-600">
                  {inspectedDrive.description}
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3">
                <div>
                  <span className="text-slate-400">Package:</span>{' '}
                  <span className="font-semibold">
                    {inspectedDrive.packageLpa} LPA
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Min CGPA:</span>{' '}
                  <span className="font-semibold">
                    {inspectedDrive.minCgpa}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Branches:</span>{' '}
                  <span className="font-semibold">
                    {inspectedDrive.allowedBranches.join(', ') || 'All'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Batch:</span>{' '}
                  <span className="font-semibold">
                    {inspectedDrive.graduationYears.join(', ') || 'All'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Drive Date:</span>{' '}
                  <span className="font-semibold">
                    {formatShortDate(inspectedDrive.driveDate)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Deadline:</span>{' '}
                  <span className="font-semibold">
                    {formatShortDate(inspectedDrive.applicationDeadline)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Withdraw Confirmation Dialog */}
      {pendingWithdraw ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Withdraw application for ${pendingWithdraw.driveTitle}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              Withdraw Application
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Are you sure you want to withdraw your application for{' '}
              <span className="font-semibold text-slate-900">
                {pendingWithdraw.driveTitle}
              </span>{' '}
              at{' '}
              <span className="font-semibold text-slate-900">
                {pendingWithdraw.companyName}
              </span>
              ? This action cannot be undone.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingWithdraw(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === pendingWithdraw.applicationId}
                onClick={() => void confirmWithdraw()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId === pendingWithdraw.applicationId
                  ? 'Withdrawing...'
                  : 'Confirm Withdraw'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
