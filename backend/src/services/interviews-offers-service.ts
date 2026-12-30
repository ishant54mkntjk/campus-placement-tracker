import crypto from 'node:crypto';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  requireInstitutionScope,
  requireRole,
  type AuthActor,
} from '../middleware/auth-context.js';
import {
  evaluateInterviewWithAudit,
  getApplicationById,
  getInterviewByKey,
  getOfferByApplication,
  issueOfferTransaction,
  listApplicationsByDrive,
  listApplicationsByStudent,
  listInterviewsByApplication,
  listOffersByStudent,
  rescheduleInterviewTransaction,
  respondOfferWithAudit,
  scheduleInterviewTransaction,
} from '../repositories/application-repository.js';
import {
  getDriveById,
  getRecruiterAssignment,
  listDrivesByInstitution,
  listRecruiterAssignedDrives,
} from '../repositories/drive-repository.js';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../shared/errors/app-error.js';
import {
  evaluateInterviewSchema,
  issueOfferSchema,
  listApplicationsQuerySchema,
  listInterviewsQuerySchema,
  rescheduleInterviewSchema,
  respondOfferSchema,
  scheduleInterviewSchema,
} from '../validators/applications.js';
import {
  ApplicationsService,
  parseApplicationInput,
  toApplicationSummary,
} from './applications-service.js';

export interface InterviewsOffersServiceDeps {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  cursorSecret: string;
}

export class InterviewsOffersService {
  private readonly deps: InterviewsOffersServiceDeps;
  private readonly appsService: ApplicationsService;

  constructor(deps: InterviewsOffersServiceDeps) {
    this.deps = deps;
    this.appsService = new ApplicationsService(deps);
  }

  public async scheduleInterview(
    actor: AuthActor,
    applicationId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseApplicationInput(scheduleInterviewSchema, rawBody);
    const application = await getApplicationById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!application) {
      throw new NotFoundError('Application not found');
    }

    await this.appsService.authorizeDriveReviewer(actor, application.driveId);

