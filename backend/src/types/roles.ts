export const USER_ROLES = ['TPO_ADMIN', 'STUDENT', 'RECRUITER'] as const;

export type UserRole = (typeof USER_ROLES)[number];

export function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value);
}
