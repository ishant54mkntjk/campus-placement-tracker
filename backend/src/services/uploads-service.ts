import crypto from 'node:crypto';
import type { S3Client } from '@aws-sdk/client-s3';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import {
  DEFAULT_PRESIGNED_TTL_SECONDS,
  buildInstitutionObjectKey,
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteUploadedObject,
  verifyUploadedObject,
} from '../integrations/s3/client.js';
import {
  requireInstitutionScope,
  requireSelfOrTpoAdmin,
  type AuthActor,
} from '../middleware/auth-context.js';
import { getRecruiterAssignment } from '../repositories/drive-repository.js';
import {
  completeUploadWithAudit,
  createPendingUploadWithAudit,
  getUploadById,
  listUserUploads,
  markUploadDeletedWithAudit,
} from '../repositories/upload-repository.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../shared/errors/app-error.js';
import {
  listUploadsQuerySchema,
  uploadIntentSchema,
} from '../validators/uploads.js';

export interface UploadsServiceDeps {
  docClient: DynamoDBDocumentClient;
  s3Client: S3Client;
  tableName: string;
  bucketName: string;
  cursorSecret: string;
}

function parseInput<T>(schema: ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || '_root';
      const list = fieldErrors[key] ?? [];
      list.push(issue.message);
      fieldErrors[key] = list;
    }
    throw new ValidationError('Request validation failed', fieldErrors);
  }
  return parsed.data;
}

export class UploadsService {
  private readonly deps: UploadsServiceDeps;

  constructor(deps: UploadsServiceDeps) {
    this.deps = deps;
  }

  public async createUploadIntent(
    actor: AuthActor,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseInput(uploadIntentSchema, rawBody);

    if (
      input.category === 'resumes' &&
      actor.role !== 'STUDENT' &&
      actor.role !== 'TPO_ADMIN'
    ) {
      throw new ForbiddenError(
        'Only students or TPO admins may upload resumes',
      );
    }
    if (
      input.category === 'offers' &&
      actor.role !== 'RECRUITER' &&
      actor.role !== 'TPO_ADMIN'
    ) {
      throw new ForbiddenError(
        'Only recruiters or TPO admins may upload offer letters',
      );
    }

    const uploadId = `upl_${crypto.randomUUID().replace(/-/g, '')}`;
    const objectKey = buildInstitutionObjectKey({
      institutionId: actor.institutionId,
      userId: actor.userId,
      category: input.category,
      documentId: uploadId,
      contentType: input.contentType,
    });

    const presignedPutUrl = await createPresignedUploadUrl(this.deps.s3Client, {
      bucketName: this.deps.bucketName,
      objectKey,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      expiresInSeconds: DEFAULT_PRESIGNED_TTL_SECONDS,
    });

    const upload = await createPendingUploadWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        uploadId,
        institutionId: actor.institutionId,
        userId: actor.userId,
        category: input.category,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        objectKey,
        driveId: input.driveId,
        applicationId: input.applicationId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return {
      upload,
      presignedPutUrl,
      expiresInSeconds: DEFAULT_PRESIGNED_TTL_SECONDS,
    };
  }

  public async completeUpload(
    actor: AuthActor,
    uploadId: string,
    requestId: string,
  ) {
    const existing = await getUploadById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      uploadId,
    );
    if (!existing) {
      throw new NotFoundError('Upload record not found');
    }
    requireInstitutionScope(actor, existing.institutionId);
    if (existing.userId !== actor.userId) {
      throw new ForbiddenError('Only the upload owner can complete the upload');
    }
    if (existing.status === 'COMPLETED') {
      return { upload: existing };
    }
    if (existing.status !== 'PENDING') {
      throw new ConflictError(
        `Cannot complete upload in ${existing.status} state`,
      );
    }

    const head = await verifyUploadedObject(this.deps.s3Client, {
      bucketName: this.deps.bucketName,
      objectKey: existing.objectKey,
      expectedContentType: existing.contentType,
    });

    const upload = await completeUploadWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        actualSizeBytes: head.contentLength,
        eTag: head.eTag,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { upload };
  }

  public async getDownloadUrl(actor: AuthActor, uploadId: string) {
    const upload = await getUploadById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      uploadId,
    );
    if (!upload || upload.status === 'DELETED') {
      throw new NotFoundError('Upload record not found');
    }
    requireInstitutionScope(actor, upload.institutionId);

    if (actor.role === 'RECRUITER' && upload.userId !== actor.userId) {
      if (!upload.driveId) {
        throw new ForbiddenError('Cannot access another user upload');
      }
      const assignment = await getRecruiterAssignment(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        upload.driveId,
        actor.userId,
      );
      if (!assignment) {
        throw new ForbiddenError('Recruiter is not assigned to this drive');
      }
    } else {
      requireSelfOrTpoAdmin(actor, upload.userId, upload.institutionId);
    }

    if (upload.status !== 'COMPLETED') {
      throw new ConflictError('Upload is not completed yet');
    }

    const downloadUrl = await createPresignedDownloadUrl(this.deps.s3Client, {
      bucketName: this.deps.bucketName,
      objectKey: upload.objectKey,
      expiresInSeconds: DEFAULT_PRESIGNED_TTL_SECONDS,
    });

    return {
      uploadId: upload.uploadId,
      fileName: upload.fileName,
      contentType: upload.contentType,
      downloadUrl,
      expiresInSeconds: DEFAULT_PRESIGNED_TTL_SECONDS,
    };
  }

  public async listMyUploads(actor: AuthActor, rawQuery: unknown) {
    const query = parseInput(listUploadsQuerySchema, rawQuery ?? {});
    const res = await listUserUploads(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        userId: actor.userId,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      },
    );

    return {
      items: res.items.filter((u) => u.status !== 'DELETED'),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }

  public async deleteUpload(
    actor: AuthActor,
    uploadId: string,
    requestId: string,
  ) {
    const existing = await getUploadById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      uploadId,
    );
    if (!existing || existing.status === 'DELETED') {
      throw new NotFoundError('Upload record not found');
    }
    requireSelfOrTpoAdmin(actor, existing.userId, existing.institutionId);

    await deleteUploadedObject(
      this.deps.s3Client,
      this.deps.bucketName,
      existing.objectKey,
    );

    await markUploadDeletedWithAudit(this.deps.docClient, this.deps.tableName, {
      existing,
      actorId: actor.userId,
      requestId,
      nowIso: new Date().toISOString(),
    });

    return { deleted: true, uploadId };
  }
}
