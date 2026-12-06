import {
  BatchGetCommand,
  DynamoDBDocumentClient,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createApplicationTransaction,
  issueOfferTransaction,
  listApplicationsByDrive,
  listApplicationsByStudent,
  listOffersByStudent,
  scheduleInterviewTransaction,
} from '../../../backend/src/repositories/application-repository.js';
import {
  createDriveWithStatsAndAudit,
  listDrivesByInstitution,
  listRecruiterAssignedDrives,
  transitionDriveStatusWithStatsAndAudit,
} from '../../../backend/src/repositories/drive-repository.js';
import {
  ConflictError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const TABLE_NAME = 'CampusPlacementTable-test';
const CURSOR_SECRET = 'phase5-test-cursor-secret-012345';

describe('Drive & Application DynamoDB repositories (GSI queries, no Scan, transactional updates)', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('creates a drive with recruiter assignments, stats increment, and audit in one transaction', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const { drive, assignments } = await createDriveWithStatsAndAudit(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        driveId: 'drv_01',
        title: 'SDE Campus Hiring',
        companyName: 'Acme Corp',
        description: 'Backend and frontend campus drive for 2027 graduates.',
        jobRole: 'SDE 1',
        location: 'Bengaluru',
        packageLpa: 18,
        minCgpa: 7.5,
        allowedBranches: ['CSE', 'IT'],
        graduationYears: [2027],
        driveDate: '2027-02-15T09:00:00Z',
        applicationDeadline: '2027-02-10T23:59:59Z',
        createdBy: 'tpo_01',
        recruiters: [
          {
            recruiterId: 'rec_01',
            recruiterName: 'Riya HR',
            recruiterEmail: 'riya@acme.com',
          },
        ],
        requestId: 'req_01',
        nowIso: '2027-01-01T10:00:00Z',
      },
    );

    expect(drive.PK).toBe('INST#inst_mit#DRIVE#drv_01');
    expect(drive.GSI1PK).toBe('INST#inst_mit#DRIVES');
    expect(drive.GSI2PK).toBe('INST#inst_mit#DRIVES#COMPANY');
    expect(drive.status).toBe('DRAFT');
    expect(assignments).toHaveLength(1);
    expect(assignments[0]?.GSI2PK).toBe(
      'INST#inst_mit#RECRUITER#rec_01#DRIVES',
    );

    const txCalls = ddbMock.commandCalls(TransactWriteCommand);
    expect(txCalls).toHaveLength(1);
    expect(txCalls[0]!.args[0].input.TransactItems).toHaveLength(4);
  });

  it('queries institution drives via GSI1 (status/date) and GSI2 (company prefix) with zero FilterExpression', async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({
        Items: [{ driveId: 'drv_01', companyName: 'Acme Corp' }],
        LastEvaluatedKey: { PK: 'INST#inst_mit#DRIVE#drv_01', SK: 'METADATA' },
      })
      .resolvesOnce({
        Items: [{ driveId: 'drv_02', companyName: 'Zeta Labs' }],
      });

    const page1 = await listDrivesByInstitution(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        status: 'OPEN',
        dateFrom: '2027-02-01T00:00:00Z',
        dateTo: '2027-03-01T00:00:00Z',
        limit: 10,
        cursorSecret: CURSOR_SECRET,
      },
    );
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).toBeDefined();

    // Tampering cursor or switching institution must fail signature/partition verification
    await expect(
      listDrivesByInstitution(
        ddbMock as unknown as DynamoDBDocumentClient,
        TABLE_NAME,
        {
          institutionId: 'inst_other',
          status: 'OPEN',
          limit: 10,
          cursor: page1.nextCursor,
          cursorSecret: CURSOR_SECRET,
        },
      ),
    ).rejects.toThrow(ValidationError);

    const companyPage = await listDrivesByInstitution(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        company: 'Zeta',
        limit: 10,
        cursorSecret: CURSOR_SECRET,
      },
    );
    expect(companyPage.items).toHaveLength(1);

    const queries = ddbMock.commandCalls(QueryCommand);
    expect(queries[0]!.args[0].input.IndexName).toBe('GSI1');
    expect(queries[0]!.args[0].input.FilterExpression).toBeUndefined();
    expect(queries[1]!.args[0].input.IndexName).toBe('GSI2');
    expect(queries[1]!.args[0].input.FilterExpression).toBeUndefined();
  });

  it('lists recruiter assigned drives via GSI2 and BatchGetCommand without Scan', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [{ driveId: 'drv_01', recruiterId: 'rec_01' }],
    });
    ddbMock.on(BatchGetCommand).resolves({
      Responses: {
        [TABLE_NAME]: [{ driveId: 'drv_01', title: 'SDE Campus Hiring' }],
      },
    });

    const res = await listRecruiterAssignedDrives(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        recruiterId: 'rec_01',
        limit: 20,
        cursorSecret: CURSOR_SECRET,
      },
    );

    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.driveId).toBe('drv_01');
  });

  it('transitions drive status transactionally and rejects illegal transitions', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});
    const draftDrive = {
      PK: 'INST#inst_mit#DRIVE#drv_01',
      SK: 'METADATA',
      GSI1PK: 'INST#inst_mit#DRIVES',
      GSI1SK: 'STATUS#DRAFT#DATE#2027-02-15T09:00:00Z#DRIVE#drv_01',
      GSI2PK: 'INST#inst_mit#DRIVES#COMPANY',
      GSI2SK: 'COMPANY#acme corp#DRIVE#drv_01',
      entityType: 'DRIVE' as const,
      institutionId: 'inst_mit',
      driveId: 'drv_01',
      title: 'SDE',
      companyName: 'Acme Corp',
      description: 'Campus placement drive.',
      jobRole: 'SDE',
      location: 'Bengaluru',
      packageLpa: 18,
      minCgpa: 7,
      allowedBranches: ['CSE'],
      graduationYears: [2027],
      driveDate: '2027-02-15T09:00:00Z',
      applicationDeadline: '2027-02-10T23:59:59Z',
      status: 'DRAFT' as const,
      createdBy: 'tpo_01',
      version: 1,
      schemaVersion: 1,
      createdAt: '2027-01-01T10:00:00Z',
      updatedAt: '2027-01-01T10:00:00Z',
    };

    const opened = await transitionDriveStatusWithStatsAndAudit(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        existing: draftDrive,
        toStatus: 'OPEN',
        actorId: 'tpo_01',
        requestId: 'req_02',
        nowIso: '2027-01-02T10:00:00Z',
      },
    );
    expect(opened.status).toBe('OPEN');
    expect(opened.version).toBe(2);

    await expect(
      transitionDriveStatusWithStatsAndAudit(
        ddbMock as unknown as DynamoDBDocumentClient,
        TABLE_NAME,
        {
          existing: draftDrive,
          toStatus: 'COMPLETED',
          actorId: 'tpo_01',
          requestId: 'req_03',
          nowIso: '2027-01-02T10:00:00Z',
        },
      ),
    ).rejects.toThrow(ConflictError);
  });

  it('creates applications, queries student/drive GSIs, schedules interviews, and issues offers atomically', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({ Items: [{ applicationId: 'app_01', status: 'APPLIED' }] })
      .resolvesOnce({ Items: [{ applicationId: 'app_01', status: 'APPLIED' }] })
      .resolvesOnce({ Items: [{ offerId: 'off_01', status: 'ISSUED' }] });

    const app = await createApplicationTransaction(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        applicationId: 'app_01',
        driveId: 'drv_01',
        driveTitle: 'SDE 2027',
        companyName: 'Acme Corp',
        studentId: 'stu_01',
        studentName: 'Asha Sharma',
        studentEmail: 'asha@mit.edu',
        studentBranch: 'CSE',
        studentCgpa: 8.6,
        graduationYear: 2027,
        requestId: 'req_app_1',
        createdAtIso: '2027-01-05T10:00:00Z',
      },
    );
    expect(app.GSI1PK).toBe('INST#inst_mit#STUDENT#stu_01#APPS');
    expect(app.GSI2PK).toBe('INST#inst_mit#DRIVE#drv_01#APPS');

    const byStu = await listApplicationsByStudent(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        studentId: 'stu_01',
        status: 'APPLIED',
        limit: 20,
        cursorSecret: CURSOR_SECRET,
      },
    );
    const byDrive = await listApplicationsByDrive(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        driveId: 'drv_01',
        status: 'APPLIED',
        limit: 20,
        cursorSecret: CURSOR_SECRET,
      },
    );
    expect(byStu.items).toHaveLength(1);
    expect(byDrive.items).toHaveLength(1);

    const shortlisted = { ...app, status: 'SHORTLISTED' as const, version: 2 };
    const { interview, application: afterInterview } =
      await scheduleInterviewTransaction(
        ddbMock as unknown as DynamoDBDocumentClient,
        TABLE_NAME,
        {
          application: shortlisted,
          interviewId: 'int_01',
          roundNumber: 1,
          roundName: 'Tech Round',
          scheduledAt: '2027-02-20T10:00:00Z',
          mode: 'ONLINE',
          locationOrLink: 'https://meet.example.com/101',
          scheduledBy: 'rec_01',
          requestId: 'req_int_1',
          nowIso: '2027-01-10T10:00:00Z',
        },
      );
    expect(interview.SK).toBe('INTERVIEW#001#int_01');
    expect(afterInterview.status).toBe('INTERVIEW_SCHEDULED');

    const selected = {
      ...afterInterview,
      status: 'SELECTED' as const,
      version: 4,
    };
    const { offer, application: afterOffer } = await issueOfferTransaction(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        application: selected,
        offerId: 'off_01',
        roleTitle: 'SDE 1',
        ctcLpa: 18,
        joiningDate: '2027-07-01',
        issuedBy: 'rec_01',
        requestId: 'req_off_1',
        nowIso: '2027-01-20T10:00:00Z',
      },
    );
    expect(offer.SK).toBe('OFFER');
    expect(offer.GSI1PK).toBe('INST#inst_mit#STUDENT#stu_01#OFFERS');
    expect(afterOffer.status).toBe('OFFER_ISSUED');

    const offers = await listOffersByStudent(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        institutionId: 'inst_mit',
        studentId: 'stu_01',
        limit: 20,
        cursorSecret: CURSOR_SECRET,
      },
    );
    expect(offers.items).toHaveLength(1);
  });
});
