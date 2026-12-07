import { ApiClientError } from '@/features/auth/api';

export type UploadCategory = 'resumes' | 'offers' | 'documents';

export interface UploadItem {
  uploadId: string;
  institutionId: string;
  userId: string;
  category: UploadCategory;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING' | 'COMPLETED';
  driveId?: string;
  applicationId?: string;
  createdAt: string;
  completedAt?: string;
}

async function parseProxyJson<T>(res: Response): Promise<T> {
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

export async function createUploadIntent(input: {
  category: UploadCategory;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  driveId?: string;
  applicationId?: string;
}) {
  const res = await fetch('/api/proxy/v1/uploads/intent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(input),
  });
  return parseProxyJson<{
    upload: UploadItem;
    presignedPutUrl: string;
    expiresInSeconds: number;
  }>(res);
}

export async function uploadFileToPresignedUrl(
  presignedPutUrl: string,
  file: File,
) {
  const res = await fetch(presignedPutUrl, {
    method: 'PUT',
    headers: { 'content-type': file.type },
    body: file,
  });
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      'S3_UPLOAD_FAILED',
      'Direct upload to private storage failed.',
    );
  }
}

export async function completeUpload(uploadId: string) {
  const res = await fetch(
    `/api/proxy/v1/uploads/${encodeURIComponent(uploadId)}/complete`,
    {
      method: 'POST',
      credentials: 'same-origin',
    },
  );
  return parseProxyJson<{ upload: UploadItem }>(res);
}

export async function fetchMyUploads(cursor?: string) {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const res = await fetch(`/api/proxy/v1/uploads/me${qs}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  return parseProxyJson<{ items: UploadItem[]; nextCursor?: string }>(res);
}

export async function getUploadDownloadUrl(uploadId: string) {
  const res = await fetch(
    `/api/proxy/v1/uploads/${encodeURIComponent(uploadId)}/download`,
    {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    },
  );
  return parseProxyJson<{
    uploadId: string;
    fileName: string;
    contentType: string;
    downloadUrl: string;
    expiresInSeconds: number;
  }>(res);
}

export async function deleteUpload(uploadId: string) {
  const res = await fetch(
    `/api/proxy/v1/uploads/${encodeURIComponent(uploadId)}`,
    {
      method: 'DELETE',
      credentials: 'same-origin',
    },
  );
  return parseProxyJson<{ deleted: true; uploadId: string }>(res);
}
