import crypto from 'node:crypto';
import {
  GetCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type {
  ApplicationRecord,
  InterviewRecord,
  InterviewRoundType,
  OfferRecord,
} from '../domain/placement.js';
import {
  APPLICATION_TRANSITIONS,
  INTERVIEW_TRANSITIONS,
  OFFER_TRANSITIONS,
  assertValidTransition,
  type ApplicationStatus,
  type InterviewOutcome,
  type OfferStatus,
} from '../domain/statuses.js';
import { buildAuditItem } from './audit-repository.js';
import {
  buildApplicationCreateWithStatsTransactionItems,
  buildApplicationStatusUpdateWithStatsTransactionItems,
  buildNotificationCreateTransactionItems,
} from './base-repository.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import { executeTransaction, type TransactItem } from './dynamodb-client.js';
import {
  applicantGuardKeys,
  applicationGsiKeys,
  applicationKeys,
  interviewKeys,
  offerGsi1Keys,
  offerKeys,
} from './keys.js';

export async function getApplicationById(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  applicationId: string,
): Promise<ApplicationRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: applicationKeys(institutionId, applicationId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as ApplicationRecord | undefined) ?? null;
}

export async function getApplicantGuard(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  driveId: string,
  studentId: string,
): Promise<{ applicationId: string } | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: applicantGuardKeys(institutionId, driveId, studentId),
      ConsistentRead: true,
    }),
  );
  const applicationId = res?.Item?.applicationId;
  return typeof applicationId === 'string' && applicationId.length > 0
    ? { applicationId }
    : null;
}

