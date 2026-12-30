import type { ReactNode } from 'react';
import { requireServerRole } from '@/lib/bff/session';

export default async function StudentLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireServerRole(['STUDENT']);
  return (
    <div className="mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      {children}
    </div>
  );
}
