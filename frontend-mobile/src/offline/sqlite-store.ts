import * as SQLite from 'expo-sqlite';
import type { MobileAuthUser } from '@/services/auth-api';
import type {
  MobileApplicationItem,
  MobileDriveItem,
} from '@/services/placement-api';

export const SUPPORTED_OFFLINE_OPERATIONS = [
  'APPLY_DRIVE',
  'WITHDRAW_APPLICATION',
] as const;

export type SupportedOfflineOpType =
  (typeof SUPPORTED_OFFLINE_OPERATIONS)[number];

export type OutboxStatus =
  'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'CONFLICT' | 'PAUSED_AUTH';

export interface OutboxOperationRecord {
  opId: string;
  idempotencyKey: string;
  userId: string;
  institutionId: string;
  opType: SupportedOfflineOpType;
  targetId: string;
  payloadJson: string;
  status: OutboxStatus;
  attemptCount: number;
  nextRetryAt: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function resetOfflineDbInstance(): void {
  dbPromise = null;
}

export async function getOfflineDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('campus_placement_offline.db');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS cached_users (
          user_id TEXT PRIMARY KEY NOT NULL,
          institution_id TEXT NOT NULL,
          role TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cached_drives (
          drive_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          institution_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, drive_id)
        );
        CREATE TABLE IF NOT EXISTS cached_applications (
          application_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          institution_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, application_id)
        );
        CREATE TABLE IF NOT EXISTS offline_outbox (
          op_id TEXT PRIMARY KEY NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL,
          institution_id TEXT NOT NULL,
          op_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL,
          attempt_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export function assertSupportedOfflineOperation(
  opType: string,
): asserts opType is SupportedOfflineOpType {
  if (
    !SUPPORTED_OFFLINE_OPERATIONS.includes(opType as SupportedOfflineOpType)
  ) {
    throw new Error(
      `Operation ${opType} cannot be queued offline; financial or irreversible actions require an active connection.`,
    );
  }
}

export function generateOfflineOperationId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return `op_${randomUuid}`;
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveCachedUser(user: MobileAuthUser): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO cached_users (user_id, institution_id, role, payload_json, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    user.userId,
    user.institutionId,
    user.role,
    JSON.stringify(user),
    new Date().toISOString(),
  );
}

export async function loadCachedUser(
  userId: string,
): Promise<MobileAuthUser | null> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{ payload_json: string }>(
    `SELECT payload_json FROM cached_users WHERE user_id = ?`,
    userId,
  );
  return row ? (JSON.parse(row.payload_json) as MobileAuthUser) : null;
}

export async function saveCachedDrivesAndApplications(params: {
  userId: string;
  institutionId: string;
  drives: MobileDriveItem[];
  applications: MobileApplicationItem[];
}): Promise<void> {
  const db = await getOfflineDb();
  const now = new Date().toISOString();

  await db.runAsync(
    `DELETE FROM cached_drives WHERE user_id = ? AND institution_id = ?`,
    params.userId,
    params.institutionId,
  );
  for (const drive of params.drives) {
    await db.runAsync(
      `INSERT OR REPLACE INTO cached_drives (drive_id, user_id, institution_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      drive.driveId,
      params.userId,
      params.institutionId,
      JSON.stringify(drive),
      now,
    );
  }

  await db.runAsync(
    `DELETE FROM cached_applications WHERE user_id = ? AND institution_id = ?`,
    params.userId,
    params.institutionId,
  );
  for (const app of params.applications) {
    await db.runAsync(
      `INSERT OR REPLACE INTO cached_applications (application_id, user_id, institution_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      app.applicationId,
      params.userId,
      params.institutionId,
      JSON.stringify(app),
      now,
    );
  }
}

export async function loadCachedPlacementSnapshot(
  userId: string,
  institutionId: string,
): Promise<{
  drives: MobileDriveItem[];
  applications: MobileApplicationItem[];
}> {
  const db = await getOfflineDb();
  const driveRows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM cached_drives WHERE user_id = ? AND institution_id = ?`,
    userId,
    institutionId,
  );
  const appRows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM cached_applications WHERE user_id = ? AND institution_id = ?`,
    userId,
    institutionId,
  );
  return {
    drives: driveRows.map((r) => JSON.parse(r.payload_json) as MobileDriveItem),
    applications: appRows.map(
      (r) => JSON.parse(r.payload_json) as MobileApplicationItem,
    ),
  };
}