export async function listApplicationsByStudent(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    studentId: string;
    status?: ApplicationStatus;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: ApplicationRecord[]; nextCursor?: string }> {
  const gsi1Pk = `INST#${input.institutionId}#STUDENT#${input.studentId}#APPS`;
  const skPrefix = input.status ? `STATUS#${input.status}#` : 'STATUS#';
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'GSI1',
        partitionKey: gsi1Pk,
        secret: input.cursorSecret,
      })
    : undefined;

  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': gsi1Pk,
        ':skPrefix': skPrefix,
      },
      ScanIndexForward: false,
      Limit: input.limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const nextCursor = res.LastEvaluatedKey
    ? encodeSignedCursor({
        index: 'GSI1',
        partitionKey: gsi1Pk,
        lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
        secret: input.cursorSecret,
      })
    : undefined;

  return {
    items: (res.Items as ApplicationRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function listApplicationsByDrive(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    driveId: string;
    status?: ApplicationStatus;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: ApplicationRecord[]; nextCursor?: string }> {
  const gsi2Pk = `INST#${input.institutionId}#DRIVE#${input.driveId}#APPS`;
  const skPrefix = input.status ? `STATUS#${input.status}#` : 'STATUS#';
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'GSI2',
        partitionKey: gsi2Pk,
        secret: input.cursorSecret,
      })
    : undefined;

  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': gsi2Pk,
        ':skPrefix': skPrefix,
      },
      ScanIndexForward: false,
      Limit: input.limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const nextCursor = res.LastEvaluatedKey
    ? encodeSignedCursor({
        index: 'GSI2',
        partitionKey: gsi2Pk,
        lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
        secret: input.cursorSecret,
      })
    : undefined;

  return {
    items: (res.Items as ApplicationRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function createApplicationTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    applicationId: string;
    driveId: string;
    driveTitle: string;
    companyName: string;
    studentId: string;
    studentName: string;
    studentEmail: string;
    studentBranch?: string;
    studentCgpa?: number;
    graduationYear?: number;
    resumeKey?: string;
    coverNote?: string;
    requestId: string;
    createdAtIso: string;
  },
): Promise<ApplicationRecord> {
  const baseItems = buildApplicationCreateWithStatsTransactionItems(tableName, {
    institutionId: input.institutionId,
    applicationId: input.applicationId,
    driveId: input.driveId,
    studentId: input.studentId,
    createdAtIso: input.createdAtIso,
    resumeKey: input.resumeKey ?? '',
  });

  const gsiKeys = applicationGsiKeys({
    institutionId: input.institutionId,
    applicationId: input.applicationId,
    driveId: input.driveId,
    studentId: input.studentId,
    status: 'APPLIED',
    createdAtIso: input.createdAtIso,
  });

  const application: ApplicationRecord = {
    ...applicationKeys(input.institutionId, input.applicationId),
    ...gsiKeys,
    entityType: 'APPLICATION',
    institutionId: input.institutionId,
    applicationId: input.applicationId,
    driveId: input.driveId,
    driveTitle: input.driveTitle,
    companyName: input.companyName,
    studentId: input.studentId,
    studentName: input.studentName,
    studentEmail: input.studentEmail,
    ...(input.studentBranch !== undefined
      ? { studentBranch: input.studentBranch }
      : {}),
    ...(input.studentCgpa !== undefined
      ? { studentCgpa: input.studentCgpa }
      : {}),
    ...(input.graduationYear !== undefined
      ? { graduationYear: input.graduationYear }
      : {}),
    status: 'APPLIED',
    ...(input.resumeKey !== undefined ? { resumeKey: input.resumeKey } : {}),
    ...(input.coverNote !== undefined ? { coverNote: input.coverNote } : {}),
    version: 1,
    schemaVersion: 1,
    createdAt: input.createdAtIso,
    updatedAt: input.createdAtIso,
  };

  // Replace item #1 (application Put) with enriched snapshot fields while keeping guard & stats intact.
  const enrichedPut: TransactItem = {
    Put: {
      TableName: tableName,
      Item: application,
      ConditionExpression: 'attribute_not_exists(PK)',
    },
  };

  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'APPLICATION',
    entityId: input.applicationId,
    actorId: input.studentId,
    action: 'APPLICATION_SUBMITTED',
    requestId: input.requestId,
    summary: `Student ${input.studentId} applied to drive ${input.driveId}`,
    createdAtIso: input.createdAtIso,
  });

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.institutionId,
    userId: input.studentId,
    notificationId: crypto.randomUUID(),
    title: 'Application Submitted',
    message: `Your application for ${input.driveTitle} (${input.companyName}) has been submitted.`,
    createdAtIso: input.createdAtIso,
  });

  await executeTransaction(docClient, [
    baseItems[0]!,
    enrichedPut,
    baseItems[2]!,
    baseItems[3]!,
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return application;
}

export async function updateApplicationStatusTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: ApplicationRecord;
    toStatus: ApplicationStatus;
    actorId: string;
    notes?: string;
    withdrawnReason?: string;
    requestId: string;
    nowIso: string;
  },
): Promise<ApplicationRecord> {
  const txItems = buildApplicationStatusUpdateWithStatsTransactionItems(
    tableName,
    {
      institutionId: input.existing.institutionId,
      applicationId: input.existing.applicationId,
      driveId: input.existing.driveId,
      studentId: input.existing.studentId,
      fromStatus: input.existing.status,
      toStatus: input.toStatus,
      expectedVersion: input.existing.version,
      createdAtIso: input.existing.createdAt,
      updatedAtIso: input.nowIso,
    },
  );

  const appUpdate = txItems[0]?.Update;
  if (appUpdate && (input.notes || input.withdrawnReason)) {
    const extraSets: string[] = [];
    const values = (appUpdate.ExpressionAttributeValues ??= {});
    if (input.notes) {
      extraSets.push('statusNotes = :statusNotes');
      values[':statusNotes'] = input.notes;
    }
    if (input.withdrawnReason) {
      extraSets.push('withdrawnReason = :withdrawnReason');
      values[':withdrawnReason'] = input.withdrawnReason;
    }
    appUpdate.UpdateExpression = `${appUpdate.UpdateExpression}, ${extraSets.join(', ')}`;
  }

  const nextGsi = applicationGsiKeys({
    institutionId: input.existing.institutionId,
    applicationId: input.existing.applicationId,
    driveId: input.existing.driveId,
    studentId: input.existing.studentId,
    status: input.toStatus,
    createdAtIso: input.existing.createdAt,
  });

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'APPLICATION',
    entityId: input.existing.applicationId,
    actorId: input.actorId,
    action:
      input.toStatus === 'WITHDRAWN'
        ? 'APPLICATION_WITHDRAWN'
        : 'APPLICATION_STATUS_UPDATED',
    requestId: input.requestId,
    summary: `Application status ${input.existing.status} -> ${input.toStatus}${input.notes ? ` (${input.notes})` : input.withdrawnReason ? ` (${input.withdrawnReason})` : ''}`,
    createdAtIso: input.nowIso,
  });

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.existing.institutionId,
    userId: input.existing.studentId,
    notificationId: crypto.randomUUID(),
    title: `Application ${input.toStatus}`,
    message: `Your application for ${input.existing.driveTitle} (${input.existing.companyName}) is now ${input.toStatus}.`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    ...txItems,
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return {
    ...input.existing,
    status: input.toStatus,
    GSI1SK: nextGsi.GSI1SK,
    GSI2SK: nextGsi.GSI2SK,
    ...(input.notes !== undefined ? { statusNotes: input.notes } : {}),
    ...(input.withdrawnReason !== undefined
      ? { withdrawnReason: input.withdrawnReason }
      : {}),
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function getInterviewByKey(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  applicationId: string,
  roundNumber: number,
  interviewId: string,
): Promise<InterviewRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: interviewKeys(
        institutionId,
        applicationId,
        roundNumber,
        interviewId,
      ),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as InterviewRecord | undefined) ?? null;
}

