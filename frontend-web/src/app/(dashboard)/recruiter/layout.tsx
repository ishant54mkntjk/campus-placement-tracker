import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/bff/session';

export default async function RecruiterLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireServerRole(['RECRUITER']);
  return (
    <div className="mx-auto min-h-screen max-w-4xl space-y-6 px-6 py-8">
      <header className="border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
          Recruiter Workspace
        </p>
        <h1 className="text-2xl font-bold text-slate-900">
          Recruiter Hiring Portal
        </h1>
      </header>
      {children}
    </div>
  );
}
