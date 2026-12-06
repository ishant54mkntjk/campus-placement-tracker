import { RecruiterDrivesPanel } from '@/features/drives/components/RecruiterDrivesPanel';
import { ProfileCard } from '@/features/users/components/ProfileCard';
import { requireServerRole } from '@/lib/bff/session';

export default async function RecruiterDashboardPage() {
  const user = await requireServerRole(['RECRUITER']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <RecruiterDrivesPanel />
    </div>
  );
}
