import { redirect } from 'next/navigation';
import type { AuthUser } from '@/features/auth/api';
import { forwardJsonToBackend, readAuthCookies } from '@/lib/bff/cookies';
import { getWebDashboardRoute } from '@/lib/roles';
import type { UserRole } from '@/types/roles';

export async function getServerSessionUser(): Promise<AuthUser | null> {
  try {
    const { accessToken } = await readAuthCookies();
    if (!accessToken) {
      return null;
    }

    const res = await forwardJsonToBackend('/v1/auth/me', {
      method: 'GET',
      accessToken,
    });
    if (res.status !== 200 || !res.data.user) {
      return null;
    }
    return res.data.user as AuthUser;
  } catch {
    return null;
  }
}

export async function requireServerRole(
  allowedRoles: readonly UserRole[],
): Promise<AuthUser> {
  const user = await getServerSessionUser();
  if (!user) {
    redirect('/login');
  }
  if (!allowedRoles.includes(user.role)) {
    redirect(getWebDashboardRoute(user.role));
  }
  return user;
}
