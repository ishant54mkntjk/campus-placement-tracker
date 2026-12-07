import { MobileApiError } from '@/services/auth-api';
import { loadMobileSessionTokens } from '@/services/secure-session';
import { parseMobileEnv } from '@/utils/env';

export interface MobileUploadItem {
  uploadId: string;
  category: 'resumes' | 'offers' | 'documents';
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING' | 'COMPLETED';
  createdAt: string;
}

function getApiBaseUrl(): string {
  const env = parseMobileEnv();
  if (!env.EXPO_PUBLIC_API_BASE_URL) {
    throw new MobileApiError(
      0,
      'CONFIG_ERROR',
      'EXPO_PUBLIC_API_BASE_URL is not configured.',
    );
  }
  return env.EXPO_PUBLIC_API_BASE_URL.replace(/\/$/, '');
}

async function authorizedUploadFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const tokens = await loadMobileSessionTokens();
  if (!tokens?.accessToken) {
    throw new MobileApiError(401, 'UNAUTHORIZED', 'Not signed in.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${tokens.accessToken}`);

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers,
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

export function fetchMobileMyUploads() {
  return authorizedUploadFetch<{ items: MobileUploadItem[] }>('/v1/uploads/me');
}

export function fetchMobileDownloadUrl(uploadId: string) {
  return authorizedUploadFetch<{
    uploadId: string;
    fileName: string;
    downloadUrl: string;
    expiresInSeconds: number;
  }>(`/v1/uploads/${encodeURIComponent(uploadId)}/download`);
}

export function deleteMobileUpload(uploadId: string) {
  return authorizedUploadFetch<{ deleted: true; uploadId: string }>(
    `/v1/uploads/${encodeURIComponent(uploadId)}`,
    { method: 'DELETE' },
  );
}
