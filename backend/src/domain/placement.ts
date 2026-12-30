import type {
  ApplicationStatus,
  DriveStatus,
  InterviewOutcome,
  OfferStatus,
} from './statuses.js';

export const DEFAULT_DRIVE_PARTICIPATION_FEE_INR = 5000;

export interface DriveRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'DRIVE';
  institutionId: string;
  driveId: string;
  title: string;
  companyName: string;
  description: string;
  jobRole: string;
  location: string;
  packageLpa: number;
  minCgpa: number;
  allowedBranches: string[];
  graduationYears: number[];
  driveDate: string;
  applicationDeadline: string;
  status: DriveStatus;
  participationFeeInr?: number;
  isArchived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  createdBy: string;
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface DriveAssignmentRecord {
  PK: string;
  SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'DRIVE_ASSIGNMENT';
  institutionId: string;
  driveId: string;
  recruiterId: string;
  recruiterName: string;
  recruiterEmail: string;
  assignedBy: string;
  createdAt: string;
}

export interface ApplicationRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'APPLICATION';
  institutionId: string;
  applicationId: string;
  driveId: string;
  driveTitle: string;
  companyName: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentBranch?: string;
  studentCgpa?: number;
  graduationYear?: number;
  status: ApplicationStatus;
  resumeKey?: string;
  coverNote?: string;
  statusNotes?: string;
  withdrawnReason?: string;
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export type InterviewRoundType =
  'Aptitude' | 'Technical' | 'HR' | 'Managerial' | 'Other';

export interface InterviewRecord {
  PK: string;
  SK: string;
  entityType: 'INTERVIEW';
  institutionId: string;
  applicationId: string;
  driveId: string;
  studentId: string;
  interviewId: string;
  roundNumber: number;
  roundName: string;
  roundType?: InterviewRoundType;
  scheduledAt: string;
  endAt?: string;
  timezone?: string;
  mode: 'ONLINE' | 'IN_PERSON';
  locationOrLink: string;
  meetingUrl?: string;
  venue?: string;
  address?: string;
  instructions?: string;
  contactPerson?: string;
  contactEmail?: string;
  companyName?: string;
  driveTitle?: string;
  jobRole?: string;
  studentName?: string;
  studentEmail?: string;
  outcome: InterviewOutcome;
  feedback?: string;
  scheduledBy: string;
  evaluatedBy?: string;
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface OfferRecord {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  entityType: 'OFFER';
  institutionId: string;
  offerId: string;
  applicationId: string;
  driveId: string;
  studentId: string;
  companyName: string;
  roleTitle: string;
  ctcLpa: number;
  joiningDate: string;
  status: OfferStatus;
  issuedBy: string;
  issuedAt: string;
  respondedAt?: string;
  responseNote?: string;
  note?: string;
  version: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudentEligibilityProfile {
  branch?: string;
  cgpa?: number;
  graduationYear?: number;
}

export interface EligibilityEvaluation {
  eligible: boolean;
  reasons: string[];
}

export function evaluateStudentEligibility(
  drive: Pick<
    DriveRecord,
    | 'status'
    | 'applicationDeadline'
    | 'minCgpa'
    | 'allowedBranches'
    | 'graduationYears'
  >,
  student: StudentEligibilityProfile,
  nowIso: string = new Date().toISOString(),
): EligibilityEvaluation {
  const reasons: string[] = [];

  if (drive.status !== 'OPEN') {
    reasons.push(
      `Drive is currently ${drive.status} and not accepting applications`,
    );
  }

  const nowMs = new Date(nowIso).getTime();
  const deadlineMs = new Date(drive.applicationDeadline).getTime();
  if (Number.isNaN(deadlineMs) || nowMs > deadlineMs) {
    reasons.push('Application deadline has passed');
  }

  if (drive.minCgpa > 0) {
    if (typeof student.cgpa !== 'number') {
      reasons.push(
        `Student profile must include CGPA (minimum ${drive.minCgpa} required)`,
      );
    } else if (student.cgpa < drive.minCgpa) {
      reasons.push(
        `CGPA ${student.cgpa} is below minimum required ${drive.minCgpa}`,
      );
    }
  }

  if (drive.allowedBranches.length > 0) {
    const normalizedAllowed = new Set(
      drive.allowedBranches.map((b) => b.trim().toUpperCase()),
    );
    const studentBranch = student.branch?.trim().toUpperCase();
    if (!studentBranch) {
      reasons.push('Student profile must include branch');
    } else if (!normalizedAllowed.has(studentBranch)) {
      reasons.push(
        `Branch ${student.branch} is not in allowed branches (${drive.allowedBranches.join(', ')})`,
      );
    }
  }

  if (drive.graduationYears.length > 0) {
    if (typeof student.graduationYear !== 'number') {
      reasons.push('Student profile must include graduation year');
    } else if (!drive.graduationYears.includes(student.graduationYear)) {
      reasons.push(
        `Graduation year ${student.graduationYear} is not in allowed years (${drive.graduationYears.join(', ')})`,
      );
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}
