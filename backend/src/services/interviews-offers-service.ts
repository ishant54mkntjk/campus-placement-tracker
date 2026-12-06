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
  listInterviewsByApplication,
  listOffersByStudent,
  respondOfferWithAudit,
  scheduleInterviewTransaction,
} from '../repositories/application-repository.js';
import { getRecruiterAssignment } from '../repositories/drive-repository.js';
import { ForbiddenError, NotFoundError } from '../shared/errors/app-error.js';
import {
  evaluateInterviewSchema,
  issueOfferSchema,
  listApplicationsQuerySchema,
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

    const { interview, application: updatedApplication } =
      await scheduleInterviewTransaction(
        this.deps.docClient,
        this.deps.tableName,
        {
          application,
          interviewId: `int_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          roundNumber: input.roundNumber,
          roundName: input.roundName,
          scheduledAt: input.scheduledAt,
          mode: input.mode,
          locationOrLink: input.locationOrLink,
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
