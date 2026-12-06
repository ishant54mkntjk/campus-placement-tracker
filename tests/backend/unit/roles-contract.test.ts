import { describe, expect, it } from 'vitest';
import {
  USER_ROLES as BACKEND_ROLES,
  isUserRole,
} from '../../../backend/src/types/roles.js';
import { USER_ROLES as WEB_ROLES } from '../../../frontend-web/src/types/roles.js';
import { USER_ROLES as MOBILE_ROLES } from '../../../frontend-mobile/src/types/roles.js';

describe('roles contract across backend, web, and mobile', () => {
  it('defines identical canonical roles in all three packages', () => {
    expect(BACKEND_ROLES).toEqual(['TPO_ADMIN', 'STUDENT', 'RECRUITER']);
    expect(WEB_ROLES).toEqual(BACKEND_ROLES);
    expect(MOBILE_ROLES).toEqual(BACKEND_ROLES);
  });

  it('validates role strings safely with isUserRole', () => {
    expect(isUserRole('TPO_ADMIN')).toBe(true);
    expect(isUserRole('STUDENT')).toBe(true);
    expect(isUserRole('RECRUITER')).toBe(true);
    expect(isUserRole('SUPER_ADMIN')).toBe(false);
    expect(isUserRole('')).toBe(false);
  });
});
