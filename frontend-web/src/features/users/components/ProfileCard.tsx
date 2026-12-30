'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiClientError, logoutSession } from '@/features/auth/api';
import { updateMyProfile, type ManagedUser } from '../api';

export function ProfileCard({
  initialUser,
  onProfileUpdated,
}: {
  initialUser: ManagedUser;
  onProfileUpdated?: (user: ManagedUser) => void;
}) {
  const router = useRouter();
  const [user, setUser] = useState<ManagedUser>(initialUser);
  const [fullName, setFullName] = useState(initialUser.fullName);
  const [branch, setBranch] = useState(initialUser.branch ?? '');
  const [cgpa, setCgpa] = useState(
    initialUser.cgpa !== undefined ? String(initialUser.cgpa) : '',
  );
  const [graduationYear, setGraduationYear] = useState(
    initialUser.graduationYear !== undefined
      ? String(initialUser.graduationYear)
      : '',
  );
  const [companyName, setCompanyName] = useState(initialUser.companyName ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const parsedCgpa = cgpa.trim() ? Number(cgpa) : undefined;
      if (
        user.role === 'STUDENT' &&
        parsedCgpa !== undefined &&
        (Number.isNaN(parsedCgpa) || parsedCgpa < 0 || parsedCgpa > 10)
      ) {
        setErrorMsg('CGPA must be a valid number between 0 and 10.');
        setSaving(false);
        return;
      }

      const parsedGraduationYear = graduationYear.trim()
        ? Number(graduationYear)
        : undefined;
      if (
        user.role === 'STUDENT' &&
        parsedGraduationYear !== undefined &&
        (!Number.isInteger(parsedGraduationYear) ||
          parsedGraduationYear < 2000 ||
          parsedGraduationYear > 2100)
      ) {
        setErrorMsg(
          'Graduation Year must be a whole year between 2000 and 2100.',
        );
        setSaving(false);
        return;
      }

      const res = await updateMyProfile({
        fullName: fullName.trim(),
        ...(user.role === 'STUDENT' && branch.trim()
          ? { branch: branch.trim() }
          : {}),
        ...(user.role === 'STUDENT' && parsedCgpa !== undefined
          ? { cgpa: parsedCgpa }
          : {}),
        ...(user.role === 'STUDENT' && parsedGraduationYear !== undefined
          ? { graduationYear: parsedGraduationYear }
          : {}),
        ...(user.role === 'RECRUITER' && companyName.trim()
          ? { companyName: companyName.trim() }
          : {}),
      });
      setUser(res.user);
      setFullName(res.user.fullName);
      setBranch(res.user.branch ?? '');
      setCgpa(res.user.cgpa !== undefined ? String(res.user.cgpa) : '');
      setGraduationYear(
        res.user.graduationYear !== undefined
          ? String(res.user.graduationYear)
          : '',
      );
      setCompanyName(res.user.companyName ?? '');
      onProfileUpdated?.(res.user);
      setMessage('Profile updated successfully.');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to update profile.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logoutSession();
    router.push('/login');
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            {user.role} · {user.institutionId}
          </p>
          <h2 className="text-xl font-bold text-slate-900">{user.fullName}</h2>
          <p className="text-sm text-slate-600">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Sign Out
        </button>
      </div>

      <form onSubmit={handleSave} className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="profile-fullname"
            className="block text-sm font-medium text-slate-700"
          >
            Full Name
          </label>
          <input
            id="profile-fullname"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {user.role === 'STUDENT' && (
          <>
            <div>
              <label
                htmlFor="profile-branch"
                className="block text-sm font-medium text-slate-700"
              >
                Branch
              </label>
              <input
                id="profile-branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="profile-cgpa"
                className="block text-sm font-medium text-slate-700"
              >
                CGPA
              </label>
              <input
                id="profile-cgpa"
                type="number"
                step="0.01"
                min={0}
                max={10}
                value={cgpa}
                onChange={(e) => setCgpa(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="profile-graduation-year"
                className="block text-sm font-medium text-slate-700"
              >
                Graduation Year
              </label>
              <input
                id="profile-graduation-year"
                type="number"
                step="1"
                min={2000}
                max={2100}
                placeholder="e.g. 2026"
                value={graduationYear}
                onChange={(e) => setGraduationYear(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </>
        )}

        {user.role === 'RECRUITER' && (
          <div>
            <label
              htmlFor="profile-company"
              className="block text-sm font-medium text-slate-700"
            >
              Company Name
            </label>
            <input
              id="profile-company"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        )}

        <div className="sm:col-span-2">
          {errorMsg && (
            <p role="alert" className="mb-2 text-sm text-red-600">
              {errorMsg}
            </p>
          )}
          {message && (
            <p role="status" className="mb-2 text-sm text-emerald-700">
              {message}
            </p>
          )}
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>
    </section>
  );
}
