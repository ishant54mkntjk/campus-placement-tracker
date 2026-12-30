import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthActor } from '../../../backend/src/middleware/auth-context.js';
import { InterviewsOffersService } from '../../../backend/src/services/interviews-offers-service.js';
import {
  ForbiddenError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const TABLE_NAME = 'CampusPlacementTable-test';
const CURSOR_SECRET = 'cursor_secret_test_123456';

const RECRUITER: AuthActor = {
  userId: 'rec_1',
  institutionId: 'inst_default',
  email: 'riya@acme.com',
  role: 'RECRUITER',
  accountStatus: 'ACTIVE',
};

const TPO_ADMIN: AuthActor = {
  userId: 'tpo_1',
  institutionId: 'inst_default',
  email: 'tpo@campus.edu',
  role: 'TPO_ADMIN',
  accountStatus: 'ACTIVE',
};

const STUDENT_OWNER: AuthActor = {
  userId: 'stu_1',
  institutionId: 'inst_default',
  email: 'asha@campus.edu',
  role: 'STUDENT',
  accountStatus: 'ACTIVE',
};

const OTHER_STUDENT: AuthActor = {
  userId: 'stu_2',
  institutionId: 'inst_default',
  email: 'other@campus.edu',
  role: 'STUDENT',
  accountStatus: 'ACTIVE',
};

describe('Interview Scheduling & Rescheduling Service', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('schedules an online interview with rich metadata, validates end time, and writes notification', async () => {
    ddbMock.on(GetCommand).callsFake(async (input) => {
      const sk = String(input.Key?.SK ?? '');
      const pk = String(input.Key?.PK ?? '');
      if (pk.includes('#APP#app_1') && sk === 'METADATA') {
        return {
          Item: {
            PK: 'INST#inst_default#APP#app_1',
            SK: 'METADATA',
            entityType: 'APPLICATION',
            institutionId: 'inst_default',
            applicationId: 'app_1',
            driveId: 'drv_1',
            driveTitle: 'Acme SDE 2026',
            companyName: 'Acme Corp',
            studentId: 'stu_1',
            studentName: 'Asha Sharma',
            studentEmail: 'asha@campus.edu',
            status: 'SHORTLISTED',
            version: 1,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        };
      }
      if (pk.includes('#DRIVE#drv_1') && sk === 'RECRUITER#rec_1') {
        return { Item: { recruiterId: 'rec_1', driveId: 'drv_1' } };
      }
      if (pk.includes('#DRIVE#drv_1') && sk === 'METADATA') {
        return {
          Item: {
            institutionId: 'inst_default',
            driveId: 'drv_1',
            jobRole: 'Backend Engineer',
            companyName: 'Acme Corp',
            title: 'Acme SDE 2026',
          },
        };
      }
      return { Item: undefined };
    });
    ddbMock.on(TransactWriteCommand).resolves({});

    const service = new InterviewsOffersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      cursorSecret: CURSOR_SECRET,
    });

    await expect(
      service.scheduleInterview(
        RECRUITER,
        'app_1',
        {
          roundNumber: 1,
          roundName: 'Technical Round',
          roundType: 'Technical',
          scheduledAt: '2027-01-15T05:30:00Z',
          endAt: '2027-01-15T05:00:00Z',
          timezone: 'Asia/Kolkata',
          mode: 'ONLINE',
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
        },
        'req-bad-time',
      ),
    ).rejects.toThrow(ValidationError);

    const res = await service.scheduleInterview(
      RECRUITER,
      'app_1',
      {
        roundNumber: 1,
        roundName: 'Technical Round',
        roundType: 'Technical',
        scheduledAt: '2027-01-15T04:30:00Z',
        endAt: '2027-01-15T05:15:00Z',
        timezone: 'Asia/Kolkata',
        mode: 'ONLINE',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        instructions: 'Keep government ID ready.',
        contactPerson: 'Riya HR',
        contactEmail: 'riya@acme.com',
      },
      'req-sched-1',
    );

    expect(res.interview.roundType).toBe('Technical');
    expect(res.interview.meetingUrl).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
    expect(res.interview.timezone).toBe('Asia/Kolkata');
    expect(res.application.status).toBe('INTERVIEW_SCHEDULED');

    const txItems =
      ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input
        .TransactItems ?? [];
    const notifPut = txItems.find(
      (i: { Put?: { Item?: Record<string, unknown> } }) =>
        i.Put?.Item?.entityType === 'NOTIFICATION',
    );
    expect(notifPut?.Put?.Item?.title).toBe('Interview Scheduled');
    expect(String(notifPut?.Put?.Item?.message)).toContain('Backend Engineer');
    expect(String(notifPut?.Put?.Item?.message)).toContain('Acme Corp');
  });

  it('allows TPO_ADMIN to reschedule an interview and prevents unauthorized student access', async () => {
    ddbMock.on(GetCommand).callsFake(async (input) => {
      const pk = String(input.Key?.PK ?? '');
      const sk = String(input.Key?.SK ?? '');
      if (pk.includes('#APP#app_1') && sk.startsWith('INTERVIEW#')) {
        return {
          Item: {
            PK: 'INST#inst_default#APP#app_1',
            SK: 'INTERVIEW#01#int_1',
            entityType: 'INTERVIEW',
            institutionId: 'inst_default',
            applicationId: 'app_1',
            driveId: 'drv_1',
            studentId: 'stu_1',
            interviewId: 'int_1',
            roundNumber: 1,
            roundName: 'Technical Round',
            scheduledAt: '2027-01-15T04:30:00Z',
            timezone: 'Asia/Kolkata',
            mode: 'ONLINE',
            locationOrLink: 'https://meet.google.com/abc-defg-hij',
            outcome: 'SCHEDULED',
            scheduledBy: 'rec_1',
            version: 1,
            schemaVersion: 1,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        };
      }
      if (pk.includes('#APP#app_1') && sk === 'METADATA') {
        return {
          Item: {
            PK: 'INST#inst_default#APP#app_1',
            SK: 'METADATA',
            entityType: 'APPLICATION',
            institutionId: 'inst_default',
            applicationId: 'app_1',
            driveId: 'drv_1',
            driveTitle: 'Acme SDE 2026',
            companyName: 'Acme Corp',
            studentId: 'stu_1',
            studentName: 'Asha Sharma',
            studentEmail: 'asha@campus.edu',
            status: 'INTERVIEW_SCHEDULED',
            version: 2,
          },
        };
      }
      if (pk.includes('#DRIVE#drv_1') && sk === 'METADATA') {
        return {
          Item: {
            institutionId: 'inst_default',
            driveId: 'drv_1',
            jobRole: 'Backend Engineer',
          },
        };
      }
      return { Item: undefined };
    });
    ddbMock.on(TransactWriteCommand).resolves({});
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const service = new InterviewsOffersService({
      docClient: ddbMock as unknown as DynamoDBDocumentClient,
      tableName: TABLE_NAME,
      cursorSecret: CURSOR_SECRET,
    });

    await expect(
      service.listApplicationInterviews(OTHER_STUDENT, 'app_1'),
    ).rejects.toThrow(ForbiddenError);

    const own = await service.listApplicationInterviews(STUDENT_OWNER, 'app_1');
    expect(own.items).toEqual([]);

    const rescheduled = await service.rescheduleInterview(
      TPO_ADMIN,
      'app_1',
      1,
      'int_1',
      {
        mode: 'IN_PERSON',
        venue: 'Seminar Hall B',
        address: 'Block C, Floor 2',
        scheduledAt: '2027-01-16T05:30:00Z',
        endAt: '2027-01-16T06:15:00Z',
      },
      'req-resched-1',
    );

    expect(rescheduled.interview.mode).toBe('IN_PERSON');
    expect(rescheduled.interview.venue).toBe('Seminar Hall B');
    expect(rescheduled.interview.version).toBe(2);

    const txItems =
      ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input
        .TransactItems ?? [];
    const interviewUpdate = txItems.find(
      (i: { Update?: { UpdateExpression?: string } }) =>
        typeof i.Update?.UpdateExpression === 'string',
    )?.Update;
    expect(interviewUpdate?.UpdateExpression).toContain(
      '#timezone = :timezone',
    );
    expect(interviewUpdate?.UpdateExpression).not.toMatch(
      /(?<![#:])\btimezone\s*=/,
    );
    expect(interviewUpdate?.ExpressionAttributeNames?.['#timezone']).toBe(
      'timezone',
    );
    const notifPut = txItems.find(
      (i: { Put?: { Item?: Record<string, unknown> } }) =>
        i.Put?.Item?.entityType === 'NOTIFICATION',
    );
    expect(notifPut?.Put?.Item?.title).toBe('Interview Rescheduled');
  });
});
