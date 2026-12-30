'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  applyToDrive,
  fetchDrives,
  fetchMyApplications,
  fetchMyOffers,
  respondToOffer,
  withdrawApplication,
  type ApplicationItem,
  type DriveItem,
  type OfferItem,
} from '../api';

export function StudentDrivesPanel({
  refreshTrigger = 0,
}: {
  refreshTrigger?: number;
} = {}) {
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchDrives(), fetchMyApplications(), fetchMyOffers()])
      .then(([dRes, aRes, oRes]) => {
        if (cancelled) return;
        setDrives(dRes.items);
        setApplications(aRes.items);
        setOffers(oRes.items);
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
  }, [refreshTrigger]);

  const handleApply = async (driveId: string) => {
    setBusyId(driveId);
    setErrorMsg(null);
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
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Application failed.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdraw = async (applicationId: string) => {
    setBusyId(applicationId);
    setErrorMsg(null);
    try {
      const res = await withdrawApplication(applicationId);
      setApplications((prev) =>
        prev.map((a) =>
          a.applicationId === applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Withdrawal failed.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleOfferRespond = async (
    applicationId: string,
    status: 'ACCEPTED' | 'DECLINED',
  ) => {
    setBusyId(applicationId);
    setErrorMsg(null);
    try {
      const res = await respondToOffer(applicationId, status);
      setOffers((prev) =>
        prev.map((o) => (o.applicationId === applicationId ? res.offer : o)),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Offer response failed.',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMsg}
        </p>
      )}

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          Open Placement Drives
        </h2>
        {loading ? (
          <p className="text-sm text-slate-500">Loading drives...</p>
        ) : drives.length === 0 ? (
          <p className="text-sm text-slate-500">No open drives available.</p>
        ) : (
          drives.map((d) => (
            <div
              key={d.driveId}
              className="flex flex-col gap-2 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {d.title} — {d.companyName}
                </p>
                <p className="text-xs text-slate-600">
                  {d.jobRole} · {d.packageLpa} LPA · Min CGPA {d.minCgpa}
                  {d.allowedBranches.length > 0
                    ? ` · Branches: ${d.allowedBranches.join(', ')}`
                    : ''}
                  {d.graduationYears.length > 0
                    ? ` · Batch: ${d.graduationYears.join(', ')}`
                    : ''}
                </p>
                {d.eligibility && !d.eligibility.eligible && (
                  <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                    <p className="text-xs font-semibold text-amber-800">
                      Eligibility requirements not yet met:
                    </p>
                    <ul
                      aria-label="Eligibility requirements"
                      className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-700"
                    >
                      {d.eligibility.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={
                  busyId === d.driveId ||
                  d.hasApplied ||
                  d.eligibility?.eligible === false
                }
                onClick={() => void handleApply(d.driveId)}
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                {d.hasApplied ? 'Applied' : 'Apply Now'}
              </button>
            </div>
          ))
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          My Applications
        </h2>
        {applications.length === 0 ? (
          <p className="text-sm text-slate-500">
            No applications submitted yet.
          </p>
        ) : (
          applications.map((a) => (
            <div
              key={a.applicationId}
              className="flex items-center justify-between rounded-lg border border-slate-200 p-3"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {a.driveTitle} ({a.companyName})
                </p>
                <p className="text-xs text-slate-600">Status: {a.status}</p>
              </div>
              {(a.status === 'APPLIED' ||
                a.status === 'SHORTLISTED' ||
                a.status === 'INTERVIEW_SCHEDULED') && (
                <button
                  type="button"
                  disabled={busyId === a.applicationId}
                  onClick={() => void handleWithdraw(a.applicationId)}
                  className="rounded border border-rose-300 px-3 py-1 text-xs font-semibold text-rose-700"
                >
                  Withdraw
                </button>
              )}
            </div>
          ))
        )}
      </section>

      {offers.length > 0 && (
        <section className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">My Offers</h2>
          {offers.map((o) => (
            <div
              key={o.offerId}
              className="flex items-center justify-between rounded-lg border border-emerald-200 bg-white p-3"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {o.companyName} — {o.roleTitle} ({o.ctcLpa} LPA)
                </p>
                <p className="text-xs text-slate-600">
                  Joining: {o.joiningDate} · Status: {o.status}
                </p>
              </div>
              {o.status === 'ISSUED' && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === o.applicationId}
                    onClick={() =>
                      void handleOfferRespond(o.applicationId, 'ACCEPTED')
                    }
                    className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === o.applicationId}
                    onClick={() =>
                      void handleOfferRespond(o.applicationId, 'DECLINED')
                    }
                    className="rounded bg-slate-600 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Decline
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
