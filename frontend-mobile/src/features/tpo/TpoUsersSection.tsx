import { useCallback, useEffect, useState } from 'react';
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
} from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import {
  fetchMobileUsers,
  updateMobileUserStatus,
  type MobileManagedUser,
} from '@/services/users-api';
import type { UserRole } from '@/types/roles';

const ROLE_OPTIONS: Array<{ label: string; value: '' | UserRole }> = [
  { label: 'All Roles', value: '' },
  { label: 'Students', value: 'STUDENT' },
  { label: 'Recruiters', value: 'RECRUITER' },
  { label: 'TPO Admins', value: 'TPO_ADMIN' },
];

const STATUS_OPTIONS: Array<{
  label: string;
  value: '' | 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED';
}> = [
  { label: 'All Statuses', value: '' },
  { label: 'Pending', value: 'PENDING_APPROVAL' },
  { label: 'Active', value: 'ACTIVE' },
  { label: 'Disabled', value: 'DISABLED' },
];

export function TpoUsersSection({
  currentAdminId,
  onRecruiterApproved,
}: {
  currentAdminId: string;
  onRecruiterApproved?: () => void;
}) {
  const [searchPrefix, setSearchPrefix] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('');
  const [statusFilter, setStatusFilter] = useState<
    '' | 'PENDING_APPROVAL' | 'ACTIVE' | 'DISABLED'
  >('');
  const [users, setUsers] = useState<MobileManagedUser[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [inspectedUser, setInspectedUser] = useState<MobileManagedUser | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const buildParams = useCallback(
    (cursor?: string) => ({
      ...(searchPrefix.trim()
        ? { search: searchPrefix.trim() }
        : {
            ...(roleFilter ? { role: roleFilter } : {}),
            ...(roleFilter && statusFilter ? { status: statusFilter } : {}),
          }),
      limit: 20,
      ...(cursor ? { cursor } : {}),
    }),
    [searchPrefix, roleFilter, statusFilter],
  );

  useEffect(() => {
    let cancelled = false;
    fetchMobileUsers(buildParams())
      .then((res) => {
        if (cancelled) return;
        setUsers(res.items);
        setNextCursor(res.nextCursor);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof MobileApiError ? err.message : 'Unable to load users.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buildParams]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchMobileUsers(buildParams(nextCursor));
      setUsers((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to load more users.',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleStatusChange = async (
    targetUser: MobileManagedUser,
    accountStatus: 'ACTIVE' | 'DISABLED',
  ) => {
    setBusyUserId(targetUser.userId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await updateMobileUserStatus(targetUser.userId, {
        accountStatus,
      });
      setUsers((prev) =>
        prev.map((u) => (u.userId === targetUser.userId ? res.user : u)),
      );
      setInspectedUser((prev) =>
        prev?.userId === targetUser.userId ? res.user : prev,
      );
      setStatusMsg(
        `Updated ${res.user.fullName} to ${res.user.accountStatus}.`,
      );
      if (targetUser.role === 'RECRUITER' && accountStatus === 'ACTIVE') {
        onRecruiterApproved?.();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to update user status.',
      );
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>
        Institution Users &amp; Recruiter Approvals
      </Text>
      <Text style={styles.sub}>
        Search by name prefix or filter by role and account status.
      </Text>

      <TextInput
        accessibilityLabel="Search users by name prefix"
        placeholder="Search name prefix..."
        value={searchPrefix}
        onChangeText={(val) => {
          setSearchPrefix(val);
          if (val.trim()) {
            setRoleFilter('');
            setStatusFilter('');
          }
        }}
        style={styles.input}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {ROLE_OPTIONS.map((opt) => {
          const active = roleFilter === opt.value;
          return (
            <Pressable
              key={opt.label}
              accessibilityRole="button"
              disabled={searchPrefix.trim().length > 0}
              onPress={() => {
                setRoleFilter(opt.value);
                if (!opt.value) setStatusFilter('');
              }}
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
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {roleFilter ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <Pressable
                key={opt.label}
                accessibilityRole="button"
                onPress={() => setStatusFilter(opt.value)}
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
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}

      {loading ? (
        <LoadingSkeleton count={3} />
      ) : users.length === 0 ? (
        <EmptyState
          title="No matching users"
          subtitle="Try adjusting your search or role filter."
        />
      ) : (
        <>
          {users.map((u) => {
            const busy = busyUserId === u.userId;
            return (
              <View key={u.userId} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{u.fullName}</Text>
                    <Text style={styles.sub}>{u.email}</Text>
                    <Text style={styles.meta}>
                      {u.role}
                      {u.companyName ? ` · ${u.companyName}` : ''}
                      {u.branch ? ` · ${u.branch}` : ''}
                      {u.cgpa !== undefined ? ` · CGPA ${u.cgpa}` : ''}
                    </Text>
                  </View>
                  <StatusBadge status={u.accountStatus} />
                </View>

                <View style={styles.actionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setInspectedUser(u)}
                    style={styles.outlineBtn}
                  >
                    <Text style={styles.outlineBtnText}>Details</Text>
                  </Pressable>
                  {u.accountStatus === 'PENDING_APPROVAL' ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => void handleStatusChange(u, 'ACTIVE')}
                      style={styles.approveBtn}
                    >
                      <Text style={styles.btnText}>Approve</Text>
                    </Pressable>
                  ) : null}
                  {u.accountStatus === 'ACTIVE' &&
                  u.userId !== currentAdminId ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => void handleStatusChange(u, 'DISABLED')}
                      style={styles.dangerOutlineBtn}
                    >
                      <Text style={styles.dangerOutlineText}>Disable</Text>
                    </Pressable>
                  ) : null}
                  {u.accountStatus === 'DISABLED' ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => void handleStatusChange(u, 'ACTIVE')}
                      style={styles.indigoBtn}
                    >
                      <Text style={styles.btnText}>Reactivate</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })}
          {nextCursor ? (
            <Pressable
              accessibilityRole="button"
              disabled={loadingMore}
              onPress={() => void handleLoadMore()}
              style={styles.loadMoreBtn}
            >
              <Text style={styles.outlineBtnText}>
                {loadingMore ? 'Loading...' : 'Load More Users'}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}

      <DetailModal
        visible={Boolean(inspectedUser)}
        title={inspectedUser?.fullName ?? 'User Details'}
        subtitle={inspectedUser?.email}
        onClose={() => setInspectedUser(null)}
      >
        {inspectedUser ? (
          <View style={styles.detailList}>
            <Text style={styles.detailItem}>Role: {inspectedUser.role}</Text>
            <Text style={styles.detailItem}>
              Status: {inspectedUser.accountStatus}
            </Text>
            <Text style={styles.detailItem}>
              Institution: {inspectedUser.institutionId}
            </Text>
            <Text style={styles.detailItem}>
              Email Verified: {inspectedUser.emailVerified ? 'Yes' : 'No'}
            </Text>
            {inspectedUser.companyName ? (
              <Text style={styles.detailItem}>
                Company: {inspectedUser.companyName}
              </Text>
            ) : null}
            {inspectedUser.branch ? (
              <Text style={styles.detailItem}>
                Branch: {inspectedUser.branch}
              </Text>
            ) : null}
            {inspectedUser.cgpa !== undefined ? (
              <Text style={styles.detailItem}>CGPA: {inspectedUser.cgpa}</Text>
            ) : null}
            <Text style={styles.detailItem}>
              User ID: {inspectedUser.userId}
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
  meta: { fontSize: 11, color: '#475569', marginTop: 2 },
  error: { fontSize: 12, color: '#DC2626' },
  success: { fontSize: 12, color: '#047857' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
  },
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
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  approveBtn: {
    backgroundColor: '#059669',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  indigoBtn: {
    backgroundColor: '#4F46E5',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  btnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  outlineBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  dangerOutlineBtn: {
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFF1F2',
  },
  dangerOutlineText: { fontSize: 12, fontWeight: '600', color: '#BE123C' },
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