interface OutboxDbRow {
  op_id: string;
  idempotency_key: string;
  user_id: string;
  institution_id: string;
  op_type: SupportedOfflineOpType;
  target_id: string;
  payload_json: string;
  status: OutboxStatus;
  attempt_count: number;
  next_retry_at: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function mapOutboxRow(row: OutboxDbRow): OutboxOperationRecord {
  return {
    opId: row.op_id,
    idempotencyKey: row.idempotency_key,
    userId: row.user_id,
    institutionId: row.institution_id,
    opType: row.op_type,
    targetId: row.target_id,
    payloadJson: row.payload_json,
    status: row.status,
    attemptCount: row.attempt_count,
    nextRetryAt: row.next_retry_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function enqueueOfflineOperation(params: {
  userId: string;
  institutionId: string;
  opType: string;
  targetId: string;
  payload?: Record<string, unknown>;
}): Promise<{ operation: OutboxOperationRecord; duplicate: boolean }> {
  assertSupportedOfflineOperation(params.opType);
  const db = await getOfflineDb();

  const existing = await db.getFirstAsync<OutboxDbRow>(
    `SELECT * FROM offline_outbox
     WHERE user_id = ? AND institution_id = ? AND op_type = ? AND target_id = ?
       AND status IN ('PENDING', 'SYNCING', 'FAILED', 'PAUSED_AUTH')`,
    params.userId,
    params.institutionId,
    params.opType,
    params.targetId,
  );

  if (existing) {
    return { operation: mapOutboxRow(existing), duplicate: true };
  }

  const opId = generateOfflineOperationId();
  const idempotencyKey = `idem_${opId}`;
  const now = new Date().toISOString();
  const payloadJson = JSON.stringify(params.payload ?? {});

  await db.runAsync(
    `INSERT INTO offline_outbox (
       op_id, idempotency_key, user_id, institution_id, op_type, target_id,
       payload_json, status, attempt_count, next_retry_at, last_error, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, 0, NULL, ?, ?)`,
    opId,
    idempotencyKey,
    params.userId,
    params.institutionId,
    params.opType,
    params.targetId,
    payloadJson,
    now,
    now,
  );

  return {
    duplicate: false,
    operation: {
      opId,
      idempotencyKey,
      userId: params.userId,
      institutionId: params.institutionId,
      opType: params.opType,
      targetId: params.targetId,
      payloadJson,
      status: 'PENDING',
      attemptCount: 0,
      nextRetryAt: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function listOutboxOperations(
  userId: string,
  institutionId: string,
): Promise<OutboxOperationRecord[]> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<OutboxDbRow>(
    `SELECT * FROM offline_outbox
     WHERE user_id = ? AND institution_id = ?
     ORDER BY created_at DESC`,
    userId,
    institutionId,
  );
  return rows.map(mapOutboxRow);
}

export async function updateOutboxOperationStatus(params: {
  opId: string;
  status: OutboxStatus;
  attemptCount: number;
  nextRetryAt: number;
  lastError: string | null;
}): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(
    `UPDATE offline_outbox
     SET status = ?, attempt_count = ?, next_retry_at = ?, last_error = ?, updated_at = ?
     WHERE op_id = ?`,
    params.status,
    params.attemptCount,
    params.nextRetryAt,
    params.lastError,
    new Date().toISOString(),
    params.opId,
  );
}

export async function deleteOutboxOperation(opId: string): Promise<void> {
  const db = await getOfflineDb();
  await db.runAsync(`DELETE FROM offline_outbox WHERE op_id = ?`, opId);
}
