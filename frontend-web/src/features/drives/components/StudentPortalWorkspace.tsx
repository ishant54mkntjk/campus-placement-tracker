'use client';

import { useState } from 'react';
import type { AuthUser } from '@/features/auth/api';
import { StudentDrivesPanel } from '@/features/drives/components/StudentDrivesPanel';
import { FileUploadPanel } from '@/features/uploads/components/FileUploadPanel';
import { ProfileCard } from '@/features/users/components/ProfileCard';

export function StudentPortalWorkspace({
  initialUser,
}: {
  initialUser: AuthUser;
}) {
  const [driveRefreshTrigger, setDriveRefreshTrigger] = useState(0);

  return (
    <div className="space-y-6">
      <ProfileCard
        initialUser={initialUser}
        onProfileUpdated={() => setDriveRefreshTrigger((prev) => prev + 1)}
      />
      <FileUploadPanel
        category="resumes"
        title="Resume Uploads (PDF / JPG / PNG <= 5 MB)"
      />
      <StudentDrivesPanel refreshTrigger={driveRefreshTrigger} />
    </div>
  );
}
