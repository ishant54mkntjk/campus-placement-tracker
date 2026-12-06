import { describe, expect, it } from 'vitest';
import {
  requireActiveAccount,
  requireInstitutionScope,
  requireRole,
  requireSelfOrTpoAdmin,
  type AuthActor,
} from '../../../backend/src/middleware/auth-context.js';
import { ForbiddenError } from '../../../backend/src/shared/errors/app-error.js';

const tpoActor: AuthActor = {
  userId: 'usr_tpo_1',
  institutionId: 'inst_mit',
  role: 'TPO_ADMIN',
  accountStatus: 'ACTIVE',
  email: 'tpo@mit.edu',
};

const studentActor: AuthActor = {
  userId: 'usr_stu_1',
  institutionId: 'inst_mit',
  role: 'STUDENT',
  accountStatus: 'ACTIVE',
  email: 'asha@mit.edu',
};

const pendingRecruiter: AuthActor = {
  userId: 'usr_rec_1',
  institutionId: 'inst_mit',
  role: 'RECRUITER',
  accountStatus: 'PENDING_APPROVAL',
  email: 'hr@acme.com',
};

describe('auth-context RBAC and institution isolation', () => {
  it('enforces ACTIVE account status', () => {
    expect(() => requireActiveAccount(tpoActor)).not.toThrow();
    expect(() => requireActiveAccount(pendingRecruiter)).toThrow(
      ForbiddenError,
    );
  });

  it('enforces backend role checks and blocks privilege escalation', () => {
    expect(() => requireRole(tpoActor, ['TPO_ADMIN'])).not.toThrow();
    expect(() => requireRole(studentActor, ['TPO_ADMIN'])).toThrow(
      ForbiddenError,
    );
    expect(() => requireRole(studentActor, ['TPO_ADMIN', 'RECRUITER'])).toThrow(
      ForbiddenError,
    );
  });

  it('enforces strict institution isolation', () => {
    expect(() =>
      requireInstitutionScope(studentActor, 'inst_mit'),
    ).not.toThrow();
    expect(() => requireInstitutionScope(studentActor, 'inst_other')).toThrow(
      ForbiddenError,
    );
  });

  it('prevents student IDOR while permitting same-institution TPO_ADMIN access', () => {
    expect(() =>
      requireSelfOrTpoAdmin(studentActor, 'usr_stu_1', 'inst_mit'),
    ).not.toThrow();
    expect(() =>
      requireSelfOrTpoAdmin(studentActor, 'usr_stu_2', 'inst_mit'),
    ).toThrow(ForbiddenError);
    expect(() =>
      requireSelfOrTpoAdmin(tpoActor, 'usr_stu_2', 'inst_mit'),
    ).not.toThrow();
    expect(() =>
      requireSelfOrTpoAdmin(tpoActor, 'usr_stu_2', 'inst_other'),
    ).toThrow(ForbiddenError);
  });
});
