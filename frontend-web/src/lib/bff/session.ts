import { redirect } from 'next/navigation';
import type { AuthUser } from '@/features/auth/api';
import { forwardJsonToBackend, readAuthCookies } from '@/lib/bff/cookies';
import { getWebDashboardRoute } from '@/lib/roles';
import type { UserRole } from '@/types/roles';

export async function getServerSessionUser(): Promise<AuthUser | null> {
  try {
    const { accessToken, refreshToken } = await readAuthCookies();
    if (!accessToken && !refreshToken) {
      return null;
    }

    if (accessToken) {
      const res = await forwardJsonToBackend('/v1/auth/me', {
        method: 'GET',
        accessToken,
      });
      if (res.status === 200 && res.data.user) {
        return res.data.user as AuthUser;
      }
      if (res.status !== 401 || !refreshToken) {
        return null;
      }
    }

    if (!refreshToken) {
      return null;
    }

    const refreshRes = await forwardJsonToBackend('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
    });
    const newAccessToken = (
      refreshRes.data.tokens as { accessToken?: string } | undefined
    )?.accessToken;
    if (refreshRes.status !== 200 || !newAccessToken) {
      return null;
    }

    const retryRes = await forwardJsonToBackend('/v1/auth/me', {
      method: 'GET',
      accessToken: newAccessToken,
    });
    if (retryRes.status === 200 && retryRes.data.user) {
      return retryRes.data.user as AuthUser;
    }
    return null;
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
