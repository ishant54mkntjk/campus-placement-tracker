import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  EmptyState,
  KpiCard,
  LoadingSkeleton,
  SectionTabs,
  StatusBadge,
} from '@/components/MobileDesignSystem';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { ProfileSection } from '@/components/ProfileSection';
import { TpoAuditSection } from '@/features/tpo/TpoAuditSection';
import { TpoDrivesSection } from '@/features/tpo/TpoDrivesSection';
import { TpoPaymentsSection } from '@/features/tpo/TpoPaymentsSection';
import { TpoUsersSection } from '@/features/tpo/TpoUsersSection';
import { MobileApiError } from '@/services/auth-api';
import {
  computeMobilePaymentSummary,
  fetchMobilePayments,
  formatInr,
  type MobilePaymentItem,
} from '@/services/payments-api';
import {
  fetchMobileDrives,
  type MobileDriveItem,
} from '@/services/placement-api';
import {
  fetchMobileUsers,
  updateMobileUserStatus,
  type MobileManagedUser,
} from '@/services/users-api';
import { useAuthStore } from '@/stores/auth-store';

type TpoTab =
  'overview' | 'drives' | 'users' | 'payments' | 'audit' | 'profile';

export default function TpoHomeScreen() {
  const user = useAuthStore((s) => s.user);
  const [activeTab, setActiveTab] = useState<TpoTab>('overview');
  const [pendingRecruiters, setPendingRecruiters] = useState<
    MobileManagedUser[]
  >([]);
  const [activeRecruiters, setActiveRecruiters] = useState<MobileManagedUser[]>(
    [],
  );
  const [drives, setDrives] = useState<MobileDriveItem[]>([]);
  const [payments, setPayments] = useState<MobilePaymentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverviewData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [pendingRes, activeRecRes, drivesRes, paymentsRes] =
        await Promise.all([
          fetchMobileUsers({
            role: 'RECRUITER',
            status: 'PENDING_APPROVAL',
          }),
          fetchMobileUsers({
            role: 'RECRUITER',
            status: 'ACTIVE',
            limit: 50,
          }).catch(() => ({ items: [] as MobileManagedUser[] })),
          fetchMobileDrives(),
          fetchMobilePayments().catch(() => ({
            items: [] as MobilePaymentItem[],
          })),
        ]);
      setPendingRecruiters(pendingRes?.items ?? []);
      setActiveRecruiters(activeRecRes?.items ?? []);
      setDrives(drivesRes?.items ?? []);
      setPayments(paymentsRes?.items ?? []);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Unable to load TPO data',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverviewData(false);
  }, [loadOverviewData]);

  const paymentSummary = useMemo(
    () => computeMobilePaymentSummary(payments),
    [payments],
  );
  const activeDrivesCount = useMemo(
    () => drives.filter((d) => d.status === 'OPEN').length,
    [drives],
  );

  const handleApprovePending = async (userId: string) => {
    setBusyUserId(userId);
    setErrorMsg(null);
    try {
      const res = await updateMobileUserStatus(userId, {
        accountStatus: 'ACTIVE',
      });
      setPendingRecruiters((prev) =>
        prev.map((u) => (u.userId === userId ? res.user : u)),
      );
      setActiveRecruiters((prev) => [res.user, ...prev]);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Approval failed',
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const tabs: Array<{ id: TpoTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'drives', label: 'Drives', count: drives.length },
    {
      id: 'users',
      label: 'Users',
      count: pendingRecruiters.filter(
        (u) => u.accountStatus === 'PENDING_APPROVAL',
      ).length,
    },
    { id: 'payments', label: 'Payments', count: payments.length },
    { id: 'audit', label: 'Audit' },
    { id: 'profile', label: 'Profile' },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadOverviewData(true)}
        />
      }
    >
      {/* Header */}
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>
              TPO ADMIN WORKSPACE · {user?.institutionId ?? 'INSTITUTION'}
            </Text>
            <Text style={styles.welcome}>
              Welcome back, {user?.fullName ?? 'TPO Admin'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={refreshing}
            onPress={() => void loadOverviewData(true)}
            style={styles.refreshBtn}
          >
            <Text style={styles.refreshText}>
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </Text>
          </Pressable>
        </View>
        <SectionTabs
          tabs={tabs}
          activeTab={activeTab}
          onSelect={(t) => setActiveTab(t)}
        />
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {activeTab === 'overview' ? (
        <View style={styles.sectionStack}>
          {loading ? (
            <LoadingSkeleton count={2} />
          ) : (
            <View style={styles.kpiGrid}>
              <KpiCard
                label="Total Drives"
                value={drives.length}
                hint="Manage drives →"
                onPress={() => setActiveTab('drives')}
              />
              <KpiCard
                label="Active Drives"
                value={activeDrivesCount}
                hint="Open for students →"
                onPress={() => setActiveTab('drives')}
              />
              <KpiCard
                label="Pending Recruiters"
                value={
                  pendingRecruiters.filter(
                    (u) => u.accountStatus === 'PENDING_APPROVAL',
                  ).length
                }
                hint="Review approvals →"
                onPress={() => setActiveTab('users')}
              />
              <KpiCard
                label="Verified Payments"
                value={paymentSummary.succeededCount}
                hint={`${formatInr(paymentSummary.totalPaidInr)} collected →`}
                onPress={() => setActiveTab('payments')}
              />
            </View>
          )}

          {/* Pending Recruiter Approvals Snapshot */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.heading}>Pending Recruiter Approvals</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setActiveTab('users')}
              >
                <Text style={styles.linkText}>All Users</Text>
              </Pressable>
            </View>
            {loading ? (
              <Text style={styles.muted}>Loading...</Text>
            ) : pendingRecruiters.length === 0 ? (
              <EmptyState
                title="No pending recruiters"
                subtitle="New recruiter registrations awaiting approval will appear here."
              />
            ) : (
              pendingRecruiters.map((u) => (
                <View key={u.userId} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{u.fullName}</Text>
                    <Text style={styles.muted}>
                      {u.email} · {u.accountStatus}
                    </Text>
                  </View>
                  {u.accountStatus !== 'ACTIVE' ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyUserId === u.userId}
                      onPress={() => void handleApprovePending(u.userId)}
                      style={styles.approveBtn}
                    >
                      <Text style={styles.approveText}>Approve</Text>
                    </Pressable>
                  ) : (
                    <StatusBadge status="ACTIVE" />
                  )}
                </View>
              ))
            )}
          </View>

          <NotificationsPanel />
        </View>
      ) : null}

      {activeTab === 'drives' ? (
        <TpoDrivesSection
          drives={drives}
          activeRecruiters={activeRecruiters}
          onDrivesChange={setDrives}
          onReload={() => loadOverviewData(true)}
        />
      ) : null}

      {activeTab === 'users' ? (
        <TpoUsersSection
          currentAdminId={user?.userId ?? ''}
          onRecruiterApproved={() => void loadOverviewData(true)}
        />
      ) : null}

      {activeTab === 'payments' ? (
        <TpoPaymentsSection
          payments={payments}
          onPaymentsChange={setPayments}
        />
      ) : null}

      {activeTab === 'audit' ? <TpoAuditSection /> : null}

      {activeTab === 'profile' ? (
        <View style={styles.sectionStack}>
          <ProfileSection />
          <NotificationsPanel />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, backgroundColor: '#F8FAFC' },
  headerCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    color: '#4F46E5',
    letterSpacing: 0.6,
  },
  welcome: { fontSize: 18, fontWeight: '700', color: '#0F172A', marginTop: 2 },
  refreshBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  refreshText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  sectionStack: { gap: 14 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heading: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  linkText: { fontSize: 12, fontWeight: '600', color: '#4F46E5' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  name: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  muted: { fontSize: 12, color: '#64748B' },
  error: { fontSize: 13, color: '#DC2626' },
  approveBtn: {
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  approveText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
});
