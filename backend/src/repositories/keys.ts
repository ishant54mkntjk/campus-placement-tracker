import type {
  AccountStatus,
  ApplicationStatus,
  DriveStatus,
} from '../domain/statuses.js';
import { ValidationError } from '../shared/errors/app-error.js';
import type { UserRole } from '../types/roles.js';

export interface BaseKeyPair {
  PK: string;
  SK: string;
}

export interface Gsi1KeyPair {
  GSI1PK: string;
  GSI1SK: string;
}

export interface Gsi2KeyPair {
  GSI2PK: string;
  GSI2SK: string;
}

function assertKeyPart(field: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ValidationError(`Key component "${field}" cannot be empty`);
  }
  if (trimmed.includes('#')) {
    throw new ValidationError(
      `Key component "${field}" cannot contain delimiter "#"`,
    );
  }
  return trimmed;
}

export function normalizeEmail(email: string): string {
  return assertKeyPart('email', email).toLowerCase();
}

export function normalizeSearchText(text: string): string {
  return assertKeyPart('searchText', text).toLowerCase().replace(/\s+/g, ' ');
}

export function institutionKeys(institutionId: string): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  return {
    PK: `INST#${inst}`,
    SK: 'METADATA',
  };
}

export function emailLockKeys(email: string): BaseKeyPair {
  return {
    PK: `EMAIL#${normalizeEmail(email)}`,
    SK: 'LOCK',
  };
}

export function userKeys(userId: string): BaseKeyPair {
  const id = assertKeyPart('userId', userId);
  return {
    PK: `USER#${id}`,
    SK: 'PROFILE',
  };
}

export function userGsiKeys(input: {
  institutionId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
}): Gsi1KeyPair & Gsi2KeyPair {
  const inst = assertKeyPart('institutionId', input.institutionId);
  const uid = assertKeyPart('userId', input.userId);
  const nameLower = normalizeSearchText(input.fullName);

  return {
    GSI1PK: `INST#${inst}#USERS#NAME`,
    GSI1SK: `NAME#${nameLower}#USER#${uid}`,
    GSI2PK: `INST#${inst}#USERS`,
    GSI2SK: `ROLE#${input.role}#STATUS#${input.accountStatus}#USER#${uid}`,
  };
}

export function driveKeys(institutionId: string, driveId: string): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const drv = assertKeyPart('driveId', driveId);
  return {
    PK: `INST#${inst}#DRIVE#${drv}`,
    SK: 'METADATA',
  };
}

export function driveGsiKeys(input: {
  institutionId: string;
  driveId: string;
  status: DriveStatus;
  driveDateIso: string;
  companyName: string;
}): Gsi1KeyPair & Gsi2KeyPair {
  const inst = assertKeyPart('institutionId', input.institutionId);
  const drv = assertKeyPart('driveId', input.driveId);
  const dateIso = assertKeyPart('driveDateIso', input.driveDateIso);
  const companyLower = normalizeSearchText(input.companyName);

  return {
    GSI1PK: `INST#${inst}#DRIVES`,
    GSI1SK: `STATUS#${input.status}#DATE#${dateIso}#DRIVE#${drv}`,
    GSI2PK: `INST#${inst}#DRIVES#COMPANY`,
    GSI2SK: `COMPANY#${companyLower}#DRIVE#${drv}`,
  };
}

export function driveAssignmentKeys(
  institutionId: string,
  driveId: string,
  recruiterId: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const drv = assertKeyPart('driveId', driveId);
  const rec = assertKeyPart('recruiterId', recruiterId);
  return {
    PK: `INST#${inst}#DRIVE#${drv}`,
    SK: `RECRUITER#${rec}`,
  };
}

export function driveAssignmentGsi2Keys(input: {
  institutionId: string;
  driveId: string;
  recruiterId: string;
  driveDateIso: string;
}): Gsi2KeyPair {
  const inst = assertKeyPart('institutionId', input.institutionId);
  const drv = assertKeyPart('driveId', input.driveId);
  const rec = assertKeyPart('recruiterId', input.recruiterId);
  const dateIso = assertKeyPart('driveDateIso', input.driveDateIso);

  return {
    GSI2PK: `INST#${inst}#RECRUITER#${rec}#DRIVES`,
    GSI2SK: `DATE#${dateIso}#DRIVE#${drv}`,
  };
}

