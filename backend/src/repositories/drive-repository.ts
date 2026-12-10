import {
  BatchGetCommand,
  GetCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type {
  DriveAssignmentRecord,
  DriveRecord,
} from '../domain/placement.js';
import {
  assertValidTransition,
  DRIVE_TRANSITIONS,
  type DriveStatus,
} from '../domain/statuses.js';
import { buildAuditItem } from './audit-repository.js';
import { decodeSignedCursor, encodeSignedCursor } from './cursor.js';
import { executeTransaction, type TransactItem } from './dynamodb-client.js';
import {
  driveAssignmentGsi2Keys,
  driveAssignmentKeys,
  driveGsiKeys,
  driveKeys,
  normalizeSearchText,
  statsDrivesKeys,
} from './keys.js';

const DRIVE_STATUS_TO_STAT_FIELD: Readonly<Record<DriveStatus, string>> = {
  DRAFT: 'draftCount',
  OPEN: 'openCount',
  CLOSED: 'closedCount',
  COMPLETED: 'completedCount',
  CANCELLED: 'cancelledCount',
};

export async function getDriveById(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  driveId: string,
): Promise<DriveRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: driveKeys(institutionId, driveId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as DriveRecord | undefined) ?? null;
}

export async function getRecruiterAssignment(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  driveId: string,
  recruiterId: string,
): Promise<DriveAssignmentRecord | null> {
  const res = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: driveAssignmentKeys(institutionId, driveId, recruiterId),
      ConsistentRead: true,
    }),
  );
  return (res?.Item as DriveAssignmentRecord | undefined) ?? null;
}

export async function listDriveRecruiters(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  driveId: string,
): Promise<DriveAssignmentRecord[]> {
  const key = driveKeys(institutionId, driveId);
  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': key.PK,
        ':skPrefix': 'RECRUITER#',
      },
    }),
  );
  return (res?.Items as DriveAssignmentRecord[] | undefined) ?? [];
}