export async function listInterviewsByApplication(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  applicationId: string,
): Promise<InterviewRecord[]> {
  const appKey = applicationKeys(institutionId, applicationId);
  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': appKey.PK,
        ':skPrefix': 'INTERVIEW#',
      },
      ScanIndexForward: true,
    }),
  );
  return (res.Items as InterviewRecord[] | undefined) ?? [];
}

function formatInterviewScheduleSummary(
  scheduledAt: string,
  endAt?: string,
  timeZone = 'Asia/Kolkata',
): string {
  const start = new Date(scheduledAt);
  if (Number.isNaN(start.getTime())) {
    return scheduledAt;
  }
  const safeTz = (() => {
    try {
      new Intl.DateTimeFormat('en-IN', { timeZone }).format(start);
      return timeZone;
    } catch {
      return 'UTC';
    }
  })();

  const dateStr = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: safeTz,
  }).format(start);
  const startStr = new Intl.DateTimeFormat('en-IN', {
    timeStyle: 'short',
    timeZone: safeTz,
  }).format(start);

  if (endAt) {
    const end = new Date(endAt);
    if (!Number.isNaN(end.getTime())) {
      const endStr = new Intl.DateTimeFormat('en-IN', {
        timeStyle: 'short',
        timeZone: safeTz,
      }).format(end);
      return `${dateStr}, ${startStr} - ${endStr} (${safeTz})`;
    }
  }
  return `${dateStr}, ${startStr} (${safeTz})`;
}