export function applicationKeys(
  institutionId: string,
  applicationId: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const app = assertKeyPart('applicationId', applicationId);
  return {
    PK: `INST#${inst}#APP#${app}`,
    SK: 'METADATA',
  };
}

export function applicantGuardKeys(
  institutionId: string,
  driveId: string,
  studentId: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const drv = assertKeyPart('driveId', driveId);
  const stu = assertKeyPart('studentId', studentId);
  return {
    PK: `INST#${inst}#DRIVE#${drv}`,
    SK: `APPLICANT#${stu}`,
  };
}

export function applicationGsiKeys(input: {
  institutionId: string;
  applicationId: string;
  driveId: string;
  studentId: string;
  status: ApplicationStatus;
  createdAtIso: string;
}): Gsi1KeyPair & Gsi2KeyPair {
  const inst = assertKeyPart('institutionId', input.institutionId);
  const app = assertKeyPart('applicationId', input.applicationId);
  const drv = assertKeyPart('driveId', input.driveId);
  const stu = assertKeyPart('studentId', input.studentId);
  const createdAt = assertKeyPart('createdAtIso', input.createdAtIso);

  return {
    GSI1PK: `INST#${inst}#STUDENT#${stu}#APPS`,
    GSI1SK: `STATUS#${input.status}#CREATED#${createdAt}#APP#${app}`,
    GSI2PK: `INST#${inst}#DRIVE#${drv}#APPS`,
    GSI2SK: `STATUS#${input.status}#CREATED#${createdAt}#APP#${app}`,
  };
}

export function interviewKeys(
  institutionId: string,
  applicationId: string,
  roundNumber: number,
  interviewId: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const app = assertKeyPart('applicationId', applicationId);
  const id = assertKeyPart('interviewId', interviewId);
  if (!Number.isInteger(roundNumber) || roundNumber < 1 || roundNumber > 999) {
    throw new ValidationError(
      'roundNumber must be an integer between 1 and 999',
    );
  }
  const paddedRound = String(roundNumber).padStart(3, '0');
  return {
    PK: `INST#${inst}#APP#${app}`,
    SK: `INTERVIEW#${paddedRound}#${id}`,
  };
}

export function offerKeys(
  institutionId: string,
  applicationId: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const app = assertKeyPart('applicationId', applicationId);
  return {
    PK: `INST#${inst}#APP#${app}`,
    SK: 'OFFER',
  };
}

export function offerGsi1Keys(input: {
  institutionId: string;
  studentId: string;
  issuedAtIso: string;
  offerId: string;
}): Gsi1KeyPair {
  const inst = assertKeyPart('institutionId', input.institutionId);
  const stu = assertKeyPart('studentId', input.studentId);
  const issuedAt = assertKeyPart('issuedAtIso', input.issuedAtIso);
  const off = assertKeyPart('offerId', input.offerId);

  return {
    GSI1PK: `INST#${inst}#STUDENT#${stu}#OFFERS`,
    GSI1SK: `ISSUED#${issuedAt}#OFFER#${off}`,
  };
}

export function notificationPartitionKey(
  institutionId: string,
  userId: string,
): string {
  const inst = assertKeyPart('institutionId', institutionId);
  const uid = assertKeyPart('userId', userId);
  return `INST#${inst}#USER#${uid}#NOTIFS`;
}

export function notificationFeedKeys(
  institutionId: string,
  userId: string,
  createdAtIso: string,
  notificationId: string,
): BaseKeyPair {
  const createdAt = assertKeyPart('createdAtIso', createdAtIso);
  const id = assertKeyPart('notificationId', notificationId);
  return {
    PK: notificationPartitionKey(institutionId, userId),
    SK: `TIME#${createdAt}#NOTIF#${id}`,
  };
}

