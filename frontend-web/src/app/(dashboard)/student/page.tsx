import { StudentPortalWorkspace } from '@/features/drives/components/StudentPortalWorkspace';
import { requireServerRole } from '@/lib/bff/session';

export default async function StudentDashboardPage() {
  const user = await requireServerRole(['STUDENT']);
  return <StudentPortalWorkspace initialUser={user} />;
}
