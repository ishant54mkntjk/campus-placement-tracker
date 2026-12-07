import { StudentDrivesPanel } from '@/features/drives/components/StudentDrivesPanel';
import { FileUploadPanel } from '@/features/uploads/components/FileUploadPanel';
import { ProfileCard } from '@/features/users/components/ProfileCard';
import { requireServerRole } from '@/lib/bff/session';

export default async function StudentDashboardPage() {
  const user = await requireServerRole(['STUDENT']);
  return (
    <div className="space-y-6">
      <ProfileCard initialUser={user} />
      <FileUploadPanel
        category="resumes"
        title="Resume Uploads (PDF / JPG / PNG <= 5 MB)"
      />
      <StudentDrivesPanel />
    </div>
  );
}
