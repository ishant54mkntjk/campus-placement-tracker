'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError, logoutSession } from '@/features/auth/api';
import {
  fetchDriveApplications,
  fetchDrives,
  fetchInterviews,
  issueOffer,
  rescheduleInterview,
  scheduleInterview,
  updateApplicationStatus,
  type ApplicationItem,
  type ApplicationStatus,
  type DriveItem,
  type DriveStatus,
  type InterviewItem,
} from '@/features/drives/api';
import {
  InterviewScheduleModal,
  type InterviewFormSubmitPayload,
} from '@/features/interviews/components/InterviewScheduleModal';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { RecruiterNotificationsPanel } from '@/features/notifications/components/RecruiterNotificationsPanel';
import { fetchPayments, type PaymentItem } from '@/features/payments/api';
import { RecruiterPaymentsDashboard } from '@/features/payments/components/RecruiterPaymentsDashboard';
import {
  computePaymentSummary,
  formatDateTime,
  formatInr,
  formatShortDate,
  getCompanyInitials,
  getStatusBadgeMeta,
  isSucceededStatus,
} from '@/features/payments/utils';
import { FileUploadPanel } from '@/features/uploads/components/FileUploadPanel';
import { type ManagedUser } from '@/features/users/api';
import { ProfileCard } from '@/features/users/components/ProfileCard';

export type RecruiterTab =
  'overview' | 'drives' | 'applicants' | 'payments' | 'documents' | 'profile';

const DEFAULT_PARTICIPATION_FEE_INR = 5000;
const REVIEWABLE_APP_STATUSES = new Set<ApplicationStatus>([
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
]);

function getDriveStatusMeta(status: DriveStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'OPEN':
      return {
        label: 'Active',
        badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      };
    case 'COMPLETED':
      return {
        label: 'Completed',
        badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
      };
    case 'CLOSED':
    case 'CANCELLED':
      return {
        label: status === 'CLOSED' ? 'Closed' : 'Cancelled',
        badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
      };
    case 'DRAFT':
    default:
      return {
        label: 'Draft',
        badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
      };
  }
}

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

function getLatestDrivePayment(
  driveId: string,
  payments: PaymentItem[],
): PaymentItem | undefined {
  const list = payments
    .filter((p) => p.driveId === driveId)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  return list.find((p) => isSucceededStatus(p.status)) ?? list[0];
}

