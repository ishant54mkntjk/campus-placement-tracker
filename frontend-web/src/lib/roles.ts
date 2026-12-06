import type { UserRole } from '@/types/roles';

export const WEB_ROLE_ROUTE_MAP: Readonly<Record<UserRole, string>> = {
  TPO_ADMIN: '/admin',
  STUDENT: '/student',
  RECRUITER: '/recruiter',
};

export function getWebDashboardRoute(role: UserRole): string {
  return WEB_ROLE_ROUTE_MAP[role];
}
