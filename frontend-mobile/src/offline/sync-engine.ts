import { MobileApiError } from '@/services/auth-api';
import {
  applyToMobileDrive,
  withdrawMobileApplication,
} from '@/services/placement-api';
import {
  listOutboxOperations,
  updateOutboxOperationStatus,
  type OutboxOperationRecord,
} from './sqlite-store';

export const MAX_OUTBOX_RETRIES = 5;
export const MAX_BACKOFF_MS = 60_000;

export function computeBackoffDelayMs(attemptCount: number): number {
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, attemptCount));
}

export interface SyncRunResult {
  status: 'COMPLETED' | 'OFFLINE' | 'PAUSED_AUTH';
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
}

export async function defaultExecuteOfflineOp(
  op: OutboxOperationRecord,
): Promise<void> {
  const payload = JSON.parse(op.payloadJson) as { coverNote?: string };
  if (op.opType === 'APPLY_DRIVE') {
    await applyToMobileDrive(op.targetId, payload.coverNote, op.idempotencyKey);
    return;
  }
  if (op.opType === 'WITHDRAW_APPLICATION') {
    await withdrawMobileApplication(op.targetId, op.idempotencyKey);
    return;
  }
  throw new Error(`Unsupported offline opType: ${String(op.opType)}`);
}

export async function syncOfflineOutbox(params: {
  userId: string;
  institutionId: string;
  isOnline: boolean;
  nowMs?: number;
  executeOperation?: (op: OutboxOperationRecord) => Promise<void>;
  refreshCache?: () => Promise<void>;
}): Promise<SyncRunResult> {
  if (!params.isOnline) {
    return {
      status: 'OFFLINE',
      syncedCount: 0,
      failedCount: 0,
      conflictCount: 0,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const execute = params.executeOperation ?? defaultExecuteOfflineOp;
  const items = await listOutboxOperations(params.userId, params.institutionId);

  let syncedCount = 0;
  let failedCount = 0;
  let conflictCount = 0;
  let pausedAuth = false;

  for (const item of items) {
    if (
      item.userId !== params.userId ||
      item.institutionId !== params.institutionId
    ) {
      continue;
    }
    if (item.status !== 'PENDING' && item.status !== 'FAILED') {
      continue;
    }
    if (item.nextRetryAt > nowMs) {
      continue;
    }

    await updateOutboxOperationStatus({
      opId: item.opId,
      status: 'SYNCING',
      attemptCount: item.attemptCount,
      nextRetryAt: item.nextRetryAt,
      lastError: null,
    });

    try {
      await execute(item);
      await updateOutboxOperationStatus({
        opId: item.opId,
        status: 'SYNCED',
        attemptCount: item.attemptCount,
        nextRetryAt: 0,
        lastError: null,
      });
      syncedCount += 1;
    } catch (err) {
      if (err instanceof MobileApiError && err.status === 401) {
        await updateOutboxOperationStatus({
          opId: item.opId,
          status: 'PAUSED_AUTH',
          attemptCount: item.attemptCount,
          nextRetryAt: 0,
          lastError: 'Session expired. Please sign in again to resume sync.',
        });
        pausedAuth = true;
        break;
      }

      if (err instanceof MobileApiError && err.status === 409) {
        await updateOutboxOperationStatus({
          opId: item.opId,
          status: 'CONFLICT',
          attemptCount: item.attemptCount,
          nextRetryAt: 0,
          lastError: err.message,
        });
        conflictCount += 1;
        continue;
      }

      const nextAttempts = item.attemptCount + 1;
      const delay = computeBackoffDelayMs(nextAttempts);
      const message =
        err instanceof Error ? err.message : 'Synchronization failed';
      await updateOutboxOperationStatus({
        opId: item.opId,
        status: 'FAILED',
        attemptCount: nextAttempts,
        nextRetryAt: nowMs + delay,
        lastError:
          nextAttempts >= MAX_OUTBOX_RETRIES
            ? `${message} (max retries reached; manual retry required)`
            : message,
      });
      failedCount += 1;
    }
  }

  if (syncedCount > 0 && params.refreshCache) {
    await params.refreshCache();
  }

  return {
    status: pausedAuth ? 'PAUSED_AUTH' : 'COMPLETED',
    syncedCount,
    failedCount,
    conflictCount,
  };
}