export function RecruiterWorkspace({
  initialUser,
}: {
  initialUser: ManagedUser;
}) {
  const router = useRouter();
  const [user, setUser] = useState<ManagedUser>(initialUser);
  const [activeTab, setActiveTab] = useState<RecruiterTab>('overview');

  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [interviews, setInterviews] = useState<InterviewItem[]>([]);
  const [applicationsByDrive, setApplicationsByDrive] = useState<
    Record<string, ApplicationItem[]>
  >({});

  const [schedulingApp, setSchedulingApp] = useState<ApplicationItem | null>(
    null,
  );
  const [editingInterview, setEditingInterview] =
    useState<InterviewItem | null>(null);

  const [selectedDriveId, setSelectedDriveId] = useState('');
  const [driveSearch, setDriveSearch] = useState('');
  const [driveStatusFilter, setDriveStatusFilter] = useState<
    'ALL' | DriveStatus
  >('ALL');

  const [applicantSearch, setApplicantSearch] = useState('');
  const [applicantStatusFilter, setApplicantStatusFilter] = useState<
    'ALL' | ApplicationStatus
  >('ALL');

  const [inspectedDrive, setInspectedDrive] = useState<DriveItem | null>(null);
  const [inspectedApplicant, setInspectedApplicant] =
    useState<ApplicationItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const fetchWorkspaceSnapshot = useCallback(async () => {
    const [drivesRes, paymentsRes, interviewsRes] = await Promise.all([
      fetchDrives(),
      fetchPayments().catch(() => ({ items: [] as PaymentItem[] })),
      fetchInterviews().catch(() => ({ items: [] as InterviewItem[] })),
    ]);

    const nextMap: Record<string, ApplicationItem[]> = {};
    if (drivesRes.items.length > 0) {
      const appResults = await Promise.allSettled(
        drivesRes.items.map(async (d) => {
          const res = await fetchDriveApplications(d.driveId);
          return [d.driveId, res.items] as const;
        }),
      );
      for (const result of appResults) {
        if (result.status === 'fulfilled') {
          const [driveId, items] = result.value;
          nextMap[driveId] = items;
        }
      }
    }

    return {
      drives: drivesRes.items,
      payments: paymentsRes.items,
      interviews: interviewsRes.items,
      applicationsByDrive: nextMap,
    };
  }, []);

  const applyWorkspaceSnapshot = useCallback(
    (snapshot: {
      drives: DriveItem[];
      payments: PaymentItem[];
      interviews: InterviewItem[];
      applicationsByDrive: Record<string, ApplicationItem[]>;
    }) => {
      setDrives(snapshot.drives);
      setPayments(snapshot.payments);
      setInterviews(snapshot.interviews);
      setApplicationsByDrive(snapshot.applicationsByDrive);
      setErrorMsg(null);
      setSelectedDriveId((prev) => {
        if (prev && snapshot.drives.some((d) => d.driveId === prev)) {
          return prev;
        }
        return snapshot.drives[0]?.driveId ?? '';
      });
    },
    [],
  );

  const loadWorkspaceData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      }
      setErrorMsg(null);
      try {
        const snapshot = await fetchWorkspaceSnapshot();
        applyWorkspaceSnapshot(snapshot);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load recruiter workspace.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchWorkspaceSnapshot, applyWorkspaceSnapshot],
  );

  useEffect(() => {
    let cancelled = false;
    fetchWorkspaceSnapshot()
      .then((snapshot) => {
        if (cancelled) return;
        applyWorkspaceSnapshot(snapshot);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load recruiter workspace.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchWorkspaceSnapshot, applyWorkspaceSnapshot]);

  useEffect(() => {
    if (!inspectedDrive && !inspectedApplicant) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectedDrive(null);
        setInspectedApplicant(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedDrive, inspectedApplicant]);

  const paymentSummary = useMemo(
    () => computePaymentSummary(payments),
    [payments],
  );

  const activeDrivesCount = useMemo(
    () => drives.filter((d) => d.status === 'OPEN').length,
    [drives],
  );

  const applicantsToReviewCount = useMemo(() => {
    let count = 0;
    for (const list of Object.values(applicationsByDrive)) {
      for (const app of list) {
        if (REVIEWABLE_APP_STATUSES.has(app.status)) {
          count += 1;
        }
      }
    }
    return count;
  }, [applicationsByDrive]);

  const filteredDrives = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    return drives.filter((d) => {
      if (driveStatusFilter !== 'ALL' && d.status !== driveStatusFilter) {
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
  }, [drives, driveSearch, driveStatusFilter]);

  const selectedDrive = useMemo(
    () =>
      drives.find((d) => d.driveId === selectedDriveId) ?? drives[0] ?? null,
    [drives, selectedDriveId],
  );

  const selectedDriveApplicants = useMemo(
    () =>
      selectedDrive ? (applicationsByDrive[selectedDrive.driveId] ?? []) : [],
    [selectedDrive, applicationsByDrive],
  );

  const filteredApplicants = useMemo(() => {
    const q = applicantSearch.trim().toLowerCase();
    return selectedDriveApplicants.filter((a) => {
      if (
        applicantStatusFilter !== 'ALL' &&
        a.status !== applicantStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        a.studentName.toLowerCase().includes(q) ||
        a.studentEmail.toLowerCase().includes(q) ||
        (a.studentBranch ?? '').toLowerCase().includes(q)
      );
    });
  }, [selectedDriveApplicants, applicantSearch, applicantStatusFilter]);

  const applicantProgress = useMemo(() => {
    const counts = {
      total: selectedDriveApplicants.length,
      applied: 0,
      shortlisted: 0,
      interview: 0,
      selected: 0,
      offerIssued: 0,
      rejected: 0,
    };
    for (const a of selectedDriveApplicants) {
      if (a.status === 'APPLIED') counts.applied += 1;
      else if (a.status === 'SHORTLISTED') counts.shortlisted += 1;
      else if (a.status === 'INTERVIEW_SCHEDULED') counts.interview += 1;
      else if (a.status === 'SELECTED') counts.selected += 1;
      else if (a.status === 'OFFER_ISSUED') counts.offerIssued += 1;
      else if (a.status === 'REJECTED') counts.rejected += 1;
    }
    return counts;
  }, [selectedDriveApplicants]);

  function replaceUpdatedApplication(updated: ApplicationItem) {
    setApplicationsByDrive((prev) => ({
      ...prev,
      [updated.driveId]: (prev[updated.driveId] ?? []).map((a) =>
        a.applicationId === updated.applicationId ? updated : a,
      ),
    }));
    setInspectedApplicant((prev) =>
      prev?.applicationId === updated.applicationId ? updated : prev,
    );
  }

  async function handleStatusUpdate(
    applicationId: string,
    status: 'SHORTLISTED' | 'SELECTED' | 'REJECTED',
  ) {
    setBusyAppId(applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await updateApplicationStatus(applicationId, status);
      replaceUpdatedApplication(res.application);
      setStatusMsg(
        `Updated ${res.application.studentName} to ${res.application.status}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Status update failed.',
      );
    } finally {
      setBusyAppId(null);
    }
  }

  async function handleInterviewSubmit(payload: InterviewFormSubmitPayload) {
    if (editingInterview) {
      setBusyAppId(editingInterview.applicationId);
      setErrorMsg(null);
      setStatusMsg(null);
      try {
        const res = await rescheduleInterview(
          editingInterview.applicationId,
          editingInterview.roundNumber,
          editingInterview.interviewId,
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
        setInterviews((prev) =>
          prev.map((i) =>
            i.interviewId === editingInterview.interviewId ? res.interview : i,
          ),
        );
        setStatusMsg(
          `Updated interview for ${editingInterview.studentName ?? editingInterview.applicationId}.`,
        );
        setEditingInterview(null);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Failed to update interview.',
        );
      } finally {
        setBusyAppId(null);
      }
      return;
    }

    if (!schedulingApp) return;
    setBusyAppId(schedulingApp.applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await scheduleInterview(schedulingApp.applicationId, {
        roundNumber: payload.roundNumber,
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
      });
      replaceUpdatedApplication(res.application);
      setInterviews((prev) => [...prev, res.interview]);
      setStatusMsg(`Scheduled interview for ${schedulingApp.studentName}.`);
      setSchedulingApp(null);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to schedule interview.',
      );
    } finally {
      setBusyAppId(null);
    }
  }

  async function handleQuickOffer(app: ApplicationItem) {
    const drive = drives.find((d) => d.driveId === app.driveId);
    setBusyAppId(app.applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const joiningDate = new Date(Date.now() + 90 * 86400 * 1000)
        .toISOString()
        .slice(0, 10);
      const res = await issueOffer(app.applicationId, {
        roleTitle: drive?.jobRole ?? 'Software Engineer',
        ctcLpa: drive?.packageLpa ?? 12,
        joiningDate,
      });
      replaceUpdatedApplication(res.application);
      setStatusMsg(`Issued offer to ${app.studentName}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Failed to issue offer.',
      );
    } finally {
      setBusyAppId(null);
    }
  }

  async function handleLogout() {
    await logoutSession();
    router.push('/login');
  }

  const tabs: Array<{ id: RecruiterTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'drives', label: 'Assigned Drives', count: drives.length },
    { id: 'applicants', label: 'Applicants', count: applicantsToReviewCount },
    { id: 'payments', label: 'Payments' },
    { id: 'documents', label: 'Documents' },
    { id: 'profile', label: 'Profile' },
  ];

  return (
    <div className="space-y-6">
      {/* A. Dashboard Header */}
      <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                Recruiter Workspace
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                {user.companyName?.trim() || 'Company not set'}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Welcome back, {user.fullName}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Manage assigned placement drives, applicant reviews, participation
              payments, and offer letters.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <NotificationBell />
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadWorkspaceData(true)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Profile
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* Section Navigation */}
        <nav
          aria-label="Recruiter sections"
          className="mt-5 flex gap-1.5 overflow-x-auto border-t border-slate-100 pt-3"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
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
          <section aria-label="Recruiter overview metrics">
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
                  onClick={() => {
                    setDriveStatusFilter('ALL');
                    setActiveTab('drives');
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Assigned Drives
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                    {drives.length}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    View all assigned drives →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDriveStatusFilter('OPEN');
                    setActiveTab('drives');
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Active Drives
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700">
                    {activeDrivesCount}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Currently accepting applicants →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('applicants')}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Applicants to Review
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-indigo-700">
                    {applicantsToReviewCount}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Open applicant pipeline →
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('payments')}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-300"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Successful Payments
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                    {paymentSummary.succeededCount}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {formatInr(paymentSummary.totalPaidInr)} verified · View
                    payments →
                  </p>
                </button>
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Assigned Drives Snapshot
                  </h2>
                  <p className="text-xs text-slate-500">
                    Quick access to applicant review and fee status.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('drives')}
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
                  No placement drives assigned to your account yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {drives.slice(0, 4).map((d) => {
                    const driveStatus = getDriveStatusMeta(d.status);
                    const latestPay = getLatestDrivePayment(
                      d.driveId,
                      payments,
                    );
                    const payBadge = getStatusBadgeMeta(
                      latestPay?.status ?? 'UNPAID',
                    );
                    const appCount = (applicationsByDrive[d.driveId] ?? [])
                      .length;
                    const feeInr =
                      d.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
                    const needsPayment =
                      !latestPay || latestPay.status === 'FAILED';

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
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${driveStatus.badgeClass}`}
                            >
                              {driveStatus.label}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${payBadge.badgeClass}`}
                            >
                              Fee: {payBadge.label}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {d.companyName} · {formatInr(feeInr)} · {appCount}{' '}
                            applicant{appCount === 1 ? '' : 's'}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDriveId(d.driveId);
                              setActiveTab('applicants');
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Review Applicants
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('payments')}
                            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                              needsPayment
                                ? 'bg-slate-900 text-white hover:bg-slate-800'
                                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {needsPayment ? 'Pay Fee' : 'View Payment'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <RecruiterNotificationsPanel />
          </div>
        </div>
      ) : null}

      {/* C. Assigned Drives Tab */}
      {activeTab === 'drives' ? (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Assigned Drives
              </h2>
              <p className="text-xs text-slate-500">
                Inspect drive eligibility, dates, applicant counts, and
                participation fee status.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Search assigned drives"
                placeholder="Search title, company, role..."
                value={driveSearch}
                onChange={(e) => setDriveSearch(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
              />
              <select
                aria-label="Filter assigned drives by status"
                value={driveStatusFilter}
                onChange={(e) =>
                  setDriveStatusFilter(e.target.value as 'ALL' | DriveStatus)
                }
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                <option value="ALL">All statuses</option>
                <option value="OPEN">Active (OPEN)</option>
                <option value="DRAFT">Draft</option>
                <option value="CLOSED">Closed</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 2 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : filteredDrives.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                {drives.length === 0
                  ? 'No drives are currently assigned to you'
                  : 'No drives match your filters'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {drives.length === 0
                  ? 'Assigned placement drives from your TPO will appear here.'
                  : 'Try clearing your drive search or status filter.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredDrives.map((d) => {
                const driveStatus = getDriveStatusMeta(d.status);
                const latestPay = getLatestDrivePayment(d.driveId, payments);
                const payBadge = getStatusBadgeMeta(
                  latestPay?.status ?? 'UNPAID',
                );
                const feeInr =
                  d.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
                const appCount = (applicationsByDrive[d.driveId] ?? []).length;
                const needsPayment =
                  !latestPay || latestPay.status === 'FAILED';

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
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${driveStatus.badgeClass}`}
                        >
                          {driveStatus.label}
                        </span>
                      </div>

                      {d.description ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-slate-600">
                          {d.description}
                        </p>
                      ) : null}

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
                          <span className="text-slate-400">Deadline:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {d.applicationDeadline
                              ? formatShortDate(d.applicationDeadline)
                              : 'Not set'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Applicants:</span>{' '}
                          <span className="font-medium text-slate-800">
                            {appCount}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          {formatInr(feeInr)}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${payBadge.badgeClass}`}
                        >
                          {payBadge.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectedDrive(d)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          View Drive
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDriveId(d.driveId);
                            setActiveTab('applicants');
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Review Applicants
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('payments')}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                            needsPayment
                              ? 'bg-slate-900 text-white hover:bg-slate-800'
                              : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {needsPayment
                            ? 'Pay Participation Fee'
                            : 'View Payment'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* D. Applicant Review Tab */}
      {activeTab === 'applicants' ? (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Applicant Review
              </h2>
              <p className="text-xs text-slate-500">
                {selectedDrive
                  ? `${selectedDrive.title} · ${selectedDrive.companyName}`
                  : 'Select an assigned drive to evaluate applicants.'}
              </p>
            </div>
            {drives.length > 0 ? (
              <select
                aria-label="Select drive for applicant review"
                value={selectedDrive?.driveId ?? ''}
                onChange={(e) => setSelectedDriveId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-400 focus:outline-none"
              >
                {drives.map((d) => (
                  <option key={d.driveId} value={d.driveId}>
                    {d.title} ({d.companyName})
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {selectedDrive ? (
            <div className="flex flex-wrap gap-2 text-[11px]">
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700">
                Total: {applicantProgress.total}
              </span>
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-600">
                Applied: {applicantProgress.applied}
              </span>
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-indigo-700">
                Shortlisted: {applicantProgress.shortlisted}
              </span>
              <span className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-sky-700">
                Interview: {applicantProgress.interview}
              </span>
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700">
                Selected / Offer:{' '}
                {applicantProgress.selected + applicantProgress.offerIssued}
              </span>
              <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-rose-700">
                Rejected: {applicantProgress.rejected}
              </span>
            </div>
          ) : null}

          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              aria-label="Search applicants"
              placeholder="Search student name, email, branch..."
              value={applicantSearch}
              onChange={(e) => setApplicantSearch(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none sm:col-span-2"
            />
            <select
              aria-label="Filter applicants by status"
              value={applicantStatusFilter}
              onChange={(e) =>
                setApplicantStatusFilter(
                  e.target.value as 'ALL' | ApplicationStatus,
                )
              }
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
            >
              <option value="ALL">All statuses</option>
              <option value="APPLIED">Applied</option>
              <option value="SHORTLISTED">Shortlisted</option>
              <option value="INTERVIEW_SCHEDULED">Interview Scheduled</option>
              <option value="SELECTED">Selected</option>
              <option value="OFFER_ISSUED">Offer Issued</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </div>

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-14 animate-pulse rounded-lg border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : drives.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No drives are currently assigned to you.
            </p>
          ) : filteredApplicants.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                {selectedDriveApplicants.length === 0
                  ? 'No applicants yet'
                  : 'No applicants match your filters'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {selectedDriveApplicants.length === 0
                  ? 'Applicants will appear here after eligible students apply to this drive.'
                  : 'Try clearing your search or status filter.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {filteredApplicants.map((a) => {
                const badge = getAppStatusMeta(a.status);
                const busy = busyAppId === a.applicationId;
                return (
                  <div
                    key={a.applicationId}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {a.studentName}
                        </p>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.badgeClass}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {a.studentEmail} · {a.studentBranch ?? 'Branch N/A'} ·
                        CGPA {a.studentCgpa ?? 'N/A'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInspectedApplicant(a)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Inspect
                      </button>
                      {a.status === 'APPLIED' ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleStatusUpdate(
                                a.applicationId,
                                'SHORTLISTED',
                              )
                            }
                            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                          >
                            Shortlist
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleStatusUpdate(
                                a.applicationId,
                                'REJECTED',
                              )
                            }
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </>
                      ) : null}
                      {a.status === 'SHORTLISTED' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setSchedulingApp(a)}
                          className="rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                        >
                          Schedule Interview
                        </button>
                      ) : null}
                      {a.status === 'INTERVIEW_SCHEDULED'
                        ? (() => {
                            const latestInt = interviews
                              .filter(
                                (i) => i.applicationId === a.applicationId,
                              )
                              .sort((x, y) => y.roundNumber - x.roundNumber)[0];
                            return latestInt ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setEditingInterview(latestInt)}
                                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                              >
                                Reschedule / Edit
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setSchedulingApp(a)}
                                className="rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                              >
                                Schedule Interview
                              </button>
                            );
                          })()
                        : null}
                      {a.status === 'SHORTLISTED' ||
                      a.status === 'INTERVIEW_SCHEDULED' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleStatusUpdate(a.applicationId, 'SELECTED')
                          }
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Select
                        </button>
                      ) : null}
                      {a.status === 'SELECTED' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleQuickOffer(a)}
                          className="rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-purple-700 disabled:opacity-50"
                        >
                          Issue Offer
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* E. Payments Tab */}
      {activeTab === 'payments' ? <RecruiterPaymentsDashboard /> : null}

      {/* F. Documents Tab */}
      {activeTab === 'documents' ? (
        <FileUploadPanel
          category="offers"
          title="Offer Letters (PDF / JPG / PNG <= 5 MB)"
        />
      ) : null}

      {/* G. Profile Tab */}
      {activeTab === 'profile' ? (
        <ProfileCard initialUser={user} onProfileUpdated={setUser} />
      ) : null}

      {schedulingApp || editingInterview ? (
        <InterviewScheduleModal
          title={
            editingInterview
              ? 'Reschedule / Update Interview'
              : 'Schedule Interview'
          }
          subtitle={
            editingInterview
              ? `${editingInterview.studentName ?? editingInterview.applicationId} · Round ${editingInterview.roundNumber}`
              : `${schedulingApp?.studentName} (${schedulingApp?.studentEmail})`
          }
          existingInterview={editingInterview}
          defaultRoundNumber={
            schedulingApp
              ? interviews.filter(
                  (i) => i.applicationId === schedulingApp.applicationId,
                ).length + 1
              : 1
          }
          allowStatusEdit={Boolean(editingInterview)}
          submitting={
            busyAppId ===
            (editingInterview?.applicationId ?? schedulingApp?.applicationId)
          }
          onClose={() => {
            setSchedulingApp(null);
            setEditingInterview(null);
          }}
          onSubmit={handleInterviewSubmit}
        />
      ) : null}

      {/* Drive Details Drawer */}
      {inspectedDrive ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-details-title"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectedDrive(null);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3
                    id="drive-details-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    {inspectedDrive.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {inspectedDrive.companyName} · {inspectedDrive.jobRole}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close drive details"
                  onClick={() => setInspectedDrive(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>

              <dl className="space-y-3 text-xs">
                <div>
                  <dt className="text-slate-500">Description</dt>
                  <dd className="mt-1 leading-relaxed text-slate-800">
                    {inspectedDrive.description || 'No description provided.'}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-slate-500">Location</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {inspectedDrive.location}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Package</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {inspectedDrive.packageLpa} LPA
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Minimum CGPA</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {inspectedDrive.minCgpa}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Participation Fee</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {formatInr(
                        inspectedDrive.participationFeeInr ??
                          DEFAULT_PARTICIPATION_FEE_INR,
                      )}
                    </dd>
                  </div>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <dt className="text-slate-500">Allowed Branches</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {inspectedDrive.allowedBranches?.length
                      ? inspectedDrive.allowedBranches.join(', ')
                      : 'All branches'}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-slate-500">Drive Date</dt>
                    <dd className="mt-0.5 text-slate-900">
                      {inspectedDrive.driveDate
                        ? formatShortDate(inspectedDrive.driveDate)
                        : 'Not set'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Application Deadline</dt>
                    <dd className="mt-0.5 text-slate-900">
                      {inspectedDrive.applicationDeadline
                        ? formatShortDate(inspectedDrive.applicationDeadline)
                        : 'Not set'}
                    </dd>
                  </div>
                </div>
              </dl>
            </div>

            <div className="flex gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedDriveId(inspectedDrive.driveId);
                  setInspectedDrive(null);
                  setActiveTab('applicants');
                }}
                className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Review Applicants
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectedDrive(null);
                  setActiveTab('payments');
                }}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Payments
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Applicant Details Drawer */}
      {inspectedApplicant ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="applicant-details-title"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectedApplicant(null);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3
                    id="applicant-details-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    {inspectedApplicant.studentName}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {inspectedApplicant.studentEmail}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close applicant details"
                  onClick={() => setInspectedApplicant(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>

              <dl className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Application Status</dt>
                  <dd className="font-semibold text-slate-900">
                    {inspectedApplicant.status}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Branch</dt>
                  <dd className="text-slate-900">
                    {inspectedApplicant.studentBranch ?? 'Not available'}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">CGPA</dt>
                  <dd className="text-slate-900">
                    {inspectedApplicant.studentCgpa ?? 'Not available'}
                  </dd>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <dt className="text-slate-500">Drive</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {inspectedApplicant.driveTitle} (
                    {inspectedApplicant.companyName})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Applied At</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {formatDateTime(inspectedApplicant.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Application ID</dt>
                  <dd className="mt-0.5 font-mono text-slate-700">
                    {inspectedApplicant.applicationId}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
