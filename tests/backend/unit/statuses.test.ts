import { describe, expect, it } from 'vitest';
import {
  assertValidTransition,
  ACCOUNT_TRANSITIONS,
  APPLICATION_TRANSITIONS,
  DRIVE_TRANSITIONS,
  INTERVIEW_TRANSITIONS,
  OFFER_TRANSITIONS,
} from '../../../backend/src/domain/statuses.js';
import { ConflictError } from '../../../backend/src/shared/errors/app-error.js';

describe('centralized domain status transitions', () => {
  it('allows valid transitions across accounts, drives, applications, interviews, and offers', () => {
    expect(() =>
      assertValidTransition(
        ACCOUNT_TRANSITIONS,
        'PENDING_APPROVAL',
        'ACTIVE',
        'Account',
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(DRIVE_TRANSITIONS, 'DRAFT', 'OPEN', 'Drive'),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        APPLICATION_TRANSITIONS,
        'APPLIED',
        'SHORTLISTED',
        'Application',
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        APPLICATION_TRANSITIONS,
        'SHORTLISTED',
        'INTERVIEW_SCHEDULED',
        'Application',
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        INTERVIEW_TRANSITIONS,
        'SCHEDULED',
        'PASSED',
        'Interview',
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(OFFER_TRANSITIONS, 'ISSUED', 'ACCEPTED', 'Offer'),
    ).not.toThrow();
  });

  it('rejects illegal backward or terminal transitions with ConflictError', () => {
    expect(() =>
      assertValidTransition(
        APPLICATION_TRANSITIONS,
        'APPLIED',
        'OFFER_ISSUED',
        'Application',
      ),
    ).toThrow(ConflictError);
    expect(() =>
      assertValidTransition(
        APPLICATION_TRANSITIONS,
        'REJECTED',
        'SELECTED',
        'Application',
      ),
    ).toThrow(ConflictError);
    expect(() =>
      assertValidTransition(OFFER_TRANSITIONS, 'ACCEPTED', 'REVOKED', 'Offer'),
    ).toThrow(ConflictError);
    expect(() =>
      assertValidTransition(DRIVE_TRANSITIONS, 'COMPLETED', 'OPEN', 'Drive'),
    ).toThrow(ConflictError);
  });
});
