import { StudentWorkspace } from '@/features/student/components/StudentWorkspace';
import { requireServerRole } from '@/lib/bff/session';

export default async function StudentDashboardPage() {
  const user = await requireServerRole(['STUDENT']);
  return <StudentWorkspace initialUser={user} />;
}
