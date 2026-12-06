import { Stack } from 'expo-router';
import { RoleGate } from '@/components/RoleGate';

export default function StudentLayout() {
  return (
    <RoleGate allowedRoles={['STUDENT']}>
      <Stack screenOptions={{ headerShown: true, title: 'Student Portal' }} />
    </RoleGate>
  );
}
