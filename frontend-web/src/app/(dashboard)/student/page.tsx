import { ProfileCard } from '@/features/users/components/ProfileCard';
import { requireServerRole } from '@/lib/bff/session';

export default async function StudentDashboardPage() {
  const user = await requireServerRole(['STUDENT']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          Placement Drives
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Eligible campus placement drives and applications will appear here in
          the next milestone.
        </p>
      </section>
    </div>
  );
}
