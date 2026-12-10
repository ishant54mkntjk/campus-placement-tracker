import { callAuthedMobileApi } from './api-client';

export type MobileDriveStatus =
  'DRAFT' | 'OPEN' | 'CLOSED' | 'COMPLETED' | 'CANCELLED';

export type MobileApplicationStatus =
  | 'APPLIED'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'SELECTED'
  | 'REJECTED'
  | 'OFFER_ISSUED'
  | 'WITHDRAWN';

export interface MobileDriveItem {
  driveId: string;
  institutionId?: string;
  title: string;
  companyName: string;
  description?: string;
  jobRole: string;
  location: string;
  packageLpa: number;
  minCgpa: number;
  allowedBranches?: string[];
  graduationYears?: number[];
  driveDate?: string;
  applicationDeadline?: string;
  participationFeeInr?: number;
  status: MobileDriveStatus;
  hasApplied?: boolean;
  eligibility?: {
    eligible: boolean;
    reasons: string[];
  };
}

export interface MobileApplicationItem {
  applicationId: string;
  driveId: string;
  driveTitle: string;
  companyName: string;
  studentId?: string;
  studentName: string;
  studentEmail: string;
  studentBranch?: string;
  studentCgpa?: number;
  status: MobileApplicationStatus;
  createdAt?: string;
}

export interface MobileOfferItem {
  offerId: string;
  applicationId: string;
  companyName: string;
  roleTitle: string;
  ctcLpa: number;
  joiningDate: string;
  status: 'ISSUED' | 'ACCEPTED' | 'DECLINED' | 'REVOKED';
}

function callAuthedPlacementApi<T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    idempotencyKey?: string;
  },
): Promise<T> {
  return callAuthedMobileApi<T>(path, options);
}

export function fetchMobileDrives() {
  return callAuthedPlacementApi<{ items: MobileDriveItem[] }>('/v1/drives', {
    method: 'GET',
  });
}

export function updateMobileDriveStatus(
  driveId: string,
  status: MobileDriveItem['status'],
) {
  return callAuthedPlacementApi<{ drive: MobileDriveItem }>(
    `/v1/drives/${encodeURIComponent(driveId)}/status`,
    { method: 'PATCH', body: { status } },
  );
}

export function applyToMobileDrive(
  driveId: string,
  coverNote?: string,
  idempotencyKey?: string,
) {
  return callAuthedPlacementApi<{ application: MobileApplicationItem }>(
    `/v1/drives/${encodeURIComponent(driveId)}/applications`,
    {
      method: 'POST',
      body: coverNote ? { coverNote } : {},
      idempotencyKey,
    },
  );
}

export function fetchMobileMyApplications() {
  return callAuthedPlacementApi<{ items: MobileApplicationItem[] }>(
    '/v1/applications/me',
    { method: 'GET' },
  );
}

export function withdrawMobileApplication(
  applicationId: string,
  idempotencyKey?: string,
) {
  return callAuthedPlacementApi<{ application: MobileApplicationItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/withdraw`,
    { method: 'PATCH', body: {}, idempotencyKey },
  );
}

export function fetchMobileDriveApplications(driveId: string) {
  return callAuthedPlacementApi<{ items: MobileApplicationItem[] }>(
    `/v1/drives/${encodeURIComponent(driveId)}/applications`,
    { method: 'GET' },
  );
}

export function updateMobileApplicationStatus(
  applicationId: string,
  status: 'SHORTLISTED' | 'SELECTED' | 'REJECTED',
) {
  return callAuthedPlacementApi<{ application: MobileApplicationItem }>(
    `/v1/applications/${encodeURIComponent(applicationId)}/status`,
    { method: 'PATCH', body: { status } },
  );
}

export function createMobileDrive(input: {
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
}) {
  return callAuthedPlacementApi<{ drive: MobileDriveItem }>('/v1/drives', {
    method: 'POST',
    body: input,
  });
}

export function assignMobileDriveRecruiters(
  driveId: string,
  recruiterIds: string[],
) {
  return callAuthedPlacementApi<{ assigned: string[]; driveId: string }>(
    `/v1/drives/${encodeURIComponent(driveId)}/recruiters`,
    { method: 'POST', body: { recruiterIds } },
  );
}

export function deleteMobileDrive(driveId: string) {
  return callAuthedPlacementApi<{
    action: 'DELETED' | 'ARCHIVED';
    driveId: string;
    drive?: MobileDriveItem;
  }>(`/v1/drives/${encodeURIComponent(driveId)}`, { method: 'DELETE' });
}

export function scheduleMobileInterview(
  applicationId: string,
  input: {
    roundNumber: number;
    roundName: string;
    scheduledAt: string;
    mode: 'ONLINE' | 'OFFLINE';
    locationOrLink: string;
  },
) {
  return callAuthedPlacementApi<{
    interview: Record<string, unknown>;
    application: MobileApplicationItem;
  }>(`/v1/applications/${encodeURIComponent(applicationId)}/interviews`, {
    method: 'POST',
    body: input,
  });
}

export function issueMobileOffer(
  applicationId: string,
  input: {
    roleTitle: string;
    ctcLpa: number;
    joiningDate: string;
    notes?: string;
  },
) {
  return callAuthedPlacementApi<{
    offer: MobileOfferItem;
    application: MobileApplicationItem;
  }>(`/v1/applications/${encodeURIComponent(applicationId)}/offer`, {
    method: 'POST',
    body: input,
  });
}

export function fetchMobileMyOffers() {
  return callAuthedPlacementApi<{ items: MobileOfferItem[] }>('/v1/offers/me', {
    method: 'GET',
  });
}

export function respondToMobileOffer(
  applicationId: string,
  status: 'ACCEPTED' | 'DECLINED',
) {
  return callAuthedPlacementApi<{ offer: MobileOfferItem }>(
    `/v1/offers/${encodeURIComponent(applicationId)}/respond`,
    { method: 'PATCH', body: { status } },
  );
}
