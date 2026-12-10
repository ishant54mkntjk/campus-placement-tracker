import crypto from 'node:crypto';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import {
  DEFAULT_DRIVE_PARTICIPATION_FEE_INR,
  evaluateStudentEligibility,
  type DriveAssignmentRecord,
  type DriveRecord,
  type StudentEligibilityProfile,
} from '../domain/placement.js';
import {
  requireInstitutionScope,
  requireRole,
  type AuthActor,
} from '../middleware/auth-context.js';
import { getApplicantGuard } from '../repositories/application-repository.js';
import {
  archiveDriveWithAudit,
  assignRecruitersToDriveWithAudit,
  createDriveWithStatsAndAudit,
  getDriveById,
  getRecruiterAssignment,
  hardDeleteDriveWithStatsAndAudit,
  hasDriveDependencies,
  listDriveRecruiters,
  listDrivesByInstitution,
  listRecruiterAssignedDrives,
  transitionDriveStatusWithStatsAndAudit,
  unassignRecruiterFromDriveWithAudit,
  updateDriveWithAudit,
} from '../repositories/drive-repository.js';
import { getUserById } from '../repositories/user-repository.js';
import { notifyActiveStudentsOfPublishedDrive } from './notifications-service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../shared/errors/app-error.js';
import {
  assignRecruitersSchema,
  createDriveSchema,
  listDrivesQuerySchema,
  updateDriveSchema,
  updateDriveStatusSchema,
} from '../validators/drives.js';

export interface DrivesServiceDeps {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  cursorSecret: string;
}

