import { StudentDrivesPanel } from '@/features/drives/components/StudentDrivesPanel';
import { ProfileCard } from '@/features/users/components/ProfileCard';
import { requireServerRole } from '@/lib/bff/session';

export default async function StudentDashboardPage() {
  const user = await requireServerRole(['STUDENT']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <StudentDrivesPanel />
    </div>
  );
}