    const drive = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      application.driveId,
    );

    const resolvedLocationOrLink =
      input.locationOrLink ??
      (input.mode === 'ONLINE' ? input.meetingUrl : input.venue) ??
      '';

    const { interview, application: updatedApplication } =
      await scheduleInterviewTransaction(
        this.deps.docClient,
        this.deps.tableName,
        {
          application,
          interviewId: `int_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          roundNumber: input.roundNumber,
          roundName: input.roundName,
          roundType: input.roundType,
          scheduledAt: input.scheduledAt,
          endAt: input.endAt,
          timezone: input.timezone,
          mode: input.mode,
          locationOrLink: resolvedLocationOrLink,
          meetingUrl:
            input.meetingUrl ??
            (input.mode === 'ONLINE' ? input.locationOrLink : undefined),
          venue:
            input.venue ??
            (input.mode === 'IN_PERSON' ? input.locationOrLink : undefined),
          address: input.address,
          instructions: input.instructions,
          contactPerson: input.contactPerson,
          contactEmail: input.contactEmail,
          jobRole: drive?.jobRole,
          scheduledBy: actor.userId,
          requestId,
          nowIso: new Date().toISOString(),
        },
      );

    return {
      interview,
      application: toApplicationSummary(updatedApplication),
    };
  }

  public async rescheduleInterview(
    actor: AuthActor,
    applicationId: string,
    roundNumber: number,
    interviewId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseApplicationInput(rescheduleInterviewSchema, rawBody);
    const existing = await getInterviewByKey(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
      roundNumber,
      interviewId,
    );
    if (!existing) {
      throw new NotFoundError('Interview round not found');
    }

    await this.appsService.authorizeDriveReviewer(actor, existing.driveId);

    const [application, drive] = await Promise.all([
      getApplicationById(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        applicationId,
      ),
      getDriveById(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        existing.driveId,
      ),
    ]);
    if (!application) {
      throw new NotFoundError('Application not found');
    }

    const nextStart = input.scheduledAt ?? existing.scheduledAt;
    const nextEnd = input.endAt ?? existing.endAt;
    if (nextEnd) {
      if (new Date(nextEnd).getTime() <= new Date(nextStart).getTime()) {
        throw new ValidationError('End time must be after start time');
      }
    }

    const interview = await rescheduleInterviewTransaction(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        application,
        jobRole: drive?.jobRole,
        updates: input,
        updatedBy: actor.userId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { interview };
  }

  public async listInterviews(actor: AuthActor, rawQuery: unknown) {
    const query = parseApplicationInput(
      listInterviewsQuerySchema,
      rawQuery ?? {},
    );

    if (actor.role === 'STUDENT') {
      const appsRes = await listApplicationsByStudent(
        this.deps.docClient,
        this.deps.tableName,
        {
          institutionId: actor.institutionId,
          studentId: actor.userId,
          limit: 50,
          cursorSecret: this.deps.cursorSecret,
        },
      );
      const targetApps = query.driveId
        ? appsRes.items.filter((a) => a.driveId === query.driveId)
        : appsRes.items;

      const results = await Promise.all(
        targetApps.map(async (app) => {
          const interviews = await listInterviewsByApplication(
            this.deps.docClient,
            this.deps.tableName,
            actor.institutionId,
            app.applicationId,
          );
          return interviews.map((item) => ({
            ...item,
            companyName: item.companyName ?? app.companyName,
            driveTitle: item.driveTitle ?? app.driveTitle,
          }));
        }),
      );
      const flattened = results
        .flat()
        .filter((i) => !query.outcome || i.outcome === query.outcome)
        .sort(
          (a, b) =>
            new Date(a.scheduledAt).getTime() -
            new Date(b.scheduledAt).getTime(),
        );
      return { items: flattened };
    }

    if (actor.role === 'RECRUITER') {
      let targetDrives = (
        await listRecruiterAssignedDrives(
          this.deps.docClient,
          this.deps.tableName,
          {
            institutionId: actor.institutionId,
            recruiterId: actor.userId,
            limit: 50,
            cursorSecret: this.deps.cursorSecret,
          },
        )
      ).items;
      if (query.driveId) {
        const assigned = targetDrives.filter(
          (d) => d.driveId === query.driveId,
        );
        if (assigned.length === 0) {
          throw new ForbiddenError('Recruiter is not assigned to this drive');
        }
        targetDrives = assigned;
      }

      const appGroups = await Promise.all(
        targetDrives.map(async (drive) => {
          const apps = await listApplicationsByDrive(
            this.deps.docClient,
            this.deps.tableName,
            {
              institutionId: actor.institutionId,
              driveId: drive.driveId,
              limit: 50,
              cursorSecret: this.deps.cursorSecret,
            },
          );
          return apps.items.map((app) => ({ app, drive }));
        }),
      );

      const allApps = appGroups.flat();
      const interviewGroups = await Promise.all(
        allApps.map(async ({ app, drive }) => {
          const interviews = await listInterviewsByApplication(
            this.deps.docClient,
            this.deps.tableName,
            actor.institutionId,
            app.applicationId,
          );
          return interviews.map((item) => ({
            ...item,
            companyName: item.companyName ?? app.companyName,
            driveTitle: item.driveTitle ?? app.driveTitle,
            jobRole: item.jobRole ?? drive.jobRole,
            studentName: item.studentName ?? app.studentName,
            studentEmail: item.studentEmail ?? app.studentEmail,
          }));
        }),
      );

      const flattened = interviewGroups
        .flat()
        .filter((i) => !query.outcome || i.outcome === query.outcome)
        .sort(
          (a, b) =>
            new Date(a.scheduledAt).getTime() -
            new Date(b.scheduledAt).getTime(),
        );
      return { items: flattened };
    }

    requireRole(actor, ['TPO_ADMIN']);
    const drivesRes = await listDrivesByInstitution(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        limit: 50,
        cursorSecret: this.deps.cursorSecret,
      },
    );
    const targetDrives = query.driveId
      ? drivesRes.items.filter((d) => d.driveId === query.driveId)
      : drivesRes.items;

    const appGroups = await Promise.all(
      targetDrives.map(async (drive) => {
        const apps = await listApplicationsByDrive(
          this.deps.docClient,
          this.deps.tableName,
          {
            institutionId: actor.institutionId,
            driveId: drive.driveId,
            limit: 50,
            cursorSecret: this.deps.cursorSecret,
          },
        );
        return apps.items.map((app) => ({ app, drive }));
      }),
    );

    const allApps = appGroups.flat();
    const interviewGroups = await Promise.all(
      allApps.map(async ({ app, drive }) => {
        const interviews = await listInterviewsByApplication(
          this.deps.docClient,
          this.deps.tableName,
          actor.institutionId,
          app.applicationId,
        );
        return interviews.map((item) => ({
          ...item,
          companyName: item.companyName ?? app.companyName,
          driveTitle: item.driveTitle ?? app.driveTitle,
          jobRole: item.jobRole ?? drive.jobRole,
          studentName: item.studentName ?? app.studentName,
          studentEmail: item.studentEmail ?? app.studentEmail,
        }));
      }),
    );

    const flattened = interviewGroups
      .flat()
      .filter((i) => !query.outcome || i.outcome === query.outcome)
      .sort(
        (a, b) =>
          new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
      );
    return { items: flattened };
  }

  public async listApplicationInterviews(
    actor: AuthActor,
    applicationId: string,
  ) {
    const application = await getApplicationById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!application) {
      throw new NotFoundError('Application not found');
    }
    requireInstitutionScope(actor, application.institutionId);

    if (actor.role === 'STUDENT' && application.studentId !== actor.userId) {
      throw new ForbiddenError(
        'Students can only view interviews for their own applications',
      );
    }
    if (actor.role === 'RECRUITER') {
      const assignment = await getRecruiterAssignment(
        this.deps.docClient,
        this.deps.tableName,
        actor.institutionId,
        application.driveId,
        actor.userId,
      );
      if (!assignment) {
        throw new ForbiddenError('Recruiter is not assigned to this drive');
      }
    }

    const items = await listInterviewsByApplication(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    return { items };
  }

  public async evaluateInterview(
    actor: AuthActor,
    applicationId: string,
    roundNumber: number,
    interviewId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseApplicationInput(evaluateInterviewSchema, rawBody);
    const existing = await getInterviewByKey(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
      roundNumber,
      interviewId,
    );
    if (!existing) {
      throw new NotFoundError('Interview round not found');
    }

    await this.appsService.authorizeDriveReviewer(actor, existing.driveId);

    const updated = await evaluateInterviewWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        outcome: input.outcome,
        feedback: input.feedback,
        evaluatedBy: actor.userId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { interview: updated };
  }

  public async issueOffer(
    actor: AuthActor,
    applicationId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseApplicationInput(issueOfferSchema, rawBody);
    const application = await getApplicationById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!application) {
      throw new NotFoundError('Application not found');
    }

    await this.appsService.authorizeDriveReviewer(actor, application.driveId);

    const { offer, application: updatedApplication } =
      await issueOfferTransaction(this.deps.docClient, this.deps.tableName, {
        application,
        offerId: `off_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        roleTitle: input.roleTitle,
        ctcLpa: input.ctcLpa,
        joiningDate: input.joiningDate,
        note: input.note,
        issuedBy: actor.userId,
        requestId,
        nowIso: new Date().toISOString(),
      });

    return {
      offer,
      application: toApplicationSummary(updatedApplication),
    };
  }

  public async listMyOffers(actor: AuthActor, rawQuery: unknown) {
    requireRole(actor, ['STUDENT']);
    const query = parseApplicationInput(
      listApplicationsQuerySchema.pick({ limit: true, cursor: true }),
      rawQuery ?? {},
    );

    return listOffersByStudent(this.deps.docClient, this.deps.tableName, {
      institutionId: actor.institutionId,
      studentId: actor.userId,
      limit: query.limit,
      cursor: query.cursor,
      cursorSecret: this.deps.cursorSecret,
    });
  }

  public async respondToOffer(
    actor: AuthActor,
    applicationId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    const input = parseApplicationInput(respondOfferSchema, rawBody);
    const offer = await getOfferByApplication(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      applicationId,
    );
    if (!offer) {
      throw new NotFoundError('Offer not found');
    }
    requireInstitutionScope(actor, offer.institutionId);

    if (input.status === 'REVOKED') {
      await this.appsService.authorizeDriveReviewer(actor, offer.driveId);
    } else {
      requireRole(actor, ['STUDENT']);
      if (offer.studentId !== actor.userId) {
        throw new ForbiddenError(
          'Students can only respond to their own offer',
        );
      }
    }

    const updated = await respondOfferWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existingOffer: offer,
        toStatus: input.status,
        actorId: actor.userId,
        responseNote: input.responseNote,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { offer: updated };
  }
}
