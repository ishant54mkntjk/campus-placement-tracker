import { useRouter } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuthStore } from '@/stores/auth-store';
import type { UserRole } from '@/types/roles';
import { getMobileDashboardRoute } from '@/utils/roles';

export function RoleGate({
  allowedRoles,
  children,
}: {
  allowedRoles: readonly UserRole[];
  children: ReactNode;
}) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const hydrateSession = useAuthStore((s) => s.hydrateSession);

  useEffect(() => {
    if (status === 'idle') {
      void hydrateSession();
    }
  }, [status, hydrateSession]);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/(auth)/login' as never);
    } else if (
      status === 'authenticated' &&
      user &&
      !allowedRoles.includes(user.role)
    ) {
      router.replace(getMobileDashboardRoute(user.role) as never);
    }
  }, [status, user, allowedRoles, router]);

  if (status === 'idle' || status === 'loading') {
    return (
      <View style={styles.center}>
        <Text style={styles.info}>Checking session...</Text>
      </View>
    );
  }

  if (!user || !allowedRoles.includes(user.role)) {
    return (
      <View style={styles.center}>
        <Text style={styles.info}>Redirecting...</Text>
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  info: { fontSize: 14, color: '#475569' },
});
