import crypto from 'node:crypto';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import {
  evaluateStudentEligibility,
  type ApplicationRecord,
  type StudentEligibilityProfile,
} from '../domain/placement.js';
import {
  requireInstitutionScope,
  requireRole,
  type AuthActor,
} from '../middleware/auth-context.js';
import {
  createApplicationTransaction,
  getApplicantGuard,
  getApplicationById,
  getOfferByApplication,
  listApplicationsByDrive,
  listApplicationsByStudent,
  listInterviewsByApplication,
  updateApplicationStatusTransaction,
} from '../repositories/application-repository.js';
import {
  beginIdempotentOperation,
  completeIdempotentOperation,
} from '../repositories/base-repository.js';
import {
  getDriveById,
  getRecruiterAssignment,
} from '../repositories/drive-repository.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../shared/errors/app-error.js';
import {
  applyToDriveSchema,
  listApplicationsQuerySchema,
  updateApplicationStatusSchema,
  withdrawApplicationSchema,
} from '../validators/applications.js';

export interface ApplicationsServiceDeps {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  cursorSecret: string;
}

export interface StudentApplicantSnapshot extends StudentEligibilityProfile {
  fullName: string;
  email: string;
}

export interface PublicApplicationSummary {
  applicationId: string;
  institutionId: string;
  driveId: string;
  driveTitle: string;
  companyName: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentBranch?: string;
  studentCgpa?: number;
  graduationYear?: number;
  status: ApplicationRecord['status'];
  resumeKey?: string;
  coverNote?: string;
  statusNotes?: string;
  withdrawnReason?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function toApplicationSummary(
  record: ApplicationRecord,
): PublicApplicationSummary {
  return {
    applicationId: record.applicationId,
    institutionId: record.institutionId,
    driveId: record.driveId,
    driveTitle: record.driveTitle,
    companyName: record.companyName,
    studentId: record.studentId,
    studentName: record.studentName,
    studentEmail: record.studentEmail,
    ...(record.studentBranch !== undefined
      ? { studentBranch: record.studentBranch }
      : {}),
    ...(record.studentCgpa !== undefined
      ? { studentCgpa: record.studentCgpa }
      : {}),
    ...(record.graduationYear !== undefined
      ? { graduationYear: record.graduationYear }
      : {}),
    status: record.status,
    ...(record.resumeKey !== undefined ? { resumeKey: record.resumeKey } : {}),
    ...(record.coverNote !== undefined ? { coverNote: record.coverNote } : {}),
    ...(record.statusNotes !== undefined
      ? { statusNotes: record.statusNotes }
      : {}),
    ...(record.withdrawnReason !== undefined
      ? { withdrawnReason: record.withdrawnReason }
      : {}),
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function parseApplicationInput<T>(
  schema: ZodType<T>,
  rawInput: unknown,
): T {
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

export class ApplicationsService {
  protected readonly deps: ApplicationsServiceDeps;

  constructor(deps: ApplicationsServiceDeps) {
    this.deps = deps;
  }

  public async applyToDrive(
    actor: AuthActor,
    driveId: string,
    rawBody: unknown,
    studentProfile: StudentApplicantSnapshot,
    idempotencyKey: string | undefined,
    requestId: string,
  ) {
    requireRole(actor, ['STUDENT']);
    const input = parseApplicationInput(applyToDriveSchema, rawBody ?? {});

    const cleanIdemKey = idempotencyKey?.trim();
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ driveId, ...input }))
      .digest('hex');

    if (cleanIdemKey) {
      const idem = await beginIdempotentOperation(
        this.deps.docClient,
        this.deps.tableName,
        {
          scope: 'APPLY_DRIVE',
          actorId: actor.userId,
          idempotencyKey: cleanIdemKey,
          requestHash,
        },
      );
      if (idem.status === 'REPLAY' && idem.responseBody) {
        return JSON.parse(idem.responseBody) as {
          application: PublicApplicationSummary;
        };
      }
    }

    const drive = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    if (!drive) {
      throw new NotFoundError('Placement drive not found');
    }
    requireInstitutionScope(actor, drive.institutionId);

    if (drive.status !== 'OPEN') {
      throw new ConflictError(
        `Drive is currently ${drive.status} and cannot accept applications`,
      );
    }

    const eligibility = evaluateStudentEligibility(drive, studentProfile);
    if (!eligibility.eligible) {
      throw new ForbiddenError(eligibility.reasons.join('; '));
    }

    const existingGuard = await getApplicantGuard(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
      actor.userId,
    );
    if (existingGuard) {
      throw new ConflictError('You have already applied to this drive');
    }

    const createdAtIso = new Date().toISOString();
    const application = await createApplicationTransaction(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        applicationId: `app_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        driveId: drive.driveId,
        driveTitle: drive.title,
        companyName: drive.companyName,
        studentId: actor.userId,
        studentName: studentProfile.fullName,
        studentEmail: studentProfile.email,
        studentBranch: studentProfile.branch,
        studentCgpa: studentProfile.cgpa,
        graduationYear: studentProfile.graduationYear,
        resumeKey: input.resumeKey,
        coverNote: input.coverNote,
        requestId,
        createdAtIso,
      },
    );

    const payload = { application: toApplicationSummary(application) };
    if (cleanIdemKey) {
      await completeIdempotentOperation(
        this.deps.docClient,
        this.deps.tableName,
        {
          scope: 'APPLY_DRIVE',
          actorId: actor.userId,
          idempotencyKey: cleanIdemKey,
          responseStatus: 201,
          responseBody: JSON.stringify(payload),
        },
      );
    }

    return payload;
  }

  public async listMyApplications(actor: AuthActor, rawQuery: unknown) {
    requireRole(actor, ['STUDENT']);
    const query = parseApplicationInput(
      listApplicationsQuerySchema,
      rawQuery ?? {},
    );

    const res = await listApplicationsByStudent(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        studentId: actor.userId,
        status: query.status,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      },
    );

    return {
      items: res.items.map(toApplicationSummary),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }

  public async getApplicationDetail(actor: AuthActor, applicationId: string) {
    const app = await getApplicationById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!app) {
      throw new NotFoundError('Application not found');
    }
    requireInstitutionScope(actor, app.institutionId);

    if (actor.role === 'STUDENT' && app.studentId !== actor.userId) {
      throw new ForbiddenError('Students can only view their own applications');
    }
    if (actor.role === 'RECRUITER') {
      const assignment = await getRecruiterAssignment(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        app.driveId,
        actor.userId,
      );
      if (!assignment) {
        throw new ForbiddenError('Recruiter is not assigned to this drive');
      }
    }

    const [interviews, offer] = await Promise.all([
      listInterviewsByApplication(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        applicationId,
      ),
      getOfferByApplication(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        applicationId,
      ),
    ]);

    return {
      application: toApplicationSummary(app),
      interviews,
      ...(offer ? { offer } : {}),
    };
  }

  public async withdrawApplication(
    actor: AuthActor,
    applicationId: string,
    rawBody: unknown,
    requestId: string,
    idempotencyKey?: string,
  ) {
    requireRole(actor, ['STUDENT']);
    const input = parseApplicationInput(
      withdrawApplicationSchema,
      rawBody ?? {},
    );

    const cleanIdemKey = idempotencyKey?.trim();
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ applicationId, ...input }))
      .digest('hex');

    if (cleanIdemKey) {
      const idem = await beginIdempotentOperation(
        this.deps.docClient,
        this.deps.tableName,
        {
          scope: 'WITHDRAW_APPLICATION',
          actorId: actor.userId,
          idempotencyKey: cleanIdemKey,
          requestHash,
        },
      );
      if (idem.status === 'REPLAY' && idem.responseBody) {
        return JSON.parse(idem.responseBody) as {
          application: PublicApplicationSummary;
        };
      }
    }

    const existing = await getApplicationById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!existing) {
      throw new NotFoundError('Application not found');
    }
    requireInstitutionScope(actor, existing.institutionId);

    if (existing.studentId !== actor.userId) {
      throw new ForbiddenError(
        'Students can only withdraw their own applications',
      );
    }

    const updated = await updateApplicationStatusTransaction(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        toStatus: 'WITHDRAWN',
        actorId: actor.userId,
        withdrawnReason: input.reason ?? 'Withdrawn by student',
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    const payload = { application: toApplicationSummary(updated) };
    if (cleanIdemKey) {
      await completeIdempotentOperation(
        this.deps.docClient,
        this.deps.tableName,
        {
          scope: 'WITHDRAW_APPLICATION',
          actorId: actor.userId,
          idempotencyKey: cleanIdemKey,
          responseStatus: 200,
          responseBody: JSON.stringify(payload),
        },
      );
    }

    return payload;
  }

  public async authorizeDriveReviewer(actor: AuthActor, driveId: string) {
    requireRole(actor, ['TPO_ADMIN', 'RECRUITER']);
    const drive = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    if (!drive) {
      throw new NotFoundError('Placement drive not found');
    }
    requireInstitutionScope(actor, drive.institutionId);

    if (actor.role === 'RECRUITER') {
      const assignment = await getRecruiterAssignment(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        driveId,
        actor.userId,
      );
      if (!assignment) {
        throw new ForbiddenError('Recruiter is not assigned to this drive');
      }
    }

    return drive;
  }

  public async listDriveApplications(
    actor: AuthActor,
    driveId: string,
    rawQuery: unknown,
  ) {
    await this.authorizeDriveReviewer(actor, driveId);
    const query = parseApplicationInput(
      listApplicationsQuerySchema,
      rawQuery ?? {},
    );

    const res = await listApplicationsByDrive(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        driveId,
        status: query.status,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      },
    );

    return {
      items: res.items.map(toApplicationSummary),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }

  public async updateApplicationStatus(
    actor: AuthActor,
    applicationId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseApplicationInput(updateApplicationStatusSchema, rawBody);
    const existing = await getApplicationById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!existing) {
      throw new NotFoundError('Application not found');
    }

    await this.authorizeDriveReviewer(actor, existing.driveId);

    const updated = await updateApplicationStatusTransaction(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        toStatus: input.status,
        actorId: actor.userId,
        notes: input.notes,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { application: toApplicationSummary(updated) };
  }
}
