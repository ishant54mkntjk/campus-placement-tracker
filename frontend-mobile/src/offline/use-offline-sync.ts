import * as Network from 'expo-network';
import { useCallback, useEffect, useState } from 'react';
import {
  deleteOutboxOperation,
  enqueueOfflineOperation,
  listOutboxOperations,
  type OutboxOperationRecord,
  type SupportedOfflineOpType,
} from './sqlite-store';
import { syncOfflineOutbox, type SyncRunResult } from './sync-engine';

export function useOfflineSync(params: {
  userId?: string;
  institutionId?: string;
  refreshCache: () => Promise<void>;
}) {
  const { userId, institutionId, refreshCache } = params;
  const [isOnline, setIsOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastResult, setLastResult] = useState<SyncRunResult | null>(null);
  const [outboxItems, setOutboxItems] = useState<OutboxOperationRecord[]>([]);

  const reloadOutbox = useCallback(async () => {
    if (!userId || !institutionId) {
      setOutboxItems([]);
      return;
    }
    try {
      const items = await listOutboxOperations(userId, institutionId);
      setOutboxItems(items);
    } catch {
      // Ignore SQLite init failures in constrained test environments
    }
  }, [userId, institutionId]);

  const syncNow = useCallback(async () => {
    if (!userId || !institutionId || !isOnline || syncing) return;
    setSyncing(true);
    try {
      const result = await syncOfflineOutbox({
        userId,
        institutionId,
        isOnline,
        refreshCache,
      });
      setLastResult(result);
      await reloadOutbox();
    } finally {
      setSyncing(false);
    }
  }, [userId, institutionId, isOnline, syncing, refreshCache, reloadOutbox]);

  useEffect(() => {
    void reloadOutbox();
  }, [reloadOutbox]);

  useEffect(() => {
    let active = true;
    void Network.getNetworkStateAsync?.()
      .then((state) => {
        if (!active) return;
        const connected = Boolean(
          state.isConnected && state.isInternetReachable !== false,
        );
        setIsOnline(connected);
      })
      .catch(() => {});

    const sub = Network.addNetworkStateListener?.((state) => {
      const connected = Boolean(
        state.isConnected && state.isInternetReachable !== false,
      );
      setIsOnline(connected);
    });

    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (isOnline && userId && institutionId) {
      void syncNow();
    }
  }, [isOnline, userId, institutionId, syncNow]);

  const queueAction = useCallback(
    async (
      opType: SupportedOfflineOpType,
      targetId: string,
      payload?: Record<string, unknown>,
    ) => {
      if (!userId || !institutionId) {
        throw new Error('User session is required to queue offline actions.');
      }
      const res = await enqueueOfflineOperation({
        userId,
        institutionId,
        opType,
        targetId,
        payload,
      });
      await reloadOutbox();
      return res;
    },
    [userId, institutionId, reloadOutbox],
  );

  const dismissItem = useCallback(
    async (opId: string) => {
      await deleteOutboxOperation(opId);
      await reloadOutbox();
    },
    [reloadOutbox],
  );

  return {
    isOnline,
    syncing,
    lastResult,
    outboxItems,
    queueAction,
    syncNow,
    dismissItem,
    reloadOutbox,
  };
}
