import type { UserRole } from '@/types/roles';

export const MOBILE_ROLE_ROUTE_MAP: Readonly<Record<UserRole, string>> = {
  TPO_ADMIN: '/(tpo)',
  STUDENT: '/(student)',
  RECRUITER: '/(recruiter)',
};

export function getMobileDashboardRoute(role: UserRole): string {
  return MOBILE_ROLE_ROUTE_MAP[role];
}