export async function scheduleInterviewTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    application: ApplicationRecord;
    interviewId: string;
    roundNumber: number;
    roundName: string;
    roundType?: InterviewRoundType;
    scheduledAt: string;
    endAt?: string;
    timezone?: string;
    mode: 'ONLINE' | 'IN_PERSON';
    locationOrLink: string;
    meetingUrl?: string;
    venue?: string;
    address?: string;
    instructions?: string;
    contactPerson?: string;
    contactEmail?: string;
    jobRole?: string;
    scheduledBy: string;
    requestId: string;
    nowIso: string;
  },
): Promise<{ interview: InterviewRecord; application: ApplicationRecord }> {
  assertValidTransition(
    APPLICATION_TRANSITIONS,
    input.application.status,
    'INTERVIEW_SCHEDULED',
    'Application',
  );

  const key = interviewKeys(
    input.application.institutionId,
    input.application.applicationId,
    input.roundNumber,
    input.interviewId,
  );

  const tz = input.timezone?.trim() || 'Asia/Kolkata';

  const interview: InterviewRecord = {
    ...key,
    entityType: 'INTERVIEW',
    institutionId: input.application.institutionId,
    applicationId: input.application.applicationId,
    driveId: input.application.driveId,
    studentId: input.application.studentId,
    interviewId: input.interviewId,
    roundNumber: input.roundNumber,
    roundName: input.roundName.trim(),
    ...(input.roundType !== undefined ? { roundType: input.roundType } : {}),
    scheduledAt: input.scheduledAt,
    ...(input.endAt !== undefined ? { endAt: input.endAt } : {}),
    timezone: tz,
    mode: input.mode,
    locationOrLink: input.locationOrLink.trim(),
    ...(input.meetingUrl !== undefined
      ? { meetingUrl: input.meetingUrl.trim() }
      : {}),
    ...(input.venue !== undefined ? { venue: input.venue.trim() } : {}),
    ...(input.address !== undefined ? { address: input.address.trim() } : {}),
    ...(input.instructions !== undefined
      ? { instructions: input.instructions.trim() }
      : {}),
    ...(input.contactPerson !== undefined
      ? { contactPerson: input.contactPerson.trim() }
      : {}),
    ...(input.contactEmail !== undefined
      ? { contactEmail: input.contactEmail.trim() }
      : {}),
    companyName: input.application.companyName,
    driveTitle: input.application.driveTitle,
    ...(input.jobRole !== undefined ? { jobRole: input.jobRole } : {}),
    studentName: input.application.studentName,
    studentEmail: input.application.studentEmail,
    outcome: 'SCHEDULED',
    scheduledBy: input.scheduledBy,
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  let appTxItems: TransactItem[];
  let updatedApplication: ApplicationRecord;

  if (input.application.status !== 'INTERVIEW_SCHEDULED') {
    appTxItems = buildApplicationStatusUpdateWithStatsTransactionItems(
      tableName,
      {
        institutionId: input.application.institutionId,
        applicationId: input.application.applicationId,
        driveId: input.application.driveId,
        studentId: input.application.studentId,
        fromStatus: input.application.status,
        toStatus: 'INTERVIEW_SCHEDULED',
        expectedVersion: input.application.version,
        createdAtIso: input.application.createdAt,
        updatedAtIso: input.nowIso,
      },
    );
    const nextGsi = applicationGsiKeys({
      institutionId: input.application.institutionId,
      applicationId: input.application.applicationId,
      driveId: input.application.driveId,
      studentId: input.application.studentId,
      status: 'INTERVIEW_SCHEDULED',
      createdAtIso: input.application.createdAt,
    });
    updatedApplication = {
      ...input.application,
      status: 'INTERVIEW_SCHEDULED',
      GSI1SK: nextGsi.GSI1SK,
      GSI2SK: nextGsi.GSI2SK,
      version: input.application.version + 1,
      updatedAt: input.nowIso,
    };
  } else {
    appTxItems = [
      {
        Update: {
          TableName: tableName,
          Key: applicationKeys(
            input.application.institutionId,
            input.application.applicationId,
          ),
          UpdateExpression: 'SET updatedAt = :now, #version = #version + :one',
          ConditionExpression:
            'attribute_exists(PK) AND #status = :expectedStatus AND #version = :expectedVersion',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#version': 'version',
          },
          ExpressionAttributeValues: {
            ':expectedStatus': 'INTERVIEW_SCHEDULED',
            ':expectedVersion': input.application.version,
            ':now': input.nowIso,
            ':one': 1,
          },
        },
      },
    ];
    updatedApplication = {
      ...input.application,
      version: input.application.version + 1,
      updatedAt: input.nowIso,
    };
  }

  const auditItem = buildAuditItem({
    institutionId: input.application.institutionId,
    entityType: 'INTERVIEW',
    entityId: input.interviewId,
    actorId: input.scheduledBy,
    action: 'INTERVIEW_SCHEDULED',
    requestId: input.requestId,
    summary: `Scheduled round ${input.roundNumber} (${interview.roundName}) for application ${input.application.applicationId}`,
    createdAtIso: input.nowIso,
  });

  const scheduleSummary = formatInterviewScheduleSummary(
    input.scheduledAt,
    input.endAt,
    tz,
  );
  const roleLabel = input.jobRole
    ? `${input.jobRole} (${input.application.companyName})`
    : `${input.application.driveTitle} (${input.application.companyName})`;

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.application.institutionId,
    userId: input.application.studentId,
    notificationId: `intsched-${input.interviewId}`,
    title: 'Interview Scheduled',
    message: `Round ${input.roundNumber} (${interview.roundName}) for ${roleLabel} is scheduled for ${scheduleSummary}.`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Put: {
        TableName: tableName,
        Item: interview,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...appTxItems,
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return { interview, application: updatedApplication };
}

export async function rescheduleInterviewTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: InterviewRecord;
    application: ApplicationRecord;
    jobRole?: string;
    updates: {
      roundName?: string;
      roundType?: InterviewRoundType;
      scheduledAt?: string;
      endAt?: string;
      timezone?: string;
      mode?: 'ONLINE' | 'IN_PERSON';
      locationOrLink?: string;
      meetingUrl?: string;
      venue?: string;
      address?: string;
      instructions?: string;
      contactPerson?: string;
      contactEmail?: string;
      outcome?: InterviewOutcome;
    };
    updatedBy: string;
    requestId: string;
    nowIso: string;
  },
): Promise<InterviewRecord> {
  const key = interviewKeys(
    input.existing.institutionId,
    input.existing.applicationId,
    input.existing.roundNumber,
    input.existing.interviewId,
  );

  const nextScheduledAt =
    input.updates.scheduledAt ?? input.existing.scheduledAt;
  const nextEndAt = input.updates.endAt ?? input.existing.endAt;
  const nextTimezone =
    input.updates.timezone ?? input.existing.timezone ?? 'Asia/Kolkata';
  const nextMode = input.updates.mode ?? input.existing.mode;
  const nextRoundName = input.updates.roundName ?? input.existing.roundName;
  const nextOutcome = input.updates.outcome ?? input.existing.outcome;

  const nextLocationOrLink =
    input.updates.locationOrLink ??
    (nextMode === 'ONLINE'
      ? (input.updates.meetingUrl ??
        input.existing.meetingUrl ??
        input.existing.locationOrLink)
      : (input.updates.venue ??
        input.existing.venue ??
        input.existing.locationOrLink));

  const names: Record<string, string> = {
    '#roundName': 'roundName',
    '#scheduledAt': 'scheduledAt',
    '#timezone': 'timezone',
    '#mode': 'mode',
    '#locationOrLink': 'locationOrLink',
    '#outcome': 'outcome',
    '#companyName': 'companyName',
    '#driveTitle': 'driveTitle',
    '#studentName': 'studentName',
    '#studentEmail': 'studentEmail',
    '#updatedAt': 'updatedAt',
    '#version': 'version',
  };

  const setParts: string[] = [
    '#roundName = :roundName',
    '#scheduledAt = :scheduledAt',
    '#timezone = :timezone',
    '#mode = :mode',
    '#locationOrLink = :locationOrLink',
    '#outcome = :outcome',
    '#companyName = :companyName',
    '#driveTitle = :driveTitle',
    '#studentName = :studentName',
    '#studentEmail = :studentEmail',
    '#updatedAt = :now',
    '#version = #version + :one',
  ];
  const values: Record<string, unknown> = {
    ':roundName': nextRoundName.trim(),
    ':scheduledAt': nextScheduledAt,
    ':timezone': nextTimezone,
    ':mode': nextMode,
    ':locationOrLink': nextLocationOrLink.trim(),
    ':outcome': nextOutcome,
    ':companyName': input.application.companyName,
    ':driveTitle': input.application.driveTitle,
    ':studentName': input.application.studentName,
    ':studentEmail': input.application.studentEmail,
    ':now': input.nowIso,
    ':expectedVersion': input.existing.version,
    ':one': 1,
  };

  const optionalFields: Array<
    [keyof typeof input.updates, string, string | undefined]
  > = [
    ['roundType', 'roundType', input.updates.roundType],
    ['endAt', 'endAt', input.updates.endAt],
    ['meetingUrl', 'meetingUrl', input.updates.meetingUrl?.trim()],
    ['venue', 'venue', input.updates.venue?.trim()],
    ['address', 'address', input.updates.address?.trim()],
    ['instructions', 'instructions', input.updates.instructions?.trim()],
    ['contactPerson', 'contactPerson', input.updates.contactPerson?.trim()],
    ['contactEmail', 'contactEmail', input.updates.contactEmail?.trim()],
  ];

  for (const [, attr, val] of optionalFields) {
    if (val !== undefined) {
      names[`#${attr}`] = attr;
      setParts.push(`#${attr} = :${attr}`);
      values[`:${attr}`] = val;
    }
  }
  if (input.jobRole !== undefined) {
    names['#jobRole'] = 'jobRole';
    setParts.push('#jobRole = :jobRole');
    values[':jobRole'] = input.jobRole;
  }

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'INTERVIEW',
    entityId: input.existing.interviewId,
    actorId: input.updatedBy,
    action: 'INTERVIEW_RESCHEDULED',
    requestId: input.requestId,
    summary: `Updated/rescheduled interview round ${input.existing.roundNumber} (${nextRoundName})`,
    createdAtIso: input.nowIso,
  });

  const scheduleSummary = formatInterviewScheduleSummary(
    nextScheduledAt,
    nextEndAt,
    nextTimezone,
  );
  const roleLabel = input.jobRole
    ? `${input.jobRole} (${input.application.companyName})`
    : `${input.application.driveTitle} (${input.application.companyName})`;

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.existing.institutionId,
    userId: input.existing.studentId,
    notificationId: `intresched-${input.existing.interviewId}-v${input.existing.version + 1}`,
    title: 'Interview Rescheduled',
    message: `Round ${input.existing.roundNumber} (${nextRoundName}) for ${roleLabel} was updated to ${scheduleSummary}.`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: key,
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression:
          'attribute_exists(PK) AND #version = :expectedVersion',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return {
    ...input.existing,
    roundName: nextRoundName.trim(),
    scheduledAt: nextScheduledAt,
    timezone: nextTimezone,
    mode: nextMode,
    locationOrLink: nextLocationOrLink.trim(),
    outcome: nextOutcome,
    companyName: input.application.companyName,
    driveTitle: input.application.driveTitle,
    studentName: input.application.studentName,
    studentEmail: input.application.studentEmail,
    ...(input.updates.roundType !== undefined
      ? { roundType: input.updates.roundType }
      : {}),
    ...(input.updates.endAt !== undefined
      ? { endAt: input.updates.endAt }
      : {}),
    ...(input.updates.meetingUrl !== undefined
      ? { meetingUrl: input.updates.meetingUrl.trim() }
      : {}),
    ...(input.updates.venue !== undefined
      ? { venue: input.updates.venue.trim() }
      : {}),
    ...(input.updates.address !== undefined
      ? { address: input.updates.address.trim() }
      : {}),
    ...(input.updates.instructions !== undefined
      ? { instructions: input.updates.instructions.trim() }
      : {}),
    ...(input.updates.contactPerson !== undefined
      ? { contactPerson: input.updates.contactPerson.trim() }
      : {}),
    ...(input.updates.contactEmail !== undefined
      ? { contactEmail: input.updates.contactEmail.trim() }
      : {}),
    ...(input.jobRole !== undefined ? { jobRole: input.jobRole } : {}),
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function evaluateInterviewWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: InterviewRecord;
    outcome: InterviewOutcome;
    feedback?: string;
    evaluatedBy: string;
    requestId: string;
    nowIso: string;
  },
): Promise<InterviewRecord> {
  assertValidTransition(
    INTERVIEW_TRANSITIONS,
    input.existing.outcome,
    input.outcome,
    'Interview',
  );

  const key = interviewKeys(
    input.existing.institutionId,
    input.existing.applicationId,
    input.existing.roundNumber,
    input.existing.interviewId,
  );

  const setParts = [
    'outcome = :outcome',
    'evaluatedBy = :evaluatedBy',
    'updatedAt = :now',
    '#version = #version + :one',
  ];
  const values: Record<string, unknown> = {
    ':outcome': input.outcome,
    ':expectedOutcome': input.existing.outcome,
    ':evaluatedBy': input.evaluatedBy,
    ':now': input.nowIso,
    ':expectedVersion': input.existing.version,
    ':one': 1,
  };
  if (input.feedback !== undefined) {
    setParts.push('feedback = :feedback');
    values[':feedback'] = input.feedback;
  }

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'INTERVIEW',
    entityId: input.existing.interviewId,
    actorId: input.evaluatedBy,
    action: 'INTERVIEW_EVALUATED',
    requestId: input.requestId,
    summary: `Interview round ${input.existing.roundNumber} outcome -> ${input.outcome}`,
    createdAtIso: input.nowIso,
  });

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.existing.institutionId,
    userId: input.existing.studentId,
    notificationId: crypto.randomUUID(),
    title: 'Interview Result Updated',
    message: `Round ${input.existing.roundNumber} (${input.existing.roundName}) was marked ${input.outcome}.`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: key,
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression:
          'attribute_exists(PK) AND outcome = :expectedOutcome AND #version = :expectedVersion',
        ExpressionAttributeNames: { '#version': 'version' },
        ExpressionAttributeValues: values,
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return {
    ...input.existing,
    outcome: input.outcome,
    evaluatedBy: input.evaluatedBy,
    ...(input.feedback !== undefined ? { feedback: input.feedback } : {}),
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function getOfferByApplication(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  applicationId: string,
): Promise<OfferRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: offerKeys(institutionId, applicationId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as OfferRecord | undefined) ?? null;
}

