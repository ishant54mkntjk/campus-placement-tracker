import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  DetailModal,
  EmptyState,
  LoadingSkeleton,
  StatusBadge,
  formatMobileDateTime,
} from '@/components/MobileDesignSystem';
import {
  fetchMobileAuditLogs,
  type MobileAuditLogItem,
} from '@/services/audit-api';
import { MobileApiError } from '@/services/auth-api';

export function TpoAuditSection() {
  const [items, setItems] = useState<MobileAuditLogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [actorFilter, setActorFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [entityIdFilter, setEntityIdFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [selectedEvent, setSelectedEvent] = useState<MobileAuditLogItem | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const buildParams = useCallback(
    (cursor?: string) => {
      const cleanActor = actorFilter.trim();
      const cleanType = entityTypeFilter.trim();
      const cleanId = entityIdFilter.trim();
      return {
        ...(cleanActor
          ? { actorId: cleanActor }
          : cleanType && cleanId
            ? { entityType: cleanType, entityId: cleanId }
            : {}),
        ...(cursor ? { cursor } : {}),
        limit: 20,
      };
    },
    [actorFilter, entityTypeFilter, entityIdFilter],
  );

  useEffect(() => {
    let cancelled = false;
    fetchMobileAuditLogs(buildParams())
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setNextCursor(res.nextCursor);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof MobileApiError
            ? err.message
            : 'Unable to load audit logs.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buildParams]);

  const availableActions = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      set.add(item.action);
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [items]);

  const filteredItems = useMemo(() => {
    if (actionFilter === 'ALL') return items;
    return items.filter((item) => item.action === actionFilter);
  }, [items, actionFilter]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchMobileAuditLogs(buildParams(nextCursor));
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to load more audit logs.',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Institution Audit Activity</Text>
      <Text style={styles.sub}>
        Monitor and review important activities across your institution.
      </Text>

      <TextInput
        accessibilityLabel="Search audit by Actor ID"
        placeholder="Search by Actor ID..."
        value={actorFilter}
        onChangeText={setActorFilter}
        style={styles.input}
      />

      <View style={styles.twoCol}>
        <TextInput
          accessibilityLabel="Audit Entity Type"
          placeholder="Entity Type (e.g. DRIVE)"
          value={entityTypeFilter}
          onChangeText={setEntityTypeFilter}
          style={[styles.input, { flex: 1 }]}
        />
        <TextInput
          accessibilityLabel="Audit Entity ID"
          placeholder="Entity ID"
          value={entityIdFilter}
          onChangeText={setEntityIdFilter}
          style={[styles.input, { flex: 1 }]}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {availableActions.map((act) => {
          const active = actionFilter === act;
          return (
            <Pressable
              key={act}
              accessibilityRole="button"
              onPress={() => setActionFilter(act)}
              style={[
                styles.filterPill,
                active ? styles.filterPillActive : null,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  active ? styles.filterTextActive : null,
                ]}
              >
                {act}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {loading ? (
        <LoadingSkeleton count={3} />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No audit events found"
          subtitle="Try clearing your actor, entity, or action filters."
        />
      ) : (
        <>
          {filteredItems.map((ev) => (
            <View key={ev.auditId} style={styles.card}>
              <View style={styles.cardTop}>
                <StatusBadge status={ev.action} />
                <Text style={styles.time}>
                  {formatMobileDateTime(ev.createdAt)}
                </Text>
              </View>
              <Text style={styles.summary}>{ev.summary}</Text>
              <Text style={styles.meta}>
                Actor: {ev.actorId} · {ev.targetEntityType} ({ev.targetEntityId}
                )
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSelectedEvent(ev)}
                style={styles.outlineBtn}
              >
                <Text style={styles.outlineBtnText}>View Details</Text>
              </Pressable>
            </View>
          ))}
          {nextCursor ? (
            <Pressable
              accessibilityRole="button"
              disabled={loadingMore}
              onPress={() => void handleLoadMore()}
              style={styles.loadMoreBtn}
            >
              <Text style={styles.outlineBtnText}>
                {loadingMore ? 'Loading...' : 'Load More Events'}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}

      <DetailModal
        visible={Boolean(selectedEvent)}
        title="Audit Event Details"
        subtitle={selectedEvent?.action}
        onClose={() => setSelectedEvent(null)}
      >
        {selectedEvent ? (
          <View style={styles.detailList}>
            <Text style={styles.detailItem}>
              Action: {selectedEvent.action}
            </Text>
            <Text style={styles.detailItem}>
              Actor ID: {selectedEvent.actorId}
            </Text>
            <Text style={styles.detailItem}>
              Entity: {selectedEvent.targetEntityType} (
              {selectedEvent.targetEntityId})
            </Text>
            <Text style={styles.detailItem}>
              Summary: {selectedEvent.summary}
            </Text>
            <Text style={styles.detailItem}>
              Timestamp: {formatMobileDateTime(selectedEvent.createdAt)}
            </Text>
            <Text style={styles.detailItem}>
              Request ID: {selectedEvent.requestId}
            </Text>
            <Text style={styles.detailItem}>
              Audit ID: {selectedEvent.auditId}
            </Text>
          </View>
        ) : null}
      </DetailModal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  heading: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  sub: { fontSize: 12, color: '#64748B' },
  error: { fontSize: 12, color: '#DC2626' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  filterRow: { gap: 6 },
  filterPill: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#FFFFFF',
  },
  filterPillActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  filterText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  filterTextActive: { color: '#FFFFFF' },
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    backgroundColor: '#FFFFFF',
    gap: 6,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  time: { fontSize: 11, color: '#64748B' },
  summary: { fontSize: 13, fontWeight: '600', color: '#0F172A' },
  meta: { fontSize: 11, color: '#475569' },
  outlineBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#FFFFFF',
    marginTop: 2,
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  loadMoreBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  detailList: { gap: 8 },
  detailItem: { fontSize: 13, color: '#334155' },
});
