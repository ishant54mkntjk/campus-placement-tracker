import { AuditActivityPanel } from '@/features/audit/components/AuditActivityPanel';
import { TpoDrivesPanel } from '@/features/drives/components/TpoDrivesPanel';
import { TpoInterviewsPanel } from '@/features/interviews/components/TpoInterviewsPanel';
import { PaymentsPanel } from '@/features/payments/components/PaymentsPanel';
import { ProfileCard } from '@/features/users/components/ProfileCard';
import { UserManagementPanel } from '@/features/users/components/UserManagementPanel';
import { requireServerRole } from '@/lib/bff/session';

export default async function AdminDashboardPage() {
  const user = await requireServerRole(['TPO_ADMIN']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <TpoDrivesPanel />
      <TpoInterviewsPanel />
      <PaymentsPanel role="TPO_ADMIN" />
      <UserManagementPanel currentAdminId={user.userId} />
      <AuditActivityPanel />
    </div>
  );
}
