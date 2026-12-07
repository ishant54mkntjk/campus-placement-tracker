import type { ReactNode } from 'react';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { requireServerRole } from '@/lib/bff/session';

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireServerRole(['TPO_ADMIN']);
  return (
    <div className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-8">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            TPO / Admin Workspace
          </p>
          <h1 className="text-2xl font-bold text-slate-900">
            Campus Administration
          </h1>
        </div>
        <NotificationBell />
      </header>
      {children}
    </div>
  );
}
