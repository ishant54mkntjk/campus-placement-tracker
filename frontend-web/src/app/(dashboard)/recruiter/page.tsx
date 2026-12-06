import { ProfileCard } from '@/features/users/components/ProfileCard';
import { requireServerRole } from '@/lib/bff/session';

export default async function RecruiterDashboardPage() {
  const user = await requireServerRole(['RECRUITER']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          Assigned Campus Drives
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Assigned drives, shortlisted applicants, and interview rounds will
          appear here in the next milestone.
        </p>
      </section>
    </div>
  );
}