export interface PublicDriveSummary {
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
  status: DriveRecord['status'];
  participationFeeInr: number;
  createdBy: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function toDriveSummary(record: DriveRecord): PublicDriveSummary {
  return {
    driveId: record.driveId,
    institutionId: record.institutionId,
    title: record.title,
    companyName: record.companyName,
    description: record.description,
    jobRole: record.jobRole,
    location: record.location,
    packageLpa: record.packageLpa,
    minCgpa: record.minCgpa,
    allowedBranches: record.allowedBranches,
    graduationYears: record.graduationYears,
    driveDate: record.driveDate,
    applicationDeadline: record.applicationDeadline,
    status: record.status,
    participationFeeInr:
      record.participationFeeInr ?? DEFAULT_DRIVE_PARTICIPATION_FEE_INR,
    createdBy: record.createdBy,
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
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

export class DrivesService {
  private readonly deps: DrivesServiceDeps;

  constructor(deps: DrivesServiceDeps) {
    this.deps = deps;
  }

  private async resolveActiveInstitutionRecruiters(
    actor: AuthActor,
    recruiterIds: string[],
  ) {
    const uniqueIds = [...new Set(recruiterIds)];
    const resolved: Array<{
      recruiterId: string;
      recruiterName: string;
      recruiterEmail: string;
    }> = [];

    for (const recruiterId of uniqueIds) {
      const user = await getUserById(
        this.deps.docClient,
        this.deps.tableName,
        recruiterId,
      );
      if (!user) {
        throw new NotFoundError(`Recruiter ${recruiterId} not found`);
      }
      requireInstitutionScope(actor, user.institutionId);
      if (user.role !== 'RECRUITER') {
        throw new ValidationError(`User ${recruiterId} is not a RECRUITER`);
      }
      if (user.accountStatus !== 'ACTIVE') {
        throw new ConflictError(
          `Recruiter ${recruiterId} is ${user.accountStatus} and cannot be assigned`,
        );
      }
      resolved.push({
        recruiterId: user.userId,
        recruiterName: user.fullName,
        recruiterEmail: user.email,
      });
    }

    return resolved;
  }

  public async createDrive(
    actor: AuthActor,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
    const input = parseInput(createDriveSchema, rawBody);

    const recruiters =
      input.recruiterIds && input.recruiterIds.length > 0
        ? await this.resolveActiveInstitutionRecruiters(
            actor,
            input.recruiterIds,
          )
        : [];

    const { drive, assignments } = await createDriveWithStatsAndAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        driveId: `drv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        title: input.title,
        companyName: input.companyName,
        description: input.description,
        jobRole: input.jobRole,
        location: input.location,
        packageLpa: input.packageLpa,
        minCgpa: input.minCgpa,
        allowedBranches: input.allowedBranches,
        graduationYears: input.graduationYears,
        driveDate: input.driveDate,
        applicationDeadline: input.applicationDeadline,
        createdBy: actor.userId,
        recruiters,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return {
      drive: toDriveSummary(drive),
      recruiters: assignments.map((a) => ({
        recruiterId: a.recruiterId,
        recruiterName: a.recruiterName,
        recruiterEmail: a.recruiterEmail,
      })),
    };
  }

  public async listDrives(
    actor: AuthActor,
    rawQuery: unknown,
    studentProfile?: StudentEligibilityProfile,
  ) {
    const query = parseInput(listDrivesQuerySchema, rawQuery ?? {});

    if (actor.role === 'RECRUITER') {
      const res = await listRecruiterAssignedDrives(
        this.deps.docClient,
        this.deps.tableName,
        {
          institutionId: actor.institutionId,
          recruiterId: actor.userId,
          limit: query.limit,
          cursor: query.cursor,
          cursorSecret: this.deps.cursorSecret,
        },
      );
      return {
        items: res.items.map(toDriveSummary),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    }

    if (actor.role === 'STUDENT') {
      if (query.status && query.status !== 'OPEN') {
        throw new ForbiddenError('Students may only query OPEN drives');
      }

      const res = await listDrivesByInstitution(
        this.deps.docClient,
        this.deps.tableName,
        {
          institutionId: actor.institutionId,
          ...(query.company
            ? { company: query.company }
            : {
                status: 'OPEN',
                dateFrom: query.dateFrom,
                dateTo: query.dateTo,
              }),
          limit: query.limit,
          cursor: query.cursor,
          cursorSecret: this.deps.cursorSecret,
        },
      );

      const openDrives = res.items.filter((d) => d.status === 'OPEN');
      const enriched = await Promise.all(
        openDrives.map(async (drive) => {
          const hasApplied = await this.hasStudentApplied(
            actor.institutionId,
            drive.driveId,
            actor.userId,
          );
          const evalResult = evaluateStudentEligibility(
            drive,
            studentProfile ?? {},
          );
          return {
            ...toDriveSummary(drive),
            hasApplied,
            eligibility: {
              eligible: evalResult.eligible && !hasApplied,
              reasons: hasApplied
                ? [...evalResult.reasons, 'Already applied to this drive']
                : evalResult.reasons,
            },
          };
        }),
      );

      return {
        items: enriched,
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    }

    requireRole(actor, ['TPO_ADMIN']);
    const res = await listDrivesByInstitution(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        status: query.status,
        company: query.company,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      },
    );

    return {
      items: res.items.map(toDriveSummary),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }

  public async getDriveDetail(
    actor: AuthActor,
    driveId: string,
    studentProfile?: StudentEligibilityProfile,
  ) {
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

    if (actor.role === 'STUDENT') {
      if (drive.status !== 'OPEN' || drive.isArchived) {
        throw new ForbiddenError('Drive is not open for student access');
      }
      const hasApplied = await this.hasStudentApplied(
        actor.institutionId,
        driveId,
        actor.userId,
      );
      const evalResult = evaluateStudentEligibility(
        drive,
        studentProfile ?? {},
      );
      return {
        drive: toDriveSummary(drive),
        hasApplied,
        eligibility: {
          eligible: evalResult.eligible && !hasApplied,
          reasons: hasApplied
            ? [...evalResult.reasons, 'Already applied to this drive']
            : evalResult.reasons,
        },
      };
    }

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
      return { drive: toDriveSummary(drive) };
    }

    requireRole(actor, ['TPO_ADMIN']);
    const assignments = await listDriveRecruiters(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );

    return {
      drive: toDriveSummary(drive),
      recruiters: assignments.map((a) => ({
        recruiterId: a.recruiterId,
        recruiterName: a.recruiterName,
        recruiterEmail: a.recruiterEmail,
        assignedAt: a.createdAt,
      })),
    };
  }

  public async checkStudentEligibility(
    actor: AuthActor,
    driveId: string,
    studentProfile?: StudentEligibilityProfile,
  ) {
    requireRole(actor, ['STUDENT']);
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

    const hasApplied = await this.hasStudentApplied(
      actor.institutionId,
      driveId,
      actor.userId,
    );
    const evalResult = evaluateStudentEligibility(drive, studentProfile ?? {});

    return {
      driveId: drive.driveId,
      driveStatus: drive.status,
      hasApplied,
      eligible: evalResult.eligible && !hasApplied,
      reasons: hasApplied
        ? [...evalResult.reasons, 'Already applied to this drive']
        : evalResult.reasons,
    };
  }

  public async updateDrive(
    actor: AuthActor,
    driveId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
    const updates = parseInput(updateDriveSchema, rawBody);

    const existing = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    if (!existing) {
      throw new NotFoundError('Placement drive not found');
    }
    requireInstitutionScope(actor, existing.institutionId);

    if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
      throw new ConflictError(
        `Cannot edit drive while status is ${existing.status}`,
      );
    }

    const nextDeadline =
      updates.applicationDeadline ?? existing.applicationDeadline;
    const nextDriveDate = updates.driveDate ?? existing.driveDate;
    if (new Date(nextDeadline).getTime() > new Date(nextDriveDate).getTime()) {
      throw new ValidationError(
        'Application deadline cannot be after the drive date',
      );
    }

    const updated = await updateDriveWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        updates,
        actorId: actor.userId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { drive: toDriveSummary(updated) };
  }

  public async updateDriveStatus(
    actor: AuthActor,
    driveId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
    const input = parseInput(updateDriveStatusSchema, rawBody);

    const existing = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    if (!existing) {
      throw new NotFoundError('Placement drive not found');
    }
    requireInstitutionScope(actor, existing.institutionId);

    const updated = await transitionDriveStatusWithStatsAndAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        toStatus: input.status,
        reason: input.reason,
        actorId: actor.userId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    if (input.status === 'OPEN') {
      await notifyActiveStudentsOfPublishedDrive(
        this.deps.docClient,
        this.deps.tableName,
        this.deps.cursorSecret,
        updated,
      );
    }

    return { drive: toDriveSummary(updated) };
  }

  public async deleteDrive(
    actor: AuthActor,
    driveId: string,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);

    const existing = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    if (!existing) {
      throw new NotFoundError('Placement drive not found');
    }
    requireInstitutionScope(actor, existing.institutionId);

    if (existing.isArchived) {
      throw new ConflictError('Placement drive is already archived');
    }
    if (existing.status === 'OPEN') {
      throw new ConflictError('Close an OPEN drive before deleting it');
    }

    const nowIso = new Date().toISOString();
    const { hasApplications, hasPayments } = await hasDriveDependencies(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );

    if (hasApplications || hasPayments) {
      const archived = await archiveDriveWithAudit(
        this.deps.docClient,
        this.deps.tableName,
        {
          existing,
          actorId: actor.userId,
          requestId,
          nowIso,
        },
      );
      return {
        deleted: true,
        deletionMode: 'SOFT_DELETE' as const,
        driveId,
        drive: toDriveSummary(archived),
      };
    }

    const recruiters = await listDriveRecruiters(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    await hardDeleteDriveWithStatsAndAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        recruiters,
        actorId: actor.userId,
        requestId,
        nowIso,
      },
    );

    return {
      deleted: true,
      deletionMode: 'HARD_DELETE' as const,
      driveId,
    };
  }

  public async assignRecruiters(
    actor: AuthActor,
    driveId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
    const input = parseInput(assignRecruitersSchema, rawBody);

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

    const resolved = await this.resolveActiveInstitutionRecruiters(
      actor,
      input.recruiterIds,
    );

    const current = await listDriveRecruiters(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      driveId,
    );
    const existingSet = new Set(current.map((c) => c.recruiterId));
    const toAssign = resolved.filter((r) => !existingSet.has(r.recruiterId));

    if (toAssign.length === 0) {
      throw new ConflictError('All specified recruiters are already assigned');
    }

    const added: DriveAssignmentRecord[] =
      await assignRecruitersToDriveWithAudit(
        this.deps.docClient,
        this.deps.tableName,
        {
          drive,
          recruiters: toAssign,
          actorId: actor.userId,
          requestId,
          nowIso: new Date().toISOString(),
        },
      );

    return {
      recruiters: [...current, ...added].map((a) => ({
        recruiterId: a.recruiterId,
        recruiterName: a.recruiterName,
        recruiterEmail: a.recruiterEmail,
      })),
    };
  }

  public async unassignRecruiter(
    actor: AuthActor,
    driveId: string,
    recruiterId: string,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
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

    await unassignRecruiterFromDriveWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        driveId,
        recruiterId,
        actorId: actor.userId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { removed: true, driveId, recruiterId };
  }

  // Used in Commit 4/5: check student application guard cleanly
  protected async hasStudentApplied(
    institutionId: string,
    driveId: string,
    studentId: string,
  ): Promise<boolean> {
    const guard = await getApplicantGuard(
      this.deps.docClient,
      this.deps.tableName,
      institutionId,
      driveId,
      studentId,
    );
    return guard !== null;
  }
}
