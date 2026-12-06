import { describe, expect, it } from 'vitest';
import {
  evaluateStudentEligibility,
  type DriveRecord,
} from '../../../backend/src/domain/placement.js';
import {
  APPLICATION_TRANSITIONS,
  DRIVE_TRANSITIONS,
  INTERVIEW_TRANSITIONS,
  OFFER_TRANSITIONS,
  assertValidTransition,
} from '../../../backend/src/domain/statuses.js';
import { ConflictError } from '../../../backend/src/shared/errors/app-error.js';
import {
  applyToDriveSchema,
  evaluateInterviewSchema,
  issueOfferSchema,
  respondOfferSchema,
  scheduleInterviewSchema,
  updateApplicationStatusSchema,
  withdrawApplicationSchema,
} from '../../../backend/src/validators/applications.js';
import {
  createDriveSchema,
  listDrivesQuerySchema,
  updateDriveSchema,
  updateDriveStatusSchema,
} from '../../../backend/src/validators/drives.js';

const openDriveSample: Pick<
  DriveRecord,
  | 'status'
  | 'applicationDeadline'
  | 'minCgpa'
  | 'allowedBranches'
  | 'graduationYears'
> = {
  status: 'OPEN',
  applicationDeadline: '2027-01-15T23:59:59Z',
  minCgpa: 7.5,
  allowedBranches: ['CSE', 'IT'],
  graduationYears: [2027],
};

describe('Placement domain eligibility & state transitions', () => {
  it('approves an eligible student across CGPA, branch, graduationYear, and deadline', () => {
    const result = evaluateStudentEligibility(
      openDriveSample,
      { branch: 'cse', cgpa: 7.5, graduationYear: 2027 },
      '2027-01-10T10:00:00Z',
    );
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it('collects clear reasons when CGPA, branch, year, status, or deadline fail', () => {
    const result = evaluateStudentEligibility(
      { ...openDriveSample, status: 'CLOSED' },
      { branch: 'MECH', cgpa: 6.9, graduationYear: 2026 },
      '2027-02-01T00:00:00Z',
    );
    expect(result.eligible).toBe(false);
    expect(result.reasons.length).toBe(5);
    expect(result.reasons.some((r) => r.includes('CLOSED'))).toBe(true);
    expect(result.reasons.some((r) => r.includes('deadline'))).toBe(true);
    expect(result.reasons.some((r) => r.includes('CGPA'))).toBe(true);
    expect(result.reasons.some((r) => r.includes('Branch'))).toBe(true);
    expect(result.reasons.some((r) => r.includes('Graduation year'))).toBe(
      true,
    );
  });

  it('rejects missing student academic attributes when drive specifies criteria', () => {
    const result = evaluateStudentEligibility(
      openDriveSample,
      {},
      '2027-01-05T00:00:00Z',
    );
    expect(result.eligible).toBe(false);
    expect(result.reasons).toHaveLength(3);
  });

  it('enforces valid and illegal transitions across Drive, Application, Interview, and Offer tables', () => {
    expect(() =>
      assertValidTransition(DRIVE_TRANSITIONS, 'DRAFT', 'OPEN', 'Drive'),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(DRIVE_TRANSITIONS, 'DRAFT', 'COMPLETED', 'Drive'),
    ).toThrow(ConflictError);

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
        'REJECTED',
        'SHORTLISTED',
        'Application',
      ),
    ).toThrow(ConflictError);
    expect(() =>
      assertValidTransition(
        APPLICATION_TRANSITIONS,
        'OFFER_ISSUED',
        'WITHDRAWN',
        'Application',
      ),
    ).toThrow(ConflictError);

    expect(() =>
      assertValidTransition(
        INTERVIEW_TRANSITIONS,
        'SCHEDULED',
        'PASSED',
        'Interview',
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        INTERVIEW_TRANSITIONS,
        'FAILED',
        'PASSED',
        'Interview',
      ),
    ).toThrow(ConflictError);

    expect(() =>
      assertValidTransition(OFFER_TRANSITIONS, 'ISSUED', 'ACCEPTED', 'Offer'),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(OFFER_TRANSITIONS, 'DECLINED', 'ACCEPTED', 'Offer'),
    ).toThrow(ConflictError);
  });
});

