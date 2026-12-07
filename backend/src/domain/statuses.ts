import { ConflictError } from '../shared/errors/app-error.js';

export const ACCOUNT_STATUSES = [
  'PENDING_APPROVAL',
  'ACTIVE',
  'DISABLED',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const DRIVE_STATUSES = [
  'DRAFT',
  'OPEN',
  'CLOSED',
  'COMPLETED',
  'CANCELLED',
] as const;
export type DriveStatus = (typeof DRIVE_STATUSES)[number];

export const APPLICATION_STATUSES = [
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'SELECTED',
  'REJECTED',
  'OFFER_ISSUED',
  'WITHDRAWN',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const INTERVIEW_OUTCOMES = [
  'SCHEDULED',
  'PASSED',
  'FAILED',
  'CANCELLED',
  'NO_SHOW',
] as const;
export type InterviewOutcome = (typeof INTERVIEW_OUTCOMES)[number];

export const OFFER_STATUSES = [
  'ISSUED',
  'ACCEPTED',
  'DECLINED',
  'REVOKED',
] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ACCOUNT_TRANSITIONS: Readonly<
  Record<AccountStatus, readonly AccountStatus[]>
> = {
  PENDING_APPROVAL: ['ACTIVE', 'DISABLED'],
  ACTIVE: ['DISABLED'],
  DISABLED: ['ACTIVE'],
};

export const DRIVE_TRANSITIONS: Readonly<
  Record<DriveStatus, readonly DriveStatus[]>
> = {
  DRAFT: ['OPEN', 'CANCELLED'],
  OPEN: ['CLOSED', 'CANCELLED'],
  CLOSED: ['OPEN', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const APPLICATION_TRANSITIONS: Readonly<
  Record<ApplicationStatus, readonly ApplicationStatus[]>
> = {
  APPLIED: ['SHORTLISTED', 'REJECTED', 'WITHDRAWN'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'WITHDRAWN'],
  INTERVIEW_SCHEDULED: [
    'INTERVIEW_SCHEDULED',
    'SELECTED',
    'REJECTED',
    'WITHDRAWN',
  ],
  SELECTED: ['OFFER_ISSUED', 'REJECTED'],
  REJECTED: [],
  OFFER_ISSUED: [],
  WITHDRAWN: [],
};

export const INTERVIEW_TRANSITIONS: Readonly<
  Record<InterviewOutcome, readonly InterviewOutcome[]>
> = {
  SCHEDULED: ['PASSED', 'FAILED', 'CANCELLED', 'NO_SHOW'],
  PASSED: [],
  FAILED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export const OFFER_TRANSITIONS: Readonly<
  Record<OfferStatus, readonly OfferStatus[]>
> = {
  ISSUED: ['ACCEPTED', 'DECLINED', 'REVOKED'],
  ACCEPTED: [],
  DECLINED: [],
  REVOKED: [],
};

export const PAYMENT_TRANSITIONS: Readonly<
  Record<PaymentStatus, readonly PaymentStatus[]>
> = {
  PENDING: ['SUCCEEDED', 'FAILED'],
  SUCCEEDED: ['REFUNDED'],
  FAILED: [],
  REFUNDED: [],
};

/**
 * Validates that a status change follows the centralized transition table.
 * Throws ConflictError (409) when an illegal transition is attempted.
 */
export function assertValidTransition<T extends string>(
  transitions: Readonly<Record<T, readonly T[]>>,
  from: T,
  to: T,
  entityLabel: string,
): void {
  const allowed = transitions[from];
  if (!allowed.includes(to)) {
    throw new ConflictError(
      `Illegal ${entityLabel} status transition from ${from} to ${to}`,
    );
  }
}
