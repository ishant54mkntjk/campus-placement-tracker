import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  USER_ROLES,
  isUserRole,
  type UserRole,
} from '../../../backend/src/types/roles.js';

import {
  USER_ROLES as WEB_USER_ROLES,
  isUserRole as webIsUserRole,
} from '../../../frontend-web/src/types/roles.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..', '..');

describe('roles contract across backend, web, and mobile', () => {
  it('defines the canonical roles identically in backend and standalone web', () => {
    const expected: readonly UserRole[] = ['TPO_ADMIN', 'STUDENT', 'RECRUITER'];
    expect(USER_ROLES).toEqual(expected);
    expect(WEB_USER_ROLES).toEqual(expected);
    expect(webIsUserRole('TPO_ADMIN')).toBe(true);
    expect(webIsUserRole('OTHER')).toBe(false);
  });

  it('re-exports the canonical role contract cleanly in mobile without duplicating definitions', () => {
    const mobileRolesFile = fs.readFileSync(
      path.join(repoRoot, 'frontend-mobile', 'src', 'types', 'roles.ts'),
      'utf8',
    );

    const reExportPattern =
      /from\s+['"]\.\.\/\.\.\/\.\.\/backend\/src\/types\/roles['"]/;

    expect(mobileRolesFile).toMatch(reExportPattern);
    expect(mobileRolesFile).not.toContain('TPO_ADMIN');
  });

  it('validates role strings safely with isUserRole', () => {
    expect(isUserRole('TPO_ADMIN')).toBe(true);
    expect(isUserRole('STUDENT')).toBe(true);
    expect(isUserRole('RECRUITER')).toBe(true);
    expect(isUserRole('SUPER_ADMIN')).toBe(false);
    expect(isUserRole('')).toBe(false);
  });
});
