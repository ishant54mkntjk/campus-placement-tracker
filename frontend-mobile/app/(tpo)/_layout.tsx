import { Stack } from 'expo-router';
import { RoleGate } from '@/components/RoleGate';

export default function TpoLayout() {
  return (
    <RoleGate allowedRoles={['TPO_ADMIN']}>
      <Stack screenOptions={{ headerShown: true, title: 'TPO Admin' }} />
    </RoleGate>
  );
}
