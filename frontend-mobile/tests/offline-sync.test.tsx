import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  enqueueOfflineOperation,
  listOutboxOperations,
  loadCachedPlacementSnapshot,
  loadCachedUser,
  resetOfflineDbInstance,
  saveCachedDrivesAndApplications,
  saveCachedUser,
} from '@/offline/sqlite-store';
import { syncOfflineOutbox } from '@/offline/sync-engine';
import { MobileApiError } from '@/services/auth-api';

type OutboxRow = {
  op_id: string;
  idempotency_key: string;
  user_id: string;
  institution_id: string;
  op_type: string;
  target_id: string;
  payload_json: string;
  status: string;
  attempt_count: number;
  next_retry_at: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

const mockMemUsers = new Map<
  string,
  {
    user_id: string;
    institution_id: string;
    role: string;
    payload_json: string;
    updated_at: string;
  }
>();
const mockMemDrives = new Map<
  string,
  {
    drive_id: string;
    user_id: string;
    institution_id: string;
    payload_json: string;
    updated_at: string;
  }
>();
const mockMemApps = new Map<
  string,
  {
    application_id: string;
    user_id: string;
    institution_id: string;
    payload_json: string;
    updated_at: string;
  }
>();
const mockMemOutbox = new Map<string, OutboxRow>();

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: jest.fn(async () => {}),
    runAsync: jest.fn(async (sql: string, ...args: unknown[]) => {
      if (sql.includes('INSERT OR REPLACE INTO cached_users')) {
        mockMemUsers.set(String(args[0]), {
          user_id: String(args[0]),
          institution_id: String(args[1]),
          role: String(args[2]),
          payload_json: String(args[3]),
          updated_at: String(args[4]),
        });
      } else if (sql.includes('DELETE FROM cached_drives')) {
        for (const [k, v] of mockMemDrives.entries()) {
          if (v.user_id === args[0] && v.institution_id === args[1]) {
            mockMemDrives.delete(k);
          }
        }
      } else if (sql.includes('INSERT OR REPLACE INTO cached_drives')) {
        mockMemDrives.set(`${String(args[1])}::${String(args[0])}`, {
          drive_id: String(args[0]),
          user_id: String(args[1]),
          institution_id: String(args[2]),
          payload_json: String(args[3]),
          updated_at: String(args[4]),
        });
      } else if (sql.includes('DELETE FROM cached_applications')) {
        for (const [k, v] of mockMemApps.entries()) {
          if (v.user_id === args[0] && v.institution_id === args[1]) {
            mockMemApps.delete(k);
          }
        }
      } else if (sql.includes('INSERT OR REPLACE INTO cached_applications')) {
        mockMemApps.set(`${String(args[1])}::${String(args[0])}`, {
          application_id: String(args[0]),
          user_id: String(args[1]),
          institution_id: String(args[2]),
          payload_json: String(args[3]),
          updated_at: String(args[4]),
        });
      } else if (sql.includes('INSERT INTO offline_outbox')) {
        mockMemOutbox.set(String(args[0]), {
          op_id: String(args[0]),
          idempotency_key: String(args[1]),
          user_id: String(args[2]),
          institution_id: String(args[3]),
          op_type: String(args[4]),
          target_id: String(args[5]),
          payload_json: String(args[6]),
          status: 'PENDING',
          attempt_count: 0,
          next_retry_at: 0,
          last_error: null,
          created_at: String(args[7]),
          updated_at: String(args[8]),
        });
      } else if (sql.includes('UPDATE offline_outbox')) {
        const row = mockMemOutbox.get(String(args[5]));
        if (row) {
          row.status = String(args[0]);
          row.attempt_count = Number(args[1]);
          row.next_retry_at = Number(args[2]);
          row.last_error = args[3] === null ? null : String(args[3]);
          row.updated_at = String(args[4]);
        }
      } else if (sql.includes('DELETE FROM offline_outbox')) {
        mockMemOutbox.delete(String(args[0]));
      }
    }),
    getFirstAsync: jest.fn(async (sql: string, ...args: unknown[]) => {
      if (sql.includes('FROM cached_users')) {
        return mockMemUsers.get(String(args[0])) ?? null;
      }
      if (sql.includes('FROM offline_outbox')) {
        for (const row of mockMemOutbox.values()) {
          if (
            row.user_id === args[0] &&
            row.institution_id === args[1] &&
            row.op_type === args[2] &&
            row.target_id === args[3] &&
            ['PENDING', 'SYNCING', 'FAILED', 'PAUSED_AUTH'].includes(row.status)
          ) {
            return row;
          }
        }
        return null;
      }
      return null;
    }),
    getAllAsync: jest.fn(async (sql: string, ...args: unknown[]) => {
      if (sql.includes('FROM cached_drives')) {
        return [...mockMemDrives.values()].filter(
          (r) => r.user_id === args[0] && r.institution_id === args[1],
        );
      }
      if (sql.includes('FROM cached_applications')) {
        return [...mockMemApps.values()].filter(
          (r) => r.user_id === args[0] && r.institution_id === args[1],
        );
      }
      if (sql.includes('FROM offline_outbox')) {
        return [...mockMemOutbox.values()].filter(
          (r) => r.user_id === args[0] && r.institution_id === args[1],
        );
      }
      return [];
    }),
  })),
}));

