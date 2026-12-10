'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import { fetchUsersList, type ManagedUser } from '@/features/users/api';
import {
  assignDriveRecruiters,
  createDrive,
  deleteDrive,
  fetchDrives,
  updateDriveStatus,
  type DriveItem,
  type DriveStatus,
} from '../api';

export function TpoDrivesPanel() {
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [activeRecruiters, setActiveRecruiters] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [creatingDrive, setCreatingDrive] = useState(false);
  const [busyStatusDriveId, setBusyStatusDriveId] = useState<string | null>(
    null,
  );
  const [assigningDriveId, setAssigningDriveId] = useState<string | null>(null);
  const [pendingDeleteDrive, setPendingDeleteDrive] =
    useState<DriveItem | null>(null);
  const [deletingDriveId, setDeletingDriveId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobRole, setJobRole] = useState('');
  const [location, setLocation] = useState('');
  const [packageLpa, setPackageLpa] = useState('12');
  const [minCgpa, setMinCgpa] = useState('7.0');
  const [branchesCsv, setBranchesCsv] = useState('CSE, IT');
  const [recruiterIdInput, setRecruiterIdInput] = useState<
    Record<string, string>
  >({});

  const reloadDrives = useCallback(async () => {
    const res = await fetchDrives();
    setDrives(res.items);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchDrives(),
      fetchUsersList({ role: 'RECRUITER', status: 'ACTIVE', limit: 50 }),
    ])
      .then(([drivesRes, recruitersRes]) => {
        if (!cancelled) {
          setDrives(drivesRes.items);
          setActiveRecruiters(recruitersRes.items);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load placement drives.',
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingDrive) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setCreatingDrive(true);
    try {
      const now = Date.now();
      const deadlineIso = new Date(now + 10 * 86400 * 1000).toISOString();
      const driveIso = new Date(now + 14 * 86400 * 1000).toISOString();
      const res = await createDrive({
        title: title.trim(),
        companyName: companyName.trim(),
        description: `${companyName.trim()} campus recruitment drive for ${jobRole.trim()}.`,
        jobRole: jobRole.trim(),
        location: location.trim(),
        packageLpa: Number(packageLpa),
        minCgpa: Number(minCgpa || '0'),
        allowedBranches: branchesCsv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        graduationYears: [2027],
        applicationDeadline: deadlineIso,
        driveDate: driveIso,
      });
      setDrives((prev) => [res.drive, ...prev]);
      setStatusMsg(`Draft drive "${res.drive.title}" created.`);
      setTitle('');
      setCompanyName('');
      setJobRole('');
      setLocation('');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Failed to create drive.',
      );
    } finally {
      setCreatingDrive(false);
    }
  };

  const handleStatusChange = async (driveId: string, status: DriveStatus) => {
    if (busyStatusDriveId === driveId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyStatusDriveId(driveId);
    try {
      const res = await updateDriveStatus(driveId, status);
      setDrives((prev) =>
        prev.map((d) => (d.driveId === driveId ? res.drive : d)),
      );
      setStatusMsg(
        `Drive "${res.drive.title}" status updated to ${res.drive.status}.`,
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        await reloadDrives().catch(() => undefined);
      }
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to update drive status.',
      );
    } finally {
      setBusyStatusDriveId(null);
    }
  };

  const handleAssignRecruiter = async (driveId: string) => {
    const recId = (recruiterIdInput[driveId] ?? '').trim();
    if (!recId || assigningDriveId === driveId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setAssigningDriveId(driveId);
    try {
      await assignDriveRecruiters(driveId, [recId]);
      const matched = activeRecruiters.find((r) => r.userId === recId);
      setStatusMsg(
        matched
          ? `Assigned ${matched.fullName} (${matched.email}) to drive.`
          : 'Recruiter assigned to drive.',
      );
      setRecruiterIdInput((prev) => ({ ...prev, [driveId]: '' }));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to assign recruiter.',
      );
    } finally {
      setAssigningDriveId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteDrive || deletingDriveId) return;
    const target = pendingDeleteDrive;
    setErrorMsg(null);
    setStatusMsg(null);
    setDeletingDriveId(target.driveId);
    try {
      const res = await deleteDrive(target.driveId);
      setDrives((prev) => prev.filter((d) => d.driveId !== target.driveId));
      setPendingDeleteDrive(null);
      setStatusMsg(
        res.deletionMode === 'SOFT_DELETE'
          ? `Drive "${target.title}" archived because applications or payment records exist.`
          : `Drive "${target.title}" deleted.`,
      );
    } catch (err) {
      setPendingDeleteDrive(null);
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Failed to delete drive.',
      );
    } finally {
      setDeletingDriveId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">
        Placement Drives Management
      </h2>

      {errorMsg && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
        >
          {statusMsg}
        </p>
      )}

      <form
        onSubmit={handleCreate}
        className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Drive title (e.g. Acme SDE 2027)"
          required
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          placeholder="Company name"
          required
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          value={jobRole}
          onChange={(e) => setJobRole(e.target.value)}
          placeholder="Job role"
          required
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Location"
          required
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="number"
          step="0.1"
          value={packageLpa}
          onChange={(e) => setPackageLpa(e.target.value)}
          placeholder="Package (LPA)"
          required
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="number"
          step="0.1"
          value={minCgpa}
          onChange={(e) => setMinCgpa(e.target.value)}
          placeholder="Min CGPA"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          value={branchesCsv}
          onChange={(e) => setBranchesCsv(e.target.value)}
          placeholder="Branches (CSV)"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
        />
        <button
          type="submit"
          disabled={creatingDrive}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {creatingDrive ? 'Creating...' : 'Create Draft Drive'}
        </button>
      </form>

      {loading ? (
        <p className="text-sm text-slate-500">Loading drives...</p>
      ) : drives.length === 0 ? (
        <p className="text-sm text-slate-500">
          No placement drives created yet.
        </p>
      ) : (
        <div className="space-y-3">
          {drives.map((d) => (
            <div
              key={d.driveId}
              className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {d.title} — {d.companyName}
                </p>
                <p className="text-xs text-slate-600">
                  {d.jobRole} · {d.packageLpa} LPA · Min CGPA {d.minCgpa} ·
                  Status: <span className="font-semibold">{d.status}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {d.status === 'DRAFT' && (
                  <button
                    type="button"
                    disabled={busyStatusDriveId === d.driveId}
                    onClick={() => void handleStatusChange(d.driveId, 'OPEN')}
                    className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Publish (OPEN)
                  </button>
                )}
                {d.status === 'OPEN' && (
                  <button
                    type="button"
                    disabled={busyStatusDriveId === d.driveId}
                    onClick={() => void handleStatusChange(d.driveId, 'CLOSED')}
                    className="rounded bg-amber-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Close Applications
                  </button>
                )}
                <select
                  aria-label={`Select recruiter for ${d.title}`}
                  value={recruiterIdInput[d.driveId] ?? ''}
                  onChange={(e) =>
                    setRecruiterIdInput((prev) => ({
                      ...prev,
                      [d.driveId]: e.target.value,
                    }))
                  }
                  disabled={activeRecruiters.length === 0}
                  className="max-w-xs rounded border border-slate-300 px-2 py-1 text-xs"
                >
                  <option value="">
                    {activeRecruiters.length === 0
                      ? 'No active recruiters'
                      : 'Select recruiter...'}
                  </option>
                  {activeRecruiters.map((rec) => (
                    <option key={rec.userId} value={rec.userId}>
                      {rec.fullName} ({rec.email})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={
                    assigningDriveId === d.driveId ||
                    !(recruiterIdInput[d.driveId] ?? '').trim()
                  }
                  onClick={() => void handleAssignRecruiter(d.driveId)}
                  className="rounded bg-slate-800 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {assigningDriveId === d.driveId
                    ? 'Assigning...'
                    : 'Assign Recruiter'}
                </button>
                {d.status !== 'OPEN' && (
                  <button
                    type="button"
                    disabled={deletingDriveId === d.driveId}
                    onClick={() => setPendingDeleteDrive(d)}
                    className="rounded bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    Delete Drive
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {pendingDeleteDrive && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-drive-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-xl bg-white p-6 shadow-xl">
            <h3
              id="delete-drive-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              Delete Drive: {pendingDeleteDrive.title}
            </h3>
            <p className="text-sm text-slate-600">
              Are you sure you want to delete{' '}
              <strong>{pendingDeleteDrive.title}</strong>? Drives with no
              applications or payment records are permanently deleted. Drives
              with existing applications or payment records are archived to
              preserve historical records.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingDriveId === pendingDeleteDrive.driveId}
                onClick={() => setPendingDeleteDrive(null)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingDriveId === pendingDeleteDrive.driveId}
                onClick={() => void handleConfirmDelete()}
                className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingDriveId === pendingDeleteDrive.driveId
                  ? 'Deleting...'
                  : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
