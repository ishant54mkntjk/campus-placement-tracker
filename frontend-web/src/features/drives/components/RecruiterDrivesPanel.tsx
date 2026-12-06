'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  fetchDriveApplications,
  fetchDrives,
  issueOffer,
  scheduleInterview,
  updateApplicationStatus,
  type ApplicationItem,
  type DriveItem,
} from '../api';

export function RecruiterDrivesPanel() {
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [selectedDriveId, setSelectedDriveId] = useState<string>('');
  const [applicants, setApplicants] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDrives()
      .then((res) => {
        if (cancelled) return;
        setDrives(res.items);
        if (res.items[0]?.driveId) {
          setSelectedDriveId(res.items[0].driveId);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load assigned drives.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedDriveId) return;
    let cancelled = false;
    fetchDriveApplications(selectedDriveId)
      .then((res) => {
        if (!cancelled) {
          setApplicants(res.items);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load drive applicants.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDriveId]);

  const handleStatusUpdate = async (
    applicationId: string,
    status: 'SHORTLISTED' | 'SELECTED' | 'REJECTED',
  ) => {
    setErrorMsg(null);
    try {
      const res = await updateApplicationStatus(applicationId, status);
      setApplicants((prev) =>
        prev.map((a) =>
          a.applicationId === applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Status update failed.',
      );
    }
  };

  const handleQuickInterview = async (applicationId: string) => {
    setErrorMsg(null);
    try {
      const scheduledAt = new Date(Date.now() + 2 * 86400 * 1000).toISOString();
      const res = await scheduleInterview(applicationId, {
        roundNumber: 1,
        roundName: 'Technical Interview',
        scheduledAt,
        mode: 'ONLINE',
        locationOrLink: 'https://meet.example.com/interview',
      });
      setApplicants((prev) =>
        prev.map((a) =>
          a.applicationId === applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to schedule interview.',
      );
    }
  };

  const handleQuickOffer = async (app: ApplicationItem) => {
    const drive = drives.find((d) => d.driveId === app.driveId);
    setErrorMsg(null);
    try {
      const joiningDate = new Date(Date.now() + 90 * 86400 * 1000)
        .toISOString()
        .slice(0, 10);
      const res = await issueOffer(app.applicationId, {
        roleTitle: drive?.jobRole ?? 'Software Engineer',
        ctcLpa: drive?.packageLpa ?? 12,
        joiningDate,
      });
      setApplicants((prev) =>
        prev.map((a) =>
          a.applicationId === app.applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Failed to issue offer.',
      );
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">
          Assigned Drives & Applicant Review
        </h2>
        {drives.length > 0 && (
          <select
            value={selectedDriveId}
            onChange={(e) => setSelectedDriveId(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          >
            {drives.map((d) => (
              <option key={d.driveId} value={d.driveId}>
                {d.title} ({d.companyName})
              </option>
            ))}
          </select>
        )}
      </div>

      {errorMsg && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMsg}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading assigned drives...</p>
      ) : drives.length === 0 ? (
        <p className="text-sm text-slate-500">
          No drives are currently assigned to you.
        </p>
      ) : applicants.length === 0 ? (
        <p className="text-sm text-slate-500">
          No applicants found for the selected drive.
        </p>
      ) : (
        <div className="space-y-3">
          {applicants.map((a) => (
            <div
              key={a.applicationId}
              className="flex flex-col gap-2 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {a.studentName} ({a.studentEmail})
                </p>
                <p className="text-xs text-slate-600">
                  {a.studentBranch ?? 'Branch N/A'} · CGPA{' '}
                  {a.studentCgpa ?? 'N/A'} · Status:{' '}
                  <span className="font-semibold">{a.status}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {a.status === 'APPLIED' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void handleStatusUpdate(a.applicationId, 'SHORTLISTED')
                      }
                      className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      Shortlist
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleStatusUpdate(a.applicationId, 'REJECTED')
                      }
                      className="rounded bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      Reject
                    </button>
                  </>
                )}
                {a.status === 'SHORTLISTED' && (
                  <button
                    type="button"
                    onClick={() => void handleQuickInterview(a.applicationId)}
                    className="rounded bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Schedule Round 1
                  </button>
                )}
                {(a.status === 'SHORTLISTED' ||
                  a.status === 'INTERVIEW_SCHEDULED') && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleStatusUpdate(a.applicationId, 'SELECTED')
                    }
                    className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Select
                  </button>
                )}
                {a.status === 'SELECTED' && (
                  <button
                    type="button"
                    onClick={() => void handleQuickOffer(a)}
                    className="rounded bg-purple-600 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Issue Offer
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