export async function listOffersByStudent(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    studentId: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: OfferRecord[]; nextCursor?: string }> {
  const gsi1Pk = `INST#${input.institutionId}#STUDENT#${input.studentId}#OFFERS`;
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'GSI1',
        partitionKey: gsi1Pk,
        secret: input.cursorSecret,
      })
    : undefined;

  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': gsi1Pk,
        ':skPrefix': 'ISSUED#',
      },
      ScanIndexForward: false,
      Limit: input.limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const nextCursor = res.LastEvaluatedKey
    ? encodeSignedCursor({
        index: 'GSI1',
        partitionKey: gsi1Pk,
        lastEvaluatedKey: res.LastEvaluatedKey as Record<string, string>,
        secret: input.cursorSecret,
      })
    : undefined;

  return {
    items: (res.Items as OfferRecord[] | undefined) ?? [],
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function issueOfferTransaction(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    application: ApplicationRecord;
    offerId: string;
    roleTitle: string;
    ctcLpa: number;
    joiningDate: string;
    note?: string;
    issuedBy: string;
    requestId: string;
    nowIso: string;
  },
): Promise<{ offer: OfferRecord; application: ApplicationRecord }> {
  const appTxItems = buildApplicationStatusUpdateWithStatsTransactionItems(
    tableName,
    {
      institutionId: input.application.institutionId,
      applicationId: input.application.applicationId,
      driveId: input.application.driveId,
      studentId: input.application.studentId,
      fromStatus: input.application.status,
      toStatus: 'OFFER_ISSUED',
      expectedVersion: input.application.version,
      createdAtIso: input.application.createdAt,
      updatedAtIso: input.nowIso,
    },
  );

  const offer: OfferRecord = {
    ...offerKeys(
      input.application.institutionId,
      input.application.applicationId,
    ),
    ...offerGsi1Keys({
      institutionId: input.application.institutionId,
      studentId: input.application.studentId,
      issuedAtIso: input.nowIso,
      offerId: input.offerId,
    }),
    entityType: 'OFFER',
    institutionId: input.application.institutionId,
    offerId: input.offerId,
    applicationId: input.application.applicationId,
    driveId: input.application.driveId,
    studentId: input.application.studentId,
    companyName: input.application.companyName,
    roleTitle: input.roleTitle.trim(),
    ctcLpa: input.ctcLpa,
    joiningDate: input.joiningDate,
    status: 'ISSUED',
    issuedBy: input.issuedBy,
    issuedAt: input.nowIso,
    ...(input.note !== undefined ? { note: input.note } : {}),
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  const nextGsi = applicationGsiKeys({
    institutionId: input.application.institutionId,
    applicationId: input.application.applicationId,
    driveId: input.application.driveId,
    studentId: input.application.studentId,
    status: 'OFFER_ISSUED',
    createdAtIso: input.application.createdAt,
  });

  const auditItem = buildAuditItem({
    institutionId: input.application.institutionId,
    entityType: 'OFFER',
    entityId: input.offerId,
    actorId: input.issuedBy,
    action: 'OFFER_ISSUED',
    requestId: input.requestId,
    summary: `Issued offer ${input.offerId} (${offer.roleTitle}, ${offer.ctcLpa} LPA) for application ${input.application.applicationId}`,
    createdAtIso: input.nowIso,
  });

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.application.institutionId,
    userId: input.application.studentId,
    notificationId: crypto.randomUUID(),
    title: 'Offer Issued',
    message: `Congratulations! ${input.application.companyName} issued an offer for ${offer.roleTitle} (${offer.ctcLpa} LPA).`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Put: {
        TableName: tableName,
        Item: offer,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...appTxItems,
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return {
    offer,
    application: {
      ...input.application,
      status: 'OFFER_ISSUED',
      GSI1SK: nextGsi.GSI1SK,
      GSI2SK: nextGsi.GSI2SK,
      version: input.application.version + 1,
      updatedAt: input.nowIso,
    },
  };
}

export async function respondOfferWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existingOffer: OfferRecord;
    toStatus: OfferStatus;
    actorId: string;
    responseNote?: string;
    requestId: string;
    nowIso: string;
  },
): Promise<OfferRecord> {
  assertValidTransition(
    OFFER_TRANSITIONS,
    input.existingOffer.status,
    input.toStatus,
    'Offer',
  );

  const setParts = [
    '#status = :toStatus',
    'respondedAt = :now',
    'updatedAt = :now',
    '#version = #version + :one',
  ];
  const values: Record<string, unknown> = {
    ':fromStatus': input.existingOffer.status,
    ':toStatus': input.toStatus,
    ':now': input.nowIso,
    ':expectedVersion': input.existingOffer.version,
    ':one': 1,
  };
  if (input.responseNote !== undefined) {
    setParts.push('responseNote = :responseNote');
    values[':responseNote'] = input.responseNote;
  }

  const auditItem = buildAuditItem({
    institutionId: input.existingOffer.institutionId,
    entityType: 'OFFER',
    entityId: input.existingOffer.offerId,
    actorId: input.actorId,
    action: 'OFFER_STATUS_UPDATED',
    requestId: input.requestId,
    summary: `Offer ${input.existingOffer.offerId} transitioned ${input.existingOffer.status} -> ${input.toStatus}`,
    createdAtIso: input.nowIso,
  });

  const notifItems = buildNotificationCreateTransactionItems(tableName, {
    institutionId: input.existingOffer.institutionId,
    userId: input.existingOffer.studentId,
    notificationId: crypto.randomUUID(),
    title: `Offer ${input.toStatus}`,
    message: `Your offer from ${input.existingOffer.companyName} (${input.existingOffer.roleTitle}) is now ${input.toStatus}.`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: offerKeys(
          input.existingOffer.institutionId,
          input.existingOffer.applicationId,
        ),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression:
          'attribute_exists(PK) AND #status = :fromStatus AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: values,
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...notifItems,
  ]);

  return {
    ...input.existingOffer,
    status: input.toStatus,
    respondedAt: input.nowIso,
    ...(input.responseNote !== undefined
      ? { responseNote: input.responseNote }
      : {}),
    version: input.existingOffer.version + 1,
    updatedAt: input.nowIso,
  };
}
