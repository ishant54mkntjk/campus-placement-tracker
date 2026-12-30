import { ApiClientError } from '@/features/auth/api';

export type DriveStatus =
  'DRAFT' | 'OPEN' | 'CLOSED' | 'COMPLETED' | 'CANCELLED';

export type ApplicationStatus =
  | 'APPLIED'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'SELECTED'
  | 'REJECTED'
  | 'OFFER_ISSUED'
  | 'WITHDRAWN';

export interface DriveItem {
  driveId: string;
  institutionId: string;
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
  hasApplied?: boolean;
  eligibility?: {
    eligible: boolean;
    reasons: string[];
  };
}

export interface ApplicationItem {
  applicationId: string;
  driveId: string;
  driveTitle: string;
  companyName: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentBranch?: string;
  studentCgpa?: number;
  status: ApplicationStatus;
  createdAt: string;
}

export type InterviewRoundType =
  'Aptitude' | 'Technical' | 'HR' | 'Managerial' | 'Other';

export type InterviewOutcome =
  'SCHEDULED' | 'PASSED' | 'FAILED' | 'CANCELLED' | 'NO_SHOW';

export interface InterviewItem {
  interviewId: string;
  applicationId: string;
  driveId: string;
  studentId: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface OfferItem {
  offerId: string;
  applicationId: string;
  driveId: string;
  companyName: string;
  roleTitle: string;
  ctcLpa: number;
  joiningDate: string;
  status: 'ISSUED' | 'ACCEPTED' | 'DECLINED' | 'REVOKED';
}

async function callProxy<T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
  },
): Promise<T> {
  const res = await fetch(`/api/proxy${path}`, {
    method: options.method,
    headers:
      options.body !== undefined
        ? { 'Content-Type': 'application/json' }
        : undefined,
    credentials: 'same-origin',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
      typeof json.message === 'string' ? json.message : 'Request failed',
    );
  }
  return json as T;
}

export function fetchDrives(params?: {
  status?: DriveStatus;
  company?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.company) qs.set('company', params.company);
  const query = qs.toString();
  return callProxy<{ items: DriveItem[]; nextCursor?: string }>(
    `/v1/drives${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}

export function createDrive(payload: {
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
  recruiterIds?: string[];
}) {
  return callProxy<{ drive: DriveItem }>('/v1/drives', {
    method: 'POST',
    body: payload,
  });
}

export function updateDriveStatus(driveId: string, status: DriveStatus) {
  return callProxy<{ drive: DriveItem }>(
    `/v1/drives/${encodeURIComponent(driveId)}/status`,
    { method: 'PATCH', body: { status } },
  );
}

export function deleteDrive(driveId: string) {
  return callProxy<{
    deleted: boolean;
    deletionMode: 'HARD_DELETE' | 'SOFT_DELETE';
    driveId: string;
  }>(`/v1/drives/${encodeURIComponent(driveId)}`, { method: 'DELETE' });
}

export function assignDriveRecruiters(driveId: string, recruiterIds: string[]) {
  return callProxy<{ recruiters: Array<{ recruiterId: string }> }>(
    `/v1/drives/${encodeURIComponent(driveId)}/recruiters`,
    { method: 'POST', body: { recruiterIds } },
  );
}

export function applyToDrive(driveId: string, coverNote?: string) {
  return callProxy<{ application: ApplicationItem }>(
    `/v1/drives/${encodeURIComponent(driveId)}/applications`,
    { method: 'POST', body: coverNote ? { coverNote } : {} },
  );
}

export function fetchMyApplications() {
  return callProxy<{ items: ApplicationItem[]; nextCursor?: string }>(
    '/v1/applications/me',
    { method: 'GET' },
  );
}

export function withdrawApplication(applicationId: string, reason?: string) {
  return callProxy<{ application: ApplicationItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/withdraw`,
    { method: 'PATCH', body: reason ? { reason } : {} },
  );
}

export function fetchDriveApplications(
  driveId: string,
  status?: ApplicationStatus,
) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return callProxy<{ items: ApplicationItem[]; nextCursor?: string }>(
    `/v1/drives/${encodeURIComponent(driveId)}/applications${qs}`,
    { method: 'GET' },
  );
}

export function updateApplicationStatus(
  applicationId: string,
  status: 'SHORTLISTED' | 'INTERVIEW_SCHEDULED' | 'SELECTED' | 'REJECTED',
  notes?: string,
) {
  return callProxy<{ application: ApplicationItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/status`,
    { method: 'PATCH', body: { status, ...(notes ? { notes } : {}) } },
  );
}

export function scheduleInterview(
  applicationId: string,
  payload: {
    roundNumber: number;
    roundName: string;
    roundType?: InterviewRoundType;
    scheduledAt: string;
    endAt?: string;
    timezone?: string;
    mode: 'ONLINE' | 'IN_PERSON';
    locationOrLink?: string;
    meetingUrl?: string;
    venue?: string;
    address?: string;
    instructions?: string;
    contactPerson?: string;
    contactEmail?: string;
  },
) {
  return callProxy<{ interview: InterviewItem; application: ApplicationItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/interviews`,
    { method: 'POST', body: payload },
  );
}

export function fetchInterviews(params?: {
  driveId?: string;
  outcome?: InterviewOutcome;
}) {
  const qs = new URLSearchParams();
  if (params?.driveId) qs.set('driveId', params.driveId);
  if (params?.outcome) qs.set('outcome', params.outcome);
  const queryStr = qs.toString();
  return callProxy<{ items: InterviewItem[] }>(
    `/v1/interviews${queryStr ? `?${queryStr}` : ''}`,
    { method: 'GET' },
  );
}

export function fetchApplicationInterviews(applicationId: string) {
  return callProxy<{ items: InterviewItem[] }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/interviews`,
    { method: 'GET' },
  );
}

export function rescheduleInterview(
  applicationId: string,
  roundNumber: number,
  interviewId: string,
  payload: {
    roundName?: string;
    roundType?: InterviewRoundType;
    scheduledAt?: string;
    endAt?: string;
    timezone?: string;
    mode?: 'ONLINE' | 'IN_PERSON';
    locationOrLink?: string;
    meetingUrl?: string;
    venue?: string;
    address?: string;
    instructions?: string;
    contactPerson?: string;
    contactEmail?: string;
    outcome?: InterviewOutcome;
  },
) {
  return callProxy<{ interview: InterviewItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/interviews/${roundNumber}/${encodeURIComponent(interviewId)}`,
    { method: 'PUT', body: payload },
  );
}

export function issueOffer(
  applicationId: string,
  payload: { roleTitle: string; ctcLpa: number; joiningDate: string },
) {
  return callProxy<{ offer: OfferItem; application: ApplicationItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/offer`,
    { method: 'POST', body: payload },
  );
}

export function fetchMyOffers() {
  return callProxy<{ items: OfferItem[]; nextCursor?: string }>(
    '/v1/offers/me',
    { method: 'GET' },
  );
}

export function respondToOffer(
  applicationId: string,
  status: 'ACCEPTED' | 'DECLINED',
) {
  return callProxy<{ offer: OfferItem }>(
    `/v1/offers/${encodeURIComponent(applicationId)}/respond`,
    { method: 'PATCH', body: { status } },
  );
}