export function notificationUnreadKeys(
  institutionId: string,
  userId: string,
  createdAtIso: string,
  notificationId: string,
): BaseKeyPair {
  const createdAt = assertKeyPart('createdAtIso', createdAtIso);
  const id = assertKeyPart('notificationId', notificationId);
  return {
    PK: notificationPartitionKey(institutionId, userId),
    SK: `UNREAD#${createdAt}#NOTIF#${id}`,
  };
}

export function auditKeys(
  institutionId: string,
  entityType: string,
  entityId: string,
  createdAtIso: string,
  auditId: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const type = assertKeyPart('entityType', entityType);
  const entId = assertKeyPart('entityId', entityId);
  const createdAt = assertKeyPart('createdAtIso', createdAtIso);
  const aud = assertKeyPart('auditId', auditId);

  return {
    PK: `INST#${inst}#AUDIT#${type}#${entId}`,
    SK: `TIME#${createdAt}#AUDIT#${aud}`,
  };
}

export function auditActorGsi1Keys(
  institutionId: string,
  actorId: string,
  createdAtIso: string,
  auditId: string,
): Gsi1KeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const actor = assertKeyPart('actorId', actorId);
  const createdAt = assertKeyPart('createdAtIso', createdAtIso);
  const aud = assertKeyPart('auditId', auditId);

  return {
    GSI1PK: `INST#${inst}#ACTOR#${actor}#AUDIT`,
    GSI1SK: `TIME#${createdAt}#AUDIT#${aud}`,
  };
}

export function auditInstitutionGsi2Keys(
  institutionId: string,
  createdAtIso: string,
  auditId: string,
  shard?: number,
): Gsi2KeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const createdAt = assertKeyPart('createdAtIso', createdAtIso);
  const aud = assertKeyPart('auditId', auditId);

  const gsi2Pk =
    shard === undefined
      ? `INST#${inst}#AUDIT`
      : `INST#${inst}#AUDIT#S#${shard}`;

  return {
    GSI2PK: gsi2Pk,
    GSI2SK: `TIME#${createdAt}#AUDIT#${aud}`,
  };
}

export function wsConnectionKeys(connectionId: string): BaseKeyPair {
  const conn = assertKeyPart('connectionId', connectionId);
  return {
    PK: `WSCONN#${conn}`,
    SK: 'METADATA',
  };
}

export function wsConnectionGsi1Keys(
  institutionId: string,
  userId: string,
  connectionId: string,
): Gsi1KeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  const uid = assertKeyPart('userId', userId);
  const conn = assertKeyPart('connectionId', connectionId);

  return {
    GSI1PK: `INST#${inst}#USER#${uid}#WSCONNS`,
    GSI1SK: `CONN#${conn}`,
  };
}

export function rateLimitKeys(
  scope: string,
  actorKey: string,
  windowEpoch: number,
): BaseKeyPair {
  const sc = assertKeyPart('scope', scope);
  const actor = assertKeyPart('actorKey', actorKey);
  return {
    PK: `RATELIMIT#${sc}#${actor}`,
    SK: `WINDOW#${windowEpoch}`,
  };
}

export function idempotencyKeys(
  scope: string,
  actorId: string,
  idempotencyKey: string,
): BaseKeyPair {
  const sc = assertKeyPart('scope', scope);
  const actor = assertKeyPart('actorId', actorId);
  const key = assertKeyPart('idempotencyKey', idempotencyKey);
  return {
    PK: `IDEMP#${sc}#${actor}#${key}`,
    SK: 'RECORD',
  };
}

export function statsDrivesKeys(institutionId: string): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  return {
    PK: `INST#${inst}#STATS`,
    SK: 'DRIVES',
  };
}

export function statsAppsKeys(institutionId: string): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  return {
    PK: `INST#${inst}#STATS`,
    SK: 'APPS',
  };
}

export function statsDailyKeys(
  institutionId: string,
  dateYmd: string,
): BaseKeyPair {
  const inst = assertKeyPart('institutionId', institutionId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
    throw new ValidationError('dateYmd must match YYYY-MM-DD');
  }
  return {
    PK: `INST#${inst}#STATS#DAILY`,
    SK: `DAY#${dateYmd}`,
  };
}
