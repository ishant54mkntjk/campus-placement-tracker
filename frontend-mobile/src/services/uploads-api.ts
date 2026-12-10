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

export const MAX_MOBILE_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 120;
const MIN_FILENAME_LENGTH = 3;

export const ALLOWED_MOBILE_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

const MIME_DEFAULT_EXT: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

const MIME_VALID_EXTS: Readonly<Record<string, readonly string[]>> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

export function resolveMobileUploadMimeType(
  rawMimeType?: string | null,
  fileName?: string,
): string | null {
  const normalizedMime = rawMimeType?.trim().toLowerCase();
  if (normalizedMime === 'image/jpg') return 'image/jpeg';
  if (normalizedMime && ALLOWED_MOBILE_UPLOAD_MIMES.has(normalizedMime)) {
    return normalizedMime;
  }
  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    normalizedMime !== ''
  ) {
    return null;
  }
  const lowerName = (fileName ?? '').trim().toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lowerName.endsWith('.png')) return 'image/png';
  return null;
}

export function normalizeMobileUploadFilename(
  rawName: string,
  contentType: string,
): string | null {
  const validExts = MIME_VALID_EXTS[contentType];
  if (!validExts) return null;

  const trimmed = rawName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  const rawExt = lastDot > 0 ? trimmed.slice(lastDot).toLowerCase() : '';
  const ext = validExts.includes(rawExt)
    ? rawExt
    : (MIME_DEFAULT_EXT[contentType] ?? '');
  const rawBase = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;

  const cleanedBase = rawBase
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .replace(/__+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');

  if (!cleanedBase) return null;

  const maxBaseLen = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  const boundedBase = cleanedBase.slice(0, maxBaseLen).replace(/[_.-]+$/g, '');
  if (!boundedBase) return null;

  const finalName = `${boundedBase}${ext}`;
  if (
    finalName.length < MIN_FILENAME_LENGTH ||
    finalName.length > MAX_FILENAME_LENGTH
  ) {
    return null;
  }
  return finalName;
}

export function fetchMobileMyUploads() {
  return authorizedUploadFetch<{ items: MobileUploadItem[] }>('/v1/uploads/me');
}

export function createMobileUploadIntent(input: {
  category: 'resumes' | 'offers' | 'documents';
  fileName: string;
  contentType: string;
  sizeBytes: number;
  driveId?: string;
  applicationId?: string;
}) {
  return authorizedUploadFetch<{
    upload: MobileUploadItem;
    presignedPutUrl: string;
    expiresInSeconds: number;
  }>('/v1/uploads/intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function uploadMobileBlobToPresignedUrl(
  presignedPutUrl: string,
  body: Blob,
  contentType: string,
): Promise<void> {
  const res = await fetch(presignedPutUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body,
  });
  if (!res.ok) {
    throw new MobileApiError(
      res.status,
      'S3_UPLOAD_FAILED',
      `Direct S3 upload failed (HTTP ${res.status}).`,
    );
  }
}

export function completeMobileUpload(uploadId: string) {
  return authorizedUploadFetch<{ upload: MobileUploadItem }>(
    `/v1/uploads/${encodeURIComponent(uploadId)}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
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
