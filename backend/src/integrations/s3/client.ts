import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  NotFoundError,
  ValidationError,
} from '../../shared/errors/app-error.js';

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_PRESIGNED_TTL_SECONDS = 300;

export const ALLOWED_UPLOAD_CONTENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

export type AllowedUploadContentType =
  (typeof ALLOWED_UPLOAD_CONTENT_TYPES)[number];

const CONTENT_TYPE_TO_EXT: Readonly<Record<AllowedUploadContentType, string>> =
  {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
  };

const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;

function assertSafePathSegment(field: string, value: string): string {
  const trimmed = value.trim();
  if (!SAFE_SEGMENT_PATTERN.test(trimmed)) {
    throw new ValidationError(
      `Invalid S3 path segment "${field}": only alphanumeric, "_" and "-" allowed`,
    );
  }
  return trimmed;
}

export function createS3Client(region: string): S3Client {
  return new S3Client({ region });
}

export function validateUploadIntentInput(input: {
  contentType: string;
  sizeBytes: number;
}): AllowedUploadContentType {
  if (
    !Number.isInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > MAX_UPLOAD_SIZE_BYTES
  ) {
    throw new ValidationError(
      `File size must be between 1 byte and ${MAX_UPLOAD_SIZE_BYTES} bytes (5 MB)`,
    );
  }

  if (
    !(ALLOWED_UPLOAD_CONTENT_TYPES as readonly string[]).includes(
      input.contentType,
    )
  ) {
    throw new ValidationError(
      'Unsupported file type. Allowed types: PDF, JPG, PNG',
    );
  }

  return input.contentType as AllowedUploadContentType;
}

export function buildInstitutionObjectKey(input: {
  institutionId: string;
  userId: string;
  category: 'resumes' | 'offers' | 'documents';
  documentId: string;
  contentType: AllowedUploadContentType;
}): string {
  const inst = assertSafePathSegment('institutionId', input.institutionId);
  const uid = assertSafePathSegment('userId', input.userId);
  const docId = assertSafePathSegment('documentId', input.documentId);
  const ext = CONTENT_TYPE_TO_EXT[input.contentType];

  return `institutions/${inst}/users/${uid}/${input.category}/${docId}.${ext}`;
}

export async function createPresignedUploadUrl(
  s3Client: S3Client,
  input: {
    bucketName: string;
    objectKey: string;
    contentType: AllowedUploadContentType;
    sizeBytes: number;
    expiresInSeconds?: number;
  },
): Promise<string> {
  validateUploadIntentInput({
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
  });

  const command = new PutObjectCommand({
    Bucket: input.bucketName,
    Key: input.objectKey,
    ContentType: input.contentType,
    ContentLength: input.sizeBytes,
  });

  return getSignedUrl(s3Client, command, {
    expiresIn: input.expiresInSeconds ?? DEFAULT_PRESIGNED_TTL_SECONDS,
  });
}

export async function createPresignedDownloadUrl(
  s3Client: S3Client,
  input: {
    bucketName: string;
    objectKey: string;
    expiresInSeconds?: number;
  },
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: input.bucketName,
    Key: input.objectKey,
  });

  return getSignedUrl(s3Client, command, {
    expiresIn: input.expiresInSeconds ?? DEFAULT_PRESIGNED_TTL_SECONDS,
  });
}

export async function verifyUploadedObject(
  s3Client: S3Client,
  input: {
    bucketName: string;
    objectKey: string;
    expectedContentType: AllowedUploadContentType;
  },
): Promise<{ contentLength: number; contentType?: string; eTag?: string }> {
  try {
    const head = await s3Client.send(
      new HeadObjectCommand({
        Bucket: input.bucketName,
        Key: input.objectKey,
      }),
    );

    const contentLength = head.ContentLength ?? 0;
    if (contentLength <= 0 || contentLength > MAX_UPLOAD_SIZE_BYTES) {
      throw new ValidationError(
        `Uploaded object size (${contentLength} bytes) exceeds 5 MB limit or is empty`,
      );
    }

    if (head.ContentType && head.ContentType !== input.expectedContentType) {
      throw new ValidationError(
        `Uploaded object MIME type (${head.ContentType}) does not match expected ${input.expectedContentType}`,
      );
    }

    return {
      contentLength,
      contentType: head.ContentType,
      eTag: head.ETag,
    };
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'NotFound' || errName === 'NoSuchKey') {
      throw new NotFoundError('Uploaded object was not found in private S3');
    }
    throw err;
  }
}

export async function deleteUploadedObject(
  s3Client: S3Client,
  bucketName: string,
  objectKey: string,
): Promise<void> {
  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
    }),
  );
}