export async function listDrivesByInstitution(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    status?: DriveStatus;
    company?: string;
    dateFrom?: string;
    dateTo?: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: DriveRecord[]; nextCursor?: string }> {
  if (input.company) {
    const gsi2Pk = `INST#${input.institutionId}#DRIVES#COMPANY`;
    const prefix = `COMPANY#${normalizeSearchText(input.company)}`;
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
        KeyConditionExpression:
          'GSI2PK = :pk AND begins_with(GSI2SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': gsi2Pk,
          ':skPrefix': prefix,
        },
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
      items: ((res.Items as DriveRecord[] | undefined) ?? []).filter(
        (d) => !d.isArchived,
      ),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  const gsi1Pk = `INST#${input.institutionId}#DRIVES`;
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'GSI1',
        partitionKey: gsi1Pk,
        secret: input.cursorSecret,
      })
    : undefined;

  let keyConditionExpression = 'GSI1PK = :pk';
  const expressionValues: Record<string, string> = { ':pk': gsi1Pk };

  if (input.status && (input.dateFrom || input.dateTo)) {
    const fromIso = input.dateFrom ?? '0000-01-01T00:00:00Z';
    const toIso = input.dateTo ?? '9999-12-31T23:59:59Z';
    keyConditionExpression = 'GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to';
    expressionValues[':from'] = `STATUS#${input.status}#DATE#${fromIso}`;
    expressionValues[':to'] = `STATUS#${input.status}#DATE#${toIso}#DRIVE#~`;
  } else if (input.status) {
    keyConditionExpression = 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)';
    expressionValues[':skPrefix'] = `STATUS#${input.status}#`;
  }

  const res = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI1',
      KeyConditionExpression: keyConditionExpression,
      ExpressionAttributeValues: expressionValues,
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
    items: ((res.Items as DriveRecord[] | undefined) ?? []).filter(
      (d) => !d.isArchived,
    ),
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function listRecruiterAssignedDrives(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    recruiterId: string;
    limit: number;
    cursor?: string;
    cursorSecret: string;
  },
): Promise<{ items: DriveRecord[]; nextCursor?: string }> {
  const gsi2Pk = `INST#${input.institutionId}#RECRUITER#${input.recruiterId}#DRIVES`;
  const exclusiveStartKey = input.cursor
    ? decodeSignedCursor(input.cursor, {
        index: 'GSI2',
        partitionKey: gsi2Pk,
        secret: input.cursorSecret,
      })
    : undefined;

  const queryRes = await docClient.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': gsi2Pk,
        ':skPrefix': 'DATE#',
      },
      ScanIndexForward: false,
      Limit: input.limit,
      ExclusiveStartKey: exclusiveStartKey,
    }),
  );

  const assignments =
    (queryRes.Items as DriveAssignmentRecord[] | undefined) ?? [];

  let drives: DriveRecord[] = [];
  if (assignments.length > 0) {
    const keys = assignments.map((a) =>
      driveKeys(input.institutionId, a.driveId),
    );
    const batchRes = await docClient.send(
      new BatchGetCommand({
        RequestItems: {
          [tableName]: { Keys: keys },
        },
      }),
    );
    const byDriveId = new Map<string, DriveRecord>();
    for (const item of (batchRes.Responses?.[tableName] ??
      []) as DriveRecord[]) {
      byDriveId.set(item.driveId, item);
    }
    drives = assignments
      .map((a) => byDriveId.get(a.driveId))
      .filter((d): d is DriveRecord => Boolean(d && !d.isArchived));
  }

  const nextCursor = queryRes.LastEvaluatedKey
    ? encodeSignedCursor({
        index: 'GSI2',
        partitionKey: gsi2Pk,
        lastEvaluatedKey: queryRes.LastEvaluatedKey as Record<string, string>,
        secret: input.cursorSecret,
      })
    : undefined;

  return {
    items: drives,
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export async function createDriveWithStatsAndAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    driveId: string;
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
    createdBy: string;
    recruiters?: Array<{
      recruiterId: string;
      recruiterName: string;
      recruiterEmail: string;
    }>;
    requestId: string;
    nowIso: string;
  },
): Promise<{ drive: DriveRecord; assignments: DriveAssignmentRecord[] }> {
  const baseKey = driveKeys(input.institutionId, input.driveId);
  const gsiKeys = driveGsiKeys({
    institutionId: input.institutionId,
    driveId: input.driveId,
    status: 'DRAFT',
    driveDateIso: input.driveDate,
    companyName: input.companyName,
  });

  const drive: DriveRecord = {
    ...baseKey,
    ...gsiKeys,
    entityType: 'DRIVE',
    institutionId: input.institutionId,
    driveId: input.driveId,
    title: input.title.trim(),
    companyName: input.companyName.trim(),
    description: input.description.trim(),
    jobRole: input.jobRole.trim(),
    location: input.location.trim(),
    packageLpa: input.packageLpa,
    minCgpa: input.minCgpa,
    allowedBranches: input.allowedBranches.map((b) => b.trim()),
    graduationYears: [...input.graduationYears],
    driveDate: input.driveDate,
    applicationDeadline: input.applicationDeadline,
    status: 'DRAFT',
    createdBy: input.createdBy,
    version: 1,
    schemaVersion: 1,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  const assignments: DriveAssignmentRecord[] = (input.recruiters ?? []).map(
    (rec) => ({
      ...driveAssignmentKeys(
        input.institutionId,
        input.driveId,
        rec.recruiterId,
      ),
      ...driveAssignmentGsi2Keys({
        institutionId: input.institutionId,
        driveId: input.driveId,
        recruiterId: rec.recruiterId,
        driveDateIso: input.driveDate,
      }),
      entityType: 'DRIVE_ASSIGNMENT',
      institutionId: input.institutionId,
      driveId: input.driveId,
      recruiterId: rec.recruiterId,
      recruiterName: rec.recruiterName,
      recruiterEmail: rec.recruiterEmail,
      assignedBy: input.createdBy,
      createdAt: input.nowIso,
    }),
  );

  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'DRIVE',
    entityId: input.driveId,
    actorId: input.createdBy,
    action: 'DRIVE_CREATED',
    requestId: input.requestId,
    summary: `Created placement drive "${drive.title}" for ${drive.companyName}`,
    createdAtIso: input.nowIso,
  });

  const txItems: TransactItem[] = [
    {
      Put: {
        TableName: tableName,
        Item: drive,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    ...assignments.map((item) => ({
      Put: {
        TableName: tableName,
        Item: item,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    })),
    {
      Update: {
        TableName: tableName,
        Key: statsDrivesKeys(input.institutionId),
        UpdateExpression:
          'SET entityType = :type, updatedAt = :now ADD draftCount :one, totalCount :one',
        ExpressionAttributeValues: {
          ':type': 'STATS_DRIVES',
          ':now': input.nowIso,
          ':one': 1,
        },
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ];

  await executeTransaction(docClient, txItems);
  return { drive, assignments };
}

export async function updateDriveWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: DriveRecord;
    updates: Partial<
      Pick<
        DriveRecord,
        | 'title'
        | 'companyName'
        | 'description'
        | 'jobRole'
        | 'location'
        | 'packageLpa'
        | 'minCgpa'
        | 'allowedBranches'
        | 'graduationYears'
        | 'driveDate'
        | 'applicationDeadline'
      >
    >;
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<DriveRecord> {
  const nextCompanyName =
    input.updates.companyName ?? input.existing.companyName;
  const nextDriveDate = input.updates.driveDate ?? input.existing.driveDate;
  const nextGsiKeys = driveGsiKeys({
    institutionId: input.existing.institutionId,
    driveId: input.existing.driveId,
    status: input.existing.status,
    driveDateIso: nextDriveDate,
    companyName: nextCompanyName,
  });

  const setParts: string[] = [
    'GSI1SK = :gsi1sk',
    'GSI2SK = :gsi2sk',
    'updatedAt = :now',
    '#version = #version + :one',
  ];
  const names: Record<string, string> = { '#version': 'version' };
  const values: Record<string, unknown> = {
    ':gsi1sk': nextGsiKeys.GSI1SK,
    ':gsi2sk': nextGsiKeys.GSI2SK,
    ':now': input.nowIso,
    ':one': 1,
    ':expectedVersion': input.existing.version,
  };

  const assignField = <K extends keyof typeof input.updates>(
    field: K,
    attrExprName?: string,
  ) => {
    const val = input.updates[field];
    if (val !== undefined) {
      const targetName = attrExprName ?? field;
      if (attrExprName) {
        names[attrExprName] = field;
      }
      setParts.push(`${targetName} = :${field}`);
      values[`:${field}`] = val;
    }
  };

  assignField('title');
  assignField('companyName');
  assignField('description');
  assignField('jobRole');
  assignField('location', '#loc');
  assignField('packageLpa');
  assignField('minCgpa');
  assignField('allowedBranches');
  assignField('graduationYears');
  assignField('driveDate');
  assignField('applicationDeadline');

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'DRIVE',
    entityId: input.existing.driveId,
    actorId: input.actorId,
    action: 'DRIVE_UPDATED',
    requestId: input.requestId,
    summary: `Updated drive fields: ${Object.keys(input.updates).join(', ')}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: driveKeys(input.existing.institutionId, input.existing.driveId),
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
  ]);

  return {
    ...input.existing,
    ...input.updates,
    GSI1SK: nextGsiKeys.GSI1SK,
    GSI2SK: nextGsiKeys.GSI2SK,
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function transitionDriveStatusWithStatsAndAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: DriveRecord;
    toStatus: DriveStatus;
    reason?: string;
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<DriveRecord> {
  assertValidTransition(
    DRIVE_TRANSITIONS,
    input.existing.status,
    input.toStatus,
    'Drive',
  );

  const nextGsiKeys = driveGsiKeys({
    institutionId: input.existing.institutionId,
    driveId: input.existing.driveId,
    status: input.toStatus,
    driveDateIso: input.existing.driveDate,
    companyName: input.existing.companyName,
  });

  const fromField = DRIVE_STATUS_TO_STAT_FIELD[input.existing.status];
  const toField = DRIVE_STATUS_TO_STAT_FIELD[input.toStatus];

  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'DRIVE',
    entityId: input.existing.driveId,
    actorId: input.actorId,
    action: 'DRIVE_STATUS_UPDATED',
    requestId: input.requestId,
    summary: `Drive status ${input.existing.status} -> ${input.toStatus}${input.reason ? ` (${input.reason})` : ''}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: driveKeys(input.existing.institutionId, input.existing.driveId),
        UpdateExpression:
          'SET #status = :toStatus, GSI1SK = :gsi1sk, updatedAt = :now, #version = #version + :one',
        ConditionExpression:
          'attribute_exists(PK) AND #status = :fromStatus AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':fromStatus': input.existing.status,
          ':toStatus': input.toStatus,
          ':gsi1sk': nextGsiKeys.GSI1SK,
          ':now': input.nowIso,
          ':expectedVersion': input.existing.version,
          ':one': 1,
        },
      },
    },
    {
      Update: {
        TableName: tableName,
        Key: statsDrivesKeys(input.existing.institutionId),
        UpdateExpression:
          'SET updatedAt = :now ADD #fromField :dec, #toField :inc',
        ExpressionAttributeNames: {
          '#fromField': fromField,
          '#toField': toField,
        },
        ExpressionAttributeValues: {
          ':now': input.nowIso,
          ':dec': -1,
          ':inc': 1,
        },
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);

  return {
    ...input.existing,
    status: input.toStatus,
    GSI1SK: nextGsiKeys.GSI1SK,
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}

export async function assignRecruitersToDriveWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    drive: DriveRecord;
    recruiters: Array<{
      recruiterId: string;
      recruiterName: string;
      recruiterEmail: string;
    }>;
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<DriveAssignmentRecord[]> {
  const assignments: DriveAssignmentRecord[] = input.recruiters.map((rec) => ({
    ...driveAssignmentKeys(
      input.drive.institutionId,
      input.drive.driveId,
      rec.recruiterId,
    ),
    ...driveAssignmentGsi2Keys({
      institutionId: input.drive.institutionId,
      driveId: input.drive.driveId,
      recruiterId: rec.recruiterId,
      driveDateIso: input.drive.driveDate,
    }),
    entityType: 'DRIVE_ASSIGNMENT',
    institutionId: input.drive.institutionId,
    driveId: input.drive.driveId,
    recruiterId: rec.recruiterId,
    recruiterName: rec.recruiterName,
    recruiterEmail: rec.recruiterEmail,
    assignedBy: input.actorId,
    createdAt: input.nowIso,
  }));

  const auditItem = buildAuditItem({
    institutionId: input.drive.institutionId,
    entityType: 'DRIVE',
    entityId: input.drive.driveId,
    actorId: input.actorId,
    action: 'DRIVE_RECRUITERS_ASSIGNED',
    requestId: input.requestId,
    summary: `Assigned ${assignments.length} recruiter(s): ${assignments.map((a) => a.recruiterId).join(', ')}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    ...assignments.map((item) => ({
      Put: {
        TableName: tableName,
        Item: item,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    })),
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);

  return assignments;
}

export async function unassignRecruiterFromDriveWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    institutionId: string;
    driveId: string;
    recruiterId: string;
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<void> {
  const auditItem = buildAuditItem({
    institutionId: input.institutionId,
    entityType: 'DRIVE',
    entityId: input.driveId,
    actorId: input.actorId,
    action: 'DRIVE_RECRUITER_UNASSIGNED',
    requestId: input.requestId,
    summary: `Removed recruiter ${input.recruiterId} from drive ${input.driveId}`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Delete: {
        TableName: tableName,
        Key: driveAssignmentKeys(
          input.institutionId,
          input.driveId,
          input.recruiterId,
        ),
        ConditionExpression: 'attribute_exists(PK)',
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);
}

export async function hasDriveDependencies(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  institutionId: string,
  driveId: string,
): Promise<{ hasApplications: boolean; hasPayments: boolean }> {
  const drivePk = driveKeys(institutionId, driveId).PK;
  const [paymentGuardRes, applicantGuardRes, appsGsiRes] = await Promise.all([
    docClient.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: drivePk, SK: 'PAYMENT_GUARD' },
        ConsistentRead: true,
      }),
    ),
    docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': drivePk,
          ':skPrefix': 'APPLICANT#',
        },
        Limit: 1,
      }),
    ),
    docClient.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :gsi2pk',
        ExpressionAttributeValues: {
          ':gsi2pk': `INST#${institutionId}#DRIVE#${driveId}#APPS`,
        },
        Limit: 1,
      }),
    ),
  ]);

  const hasPayments = Boolean(paymentGuardRes?.Item);
  const hasApplications =
    (applicantGuardRes?.Items?.length ?? 0) > 0 ||
    (appsGsiRes?.Items?.length ?? 0) > 0;
  return { hasApplications, hasPayments };
}

export async function hardDeleteDriveWithStatsAndAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: DriveRecord;
    recruiters: DriveAssignmentRecord[];
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<void> {
  const fromField = DRIVE_STATUS_TO_STAT_FIELD[input.existing.status];
  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'DRIVE',
    entityId: input.existing.driveId,
    actorId: input.actorId,
    action: 'DRIVE_DELETED',
    requestId: input.requestId,
    summary: `Permanently deleted ${input.existing.status} drive "${input.existing.title}" (${input.existing.driveId})`,
    createdAtIso: input.nowIso,
  });

  const txItems: TransactItem[] = [
    {
      Delete: {
        TableName: tableName,
        Key: driveKeys(input.existing.institutionId, input.existing.driveId),
        ConditionExpression:
          'attribute_exists(PK) AND #status <> :openStatus AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':openStatus': 'OPEN',
          ':expectedVersion': input.existing.version,
        },
      },
    },
    ...input.recruiters.map((rec) => ({
      Delete: {
        TableName: tableName,
        Key: driveAssignmentKeys(
          input.existing.institutionId,
          input.existing.driveId,
          rec.recruiterId,
        ),
      },
    })),
    {
      Update: {
        TableName: tableName,
        Key: statsDrivesKeys(input.existing.institutionId),
        UpdateExpression: 'SET updatedAt = :now ADD #fromField :dec',
        ExpressionAttributeNames: {
          '#fromField': fromField,
        },
        ExpressionAttributeValues: {
          ':now': input.nowIso,
          ':dec': -1,
        },
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ];

  await executeTransaction(docClient, txItems);
}