describe('Mobile SQLite Offline Cache & Sync Engine', () => {
  beforeEach(() => {
    mockMemUsers.clear();
    mockMemDrives.clear();
    mockMemApps.clear();
    mockMemOutbox.clear();
    resetOfflineDbInstance();
  });

  it('persists user/drives/applications cache and outbox across restarts with institution isolation', async () => {
    await saveCachedUser({
      userId: 'stu_1',
      email: 'stu1@mit.edu',
      fullName: 'Alice',
      role: 'STUDENT',
      accountStatus: 'ACTIVE',
      emailVerified: true,
      institutionId: 'inst_mit',
    });
    await saveCachedDrivesAndApplications({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      drives: [
        {
          driveId: 'drv_1',
          title: 'Acme SDE',
          companyName: 'Acme',
          jobRole: 'SDE',
          location: 'Bengaluru',
          packageLpa: 18,
          minCgpa: 7,
          status: 'OPEN',
        },
      ],
      applications: [],
    });

    const first = await enqueueOfflineOperation({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      opType: 'APPLY_DRIVE',
      targetId: 'drv_1',
    });
    expect(first.duplicate).toBe(false);

    // Duplicate prevention
    const dup = await enqueueOfflineOperation({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      opType: 'APPLY_DRIVE',
      targetId: 'drv_1',
    });
    expect(dup.duplicate).toBe(true);
    expect(dup.operation.idempotencyKey).toBe(first.operation.idempotencyKey);

    // Simulate app restart
    resetOfflineDbInstance();

    const cachedUser = await loadCachedUser('stu_1');
    expect(cachedUser?.institutionId).toBe('inst_mit');

    const snapshot = await loadCachedPlacementSnapshot('stu_1', 'inst_mit');
    expect(snapshot.drives).toHaveLength(1);
    expect(snapshot.drives[0]?.driveId).toBe('drv_1');

    // Cross-institution / cross-user isolation
    const isolatedSnapshot = await loadCachedPlacementSnapshot(
      'stu_1',
      'inst_other',
    );
    expect(isolatedSnapshot.drives).toHaveLength(0);

    const outbox = await listOutboxOperations('stu_1', 'inst_mit');
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.status).toBe('PENDING');
  });

  it('rejects queueing payment, refund, or offer issuance operations offline', async () => {
    for (const forbiddenOp of ['PAYMENT', 'REFUND', 'ISSUE_OFFER']) {
      await expect(
        enqueueOfflineOperation({
          userId: 'stu_1',
          institutionId: 'inst_mit',
          opType: forbiddenOp,
          targetId: 'x_1',
        }),
      ).rejects.toThrow(/cannot be queued offline/);
    }
  });

  it('syncs on reconnect, refreshes cache, and handles backoff, 401 auth pause, and 409 conflicts', async () => {
    await enqueueOfflineOperation({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      opType: 'APPLY_DRIVE',
      targetId: 'drv_ok',
    });
    await enqueueOfflineOperation({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      opType: 'APPLY_DRIVE',
      targetId: 'drv_conflict',
    });
    await enqueueOfflineOperation({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      opType: 'WITHDRAW_APPLICATION',
      targetId: 'app_retry',
    });

    const refreshCache = jest.fn(async () => {});
    const res1 = await syncOfflineOutbox({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      isOnline: true,
      nowMs: 1_000_000,
      refreshCache,
      executeOperation: async (op) => {
        if (op.targetId === 'drv_conflict') {
          throw new MobileApiError(409, 'CONFLICT', 'Drive already closed');
        }
        if (op.targetId === 'app_retry') {
          throw new Error('503 Service Unavailable');
        }
      },
    });

    expect(res1.status).toBe('COMPLETED');
    expect(res1.syncedCount).toBe(1);
    expect(res1.conflictCount).toBe(1);
    expect(res1.failedCount).toBe(1);
    expect(refreshCache).toHaveBeenCalledTimes(1);

    const outboxAfter = await listOutboxOperations('stu_1', 'inst_mit');
    const byTarget = new Map(outboxAfter.map((o) => [o.targetId, o]));
    expect(byTarget.get('drv_ok')?.status).toBe('SYNCED');
    expect(byTarget.get('drv_conflict')?.status).toBe('CONFLICT');
    expect(byTarget.get('app_retry')?.status).toBe('FAILED');
    expect(byTarget.get('app_retry')?.attemptCount).toBe(1);
    expect(byTarget.get('app_retry')?.nextRetryAt).toBe(1_002_000);

    // 401 pauses sync immediately until reauthentication
    const resAuth = await syncOfflineOutbox({
      userId: 'stu_1',
      institutionId: 'inst_mit',
      isOnline: true,
      nowMs: 1_005_000,
      executeOperation: async () => {
        throw new MobileApiError(401, 'UNAUTHORIZED', 'Token expired');
      },
    });
    expect(resAuth.status).toBe('PAUSED_AUTH');
    const paused = (await listOutboxOperations('stu_1', 'inst_mit')).find(
      (o) => o.targetId === 'app_retry',
    );
    expect(paused?.status).toBe('PAUSED_AUTH');
  });
});
