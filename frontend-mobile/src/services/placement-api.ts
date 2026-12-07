import { MobileApiError } from '@/services/auth-api';
import { loadMobileSessionTokens } from '@/services/secure-session';
import { parseMobileEnv } from '@/utils/env';

export interface MobileDriveItem {
  driveId: string;
  title: string;
  companyName: string;
  jobRole: string;
  location: string;
  packageLpa: number;
  minCgpa: number;
  status: 'DRAFT' | 'OPEN' | 'CLOSED' | 'COMPLETED' | 'CANCELLED';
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
  studentName: string;
  studentEmail: string;
  status:
    | 'APPLIED'
    | 'SHORTLISTED'
    | 'INTERVIEW_SCHEDULED'
    | 'SELECTED'
    | 'REJECTED'
    | 'OFFER_ISSUED'
    | 'WITHDRAWN';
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

function getApiBaseUrl(): string {
  const env = parseMobileEnv();
  if (!env.EXPO_PUBLIC_API_BASE_URL) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL is not configured');
  }
  return env.EXPO_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
}

async function callAuthedPlacementApi<T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
    idempotencyKey?: string;
  },
): Promise<T> {
  const tokens = await loadMobileSessionTokens();
  if (!tokens?.accessToken) {
    throw new MobileApiError(401, 'UNAUTHORIZED', 'Not authenticated');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${tokens.accessToken}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new MobileApiError(
      res.status,
      typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
      typeof json.message === 'string' ? json.message : 'Request failed',
    );
  }
  return json as T;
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
