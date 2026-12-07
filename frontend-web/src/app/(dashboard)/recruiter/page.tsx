import { RecruiterDrivesPanel } from '@/features/drives/components/RecruiterDrivesPanel';
import { PaymentsPanel } from '@/features/payments/components/PaymentsPanel';
import { FileUploadPanel } from '@/features/uploads/components/FileUploadPanel';
import { ProfileCard } from '@/features/users/components/ProfileCard';
import { requireServerRole } from '@/lib/bff/session';

export default async function RecruiterDashboardPage() {
  const user = await requireServerRole(['RECRUITER']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <FileUploadPanel
        category="offers"
        title="Offer Letters (PDF / JPG / PNG <= 5 MB)"
      />
      <PaymentsPanel role="RECRUITER" />
      <RecruiterDrivesPanel />
    </div>
  );
}
