'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import type { UserRole } from '@/types/roles';
import { fetchUsersList, updateUserStatus, type ManagedUser } from '../api';

export function UserManagementPanel({
  currentAdminId,
}: {
  currentAdminId: string;
}) {
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('');
  const [statusFilter, setStatusFilter] = useState<
    '' | 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED'
  >('');
  const [searchPrefix, setSearchPrefix] = useState('');
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (cursor?: string, append = false) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchUsersList({
          ...(searchPrefix.trim()
            ? { search: searchPrefix.trim() }
            : {
                ...(roleFilter ? { role: roleFilter } : {}),
                ...(roleFilter && statusFilter ? { status: statusFilter } : {}),
              }),
          limit: 20,
          ...(cursor ? { cursor } : {}),
        });
        setUsers((prev) => (append ? [...prev, ...res.items] : res.items));
        setNextCursor(res.nextCursor);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError ? err.message : 'Unable to load users.',
        );
      } finally {
        setLoading(false);
      }
    },
    [roleFilter, statusFilter, searchPrefix],
  );

  useEffect(() => {
    let cancelled = false;
    fetchUsersList({
      ...(searchPrefix.trim()
        ? { search: searchPrefix.trim() }
        : {
            ...(roleFilter ? { role: roleFilter } : {}),
            ...(roleFilter && statusFilter ? { status: statusFilter } : {}),
          }),
      limit: 20,
    })
      .then((res) => {
        if (cancelled) return;
        setUsers(res.items);
        setNextCursor(res.nextCursor);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError ? err.message : 'Unable to load users.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [roleFilter, statusFilter, searchPrefix]);

  const handleStatusChange = async (
    userId: string,
    accountStatus: 'ACTIVE' | 'DISABLED',
  ) => {
    setBusyUserId(userId);
    setErrorMsg(null);
    try {
      const res = await updateUserStatus(userId, { accountStatus });
      setUsers((prev) => prev.map((u) => (u.userId === userId ? res.user : u)));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to update user status.',
      );
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Institution Users &amp; Recruiter Approvals
          </h2>
          <p className="text-sm text-slate-600">
            Filter by role/status or search by name prefix within your campus.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Search by name prefix"
            placeholder="Search name prefix..."
            value={searchPrefix}
            onChange={(e) => {
              setSearchPrefix(e.target.value);
              if (e.target.value.trim()) {
                setRoleFilter('');
                setStatusFilter('');
              }
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />

          <select
            aria-label="Filter by role"
            value={roleFilter}
            disabled={searchPrefix.trim().length > 0}
            onChange={(e) => {
              const val = e.target.value as '' | UserRole;
              setRoleFilter(val);
              if (!val) setStatusFilter('');
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="">All Roles</option>
            <option value="STUDENT">Student</option>
            <option value="RECRUITER">Recruiter</option>
            <option value="TPO_ADMIN">TPO Admin</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            disabled={!roleFilter || searchPrefix.trim().length > 0}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as
                  '' | 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED',
              )
            }
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="PENDING_APPROVAL">Pending Approval</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {errorMsg}
        </div>
      )}

      {loading && users.length === 0 ? (
        <p className="mt-6 text-sm text-slate-500">Loading users...</p>
      ) : users.length === 0 ? (
        <p className="mt-6 text-sm text-slate-500">
          No users match the selected filters.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.userId}>
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {u.fullName}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {u.email}
                    <span className="block font-mono text-xs text-slate-400">
                      {u.userId}
                    </span>
                  </td>
                  <td className="py-3 pr-4">{u.role}</td>
                  <td className="py-3 pr-4">{u.accountStatus}</td>
                  <td className="py-3">
                    {u.userId === currentAdminId ? (
                      <span className="text-xs text-slate-400">You</span>
                    ) : (
                      <div className="flex gap-2">
                        {u.accountStatus !== 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={busyUserId === u.userId}
                            onClick={() =>
                              handleStatusChange(u.userId, 'ACTIVE')
                            }
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Approve / Enable
                          </button>
                        )}
                        {u.accountStatus === 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={busyUserId === u.userId}
                            onClick={() =>
                              handleStatusChange(u.userId, 'DISABLED')
                            }
                            className="rounded bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            Disable
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nextCursor && (
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadPage(nextCursor, true)}
          className="mt-4 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Load More
        </button>
      )}
    </section>
  );
}
