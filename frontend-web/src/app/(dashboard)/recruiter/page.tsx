import { RecruiterWorkspace } from '@/features/recruiter/components/RecruiterWorkspace';
import { requireServerRole } from '@/lib/bff/session';

export default async function RecruiterDashboardPage() {
  const user = await requireServerRole(['RECRUITER']);
  return <RecruiterWorkspace initialUser={user} />;
}