export async function archiveDriveWithAudit(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  input: {
    existing: DriveRecord;
    actorId: string;
    requestId: string;
    nowIso: string;
  },
): Promise<DriveRecord> {
  const auditItem = buildAuditItem({
    institutionId: input.existing.institutionId,
    entityType: 'DRIVE',
    entityId: input.existing.driveId,
    actorId: input.actorId,
    action: 'DRIVE_ARCHIVED',
    requestId: input.requestId,
    summary: `Archived drive "${input.existing.title}" (${input.existing.driveId}) to preserve application or payment history`,
    createdAtIso: input.nowIso,
  });

  await executeTransaction(docClient, [
    {
      Update: {
        TableName: tableName,
        Key: driveKeys(input.existing.institutionId, input.existing.driveId),
        UpdateExpression:
          'SET isArchived = :true, archivedAt = :now, archivedBy = :actorId, updatedAt = :now, #version = #version + :one',
        ConditionExpression:
          'attribute_exists(PK) AND #status <> :openStatus AND attribute_not_exists(isArchived) AND #version = :expectedVersion',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':true': true,
          ':now': input.nowIso,
          ':actorId': input.actorId,
          ':openStatus': 'OPEN',
          ':expectedVersion': input.existing.version,
          ':one': 1,
        },
      },
    },
    {
      Put: {
        TableName: tableName,
        Item: auditItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
  ]);

  return {
    ...input.existing,
    isArchived: true,
    archivedAt: input.nowIso,
    archivedBy: input.actorId,
    version: input.existing.version + 1,
    updatedAt: input.nowIso,
  };
}