describe('Placement Zod validators security and strictness', () => {
  it('validates createDriveSchema and rejects deadline after driveDate or HTML/hash characters', () => {
    const valid = createDriveSchema.safeParse({
      title: 'Backend Engineer 2027',
      companyName: 'Acme Corp',
      description: 'Full-stack and backend campus hiring drive for 2027 batch.',
      jobRole: 'SDE 1',
      location: 'Bengaluru',
      packageLpa: 18.5,
      minCgpa: 7.5,
      allowedBranches: ['CSE', 'ECE'],
      graduationYears: [2027],
      driveDate: '2027-02-15T09:00:00Z',
      applicationDeadline: '2027-02-10T23:59:59Z',
    });
    expect(valid.success).toBe(true);

    const lateDeadline = createDriveSchema.safeParse({
      title: 'Backend Engineer 2027',
      companyName: 'Acme Corp',
      description: 'Full-stack and backend campus hiring drive for 2027 batch.',
      jobRole: 'SDE 1',
      location: 'Bengaluru',
      packageLpa: 18.5,
      driveDate: '2027-02-10T09:00:00Z',
      applicationDeadline: '2027-02-15T23:59:59Z',
    });
    expect(lateDeadline.success).toBe(false);

    const xss = createDriveSchema.safeParse({
      title: '<script>alert(1)</script>',
      companyName: 'Acme#Corp',
      description: 'Valid long description for placement drive verification.',
      jobRole: 'SDE',
      location: 'Remote',
      packageLpa: 12,
      driveDate: '2027-02-15T09:00:00Z',
      applicationDeadline: '2027-02-10T23:59:59Z',
    });
    expect(xss.success).toBe(false);
  });

  it('rejects conflicting GSI filter combinations on listDrivesQuerySchema and empty updateDriveSchema', () => {
    expect(
      listDrivesQuerySchema.safeParse({ company: 'Acme', status: 'OPEN' })
        .success,
    ).toBe(false);
    expect(
      listDrivesQuerySchema.safeParse({ dateFrom: '2027-01-01T00:00:00Z' })
        .success,
    ).toBe(false);
    expect(
      listDrivesQuerySchema.safeParse({
        status: 'OPEN',
        dateFrom: '2027-01-01T00:00:00Z',
        dateTo: '2027-02-01T00:00:00Z',
      }).success,
    ).toBe(true);

    expect(updateDriveSchema.safeParse({}).success).toBe(false);
    expect(
      updateDriveStatusSchema.safeParse({ status: 'OPEN', extraField: true })
        .success,
    ).toBe(false);
  });

  it('validates application, interview, and offer payloads strictly', () => {
    expect(
      applyToDriveSchema.safeParse({
        resumeKey: 'institutions/inst1/users/stu1/resume/cv.pdf',
        coverNote: 'Strong distributed systems projects.',
      }).success,
    ).toBe(true);

    expect(
      applyToDriveSchema.safeParse({
        resumeKey: '../../etc/passwd',
      }).success,
    ).toBe(false);

    expect(
      withdrawApplicationSchema.safeParse({ reason: 'Accepted another offer' })
        .success,
    ).toBe(true);

    expect(
      updateApplicationStatusSchema.safeParse({
        status: 'OFFER_ISSUED',
      }).success,
    ).toBe(false);

    expect(
      scheduleInterviewSchema.safeParse({
        roundNumber: 1,
        roundName: 'Technical Round 1',
        scheduledAt: '2027-02-20T10:30:00Z',
        mode: 'ONLINE',
        locationOrLink: 'https://meet.example.com/room-101',
      }).success,
    ).toBe(true);

    expect(
      evaluateInterviewSchema.safeParse({
        outcome: 'PASSED',
        feedback: 'Solid fundamentals',
      }).success,
    ).toBe(true);

    expect(
      issueOfferSchema.safeParse({
        roleTitle: 'SDE 1',
        ctcLpa: 18.5,
        joiningDate: '2027-07-01',
      }).success,
    ).toBe(true);

    expect(
      respondOfferSchema.safeParse({
        status: 'ACCEPTED',
        responseNote: 'Excited to join',
      }).success,
    ).toBe(true);
  });
});
