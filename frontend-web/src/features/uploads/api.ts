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

export interface UploadDownloadResponse {
  uploadId: string;
  fileName: string;
  contentType: string;
  downloadUrl: string;
  expiresInSeconds: number;
}

export function validateDownloadResponse(
  data: Partial<UploadDownloadResponse> | null | undefined,
  fallbackFileName?: string,
): UploadDownloadResponse {
  const rawUrl =
    typeof data?.downloadUrl === 'string' ? data.downloadUrl.trim() : '';
  if (!rawUrl) {
    throw new Error('Download URL is missing from the server response.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('Download URL returned by the server is malformed.');
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Download URL uses an unsupported protocol.');
  }

  const fileName =
    typeof data?.fileName === 'string' && data.fileName.trim().length > 0
      ? data.fileName.trim()
      : fallbackFileName?.trim() || 'document';

  return {
    uploadId: typeof data?.uploadId === 'string' ? data.uploadId : '',
    fileName,
    contentType:
      typeof data?.contentType === 'string' && data.contentType.trim()
        ? data.contentType
        : 'application/octet-stream',
    downloadUrl: parsedUrl.toString(),
    expiresInSeconds:
      typeof data?.expiresInSeconds === 'number' ? data.expiresInSeconds : 300,
  };
}

export async function getUploadDownloadUrl(
  uploadId: string,
  fallbackFileName?: string,
) {
  const res = await fetch(
    `/api/proxy/v1/uploads/${encodeURIComponent(uploadId)}/download`,
    {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    },
  );
  const data = await parseProxyJson<Partial<UploadDownloadResponse>>(res);
  return validateDownloadResponse(data, fallbackFileName);
}

export async function downloadPresignedUpload(
  uploadId: string,
  fallbackFileName?: string,
): Promise<{ fileName: string; blob: Blob }> {
  let meta = await getUploadDownloadUrl(uploadId, fallbackFileName);
  let fileRes = await fetch(meta.downloadUrl, {
    method: 'GET',
    cache: 'no-store',
  });

  // Presigned S3 URLs return 403/400 when expired; request a fresh URL once and retry.
  if (fileRes.status === 403 || fileRes.status === 400) {
    meta = await getUploadDownloadUrl(uploadId, fallbackFileName);
    fileRes = await fetch(meta.downloadUrl, {
      method: 'GET',
      cache: 'no-store',
    });
  }

  if (!fileRes.ok) {
    if (fileRes.status === 403 || fileRes.status === 400) {
      throw new Error(
        'The download link has expired or access was denied. Please try again.',
      );
    }
    throw new Error(`Unable to download file (HTTP ${fileRes.status}).`);
  }

  const blob = await fileRes.blob();
  if (blob.size === 0) {
    throw new Error('Downloaded file is empty.');
  }
  return {
    fileName: meta.fileName,
    blob,
  };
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
