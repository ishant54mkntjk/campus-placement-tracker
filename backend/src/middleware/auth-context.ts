import type { AccountStatus } from '../domain/statuses.js';
import { ForbiddenError } from '../shared/errors/app-error.js';
import type { UserRole } from '../types/roles.js';

export interface AuthActor {
  userId: string;
  institutionId: string;
  role: UserRole;
  accountStatus: AccountStatus;
  email: string;
}

export function requireActiveAccount(actor: AuthActor): void {
  if (actor.accountStatus !== 'ACTIVE') {
    throw new ForbiddenError('Account is not active');
  }
}

export function requireRole(
  actor: AuthActor,
  allowedRoles: readonly UserRole[],
): void {
  requireActiveAccount(actor);
  if (!allowedRoles.includes(actor.role)) {
    throw new ForbiddenError('Insufficient role permissions');
  }
}

export function requireInstitutionScope(
  actor: AuthActor,
  targetInstitutionId: string,
): void {
  requireActiveAccount(actor);
  if (actor.institutionId !== targetInstitutionId) {
    throw new ForbiddenError('Cross-institution access is forbidden');
  }
}

export function requireSelfOrTpoAdmin(
  actor: AuthActor,
  targetUserId: string,
  targetInstitutionId: string,
): void {
  requireInstitutionScope(actor, targetInstitutionId);
  if (actor.role === 'TPO_ADMIN') {
    return;
  }
  if (actor.userId !== targetUserId) {
    throw new ForbiddenError('Cannot access another user resource');
  }
}
