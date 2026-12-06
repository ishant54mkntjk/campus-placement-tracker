import { Stack } from 'expo-router';
import { RoleGate } from '@/components/RoleGate';

export default function RecruiterLayout() {
  return (
    <RoleGate allowedRoles={['RECRUITER']}>
      <Stack screenOptions={{ headerShown: true, title: 'Recruiter Portal' }} />
    </RoleGate>
  );
}
