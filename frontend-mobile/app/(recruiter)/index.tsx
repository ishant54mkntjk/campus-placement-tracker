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
import { MobileUploadsCard } from '@/components/MobileUploadsCard';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { ProfileSection } from '@/components/ProfileSection';
import { RecruiterApplicantsSection } from '@/features/recruiter/RecruiterApplicantsSection';
import { RecruiterDrivesSection } from '@/features/recruiter/RecruiterDrivesSection';
import { RecruiterPaymentsSection } from '@/features/recruiter/RecruiterPaymentsSection';
import { MobileApiError } from '@/services/auth-api';
import {
  computeMobilePaymentSummary,
  fetchMobilePayments,
  formatInr,
  type MobilePaymentItem,
} from '@/services/payments-api';
import {
  fetchMobileDriveApplications,
  fetchMobileDrives,
  type MobileApplicationItem,
  type MobileApplicationStatus,
  type MobileDriveItem,
  type MobileDriveStatus,
} from '@/services/placement-api';
import type { MobileManagedUser } from '@/services/users-api';
import { useAuthStore } from '@/stores/auth-store';

type RecruiterTab =
  'overview' | 'drives' | 'applicants' | 'payments' | 'documents' | 'profile';

const REVIEWABLE_STATUSES = new Set<MobileApplicationStatus>([
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
]);

export default function RecruiterHomeScreen() {
  const user = useAuthStore((s) => s.user) as MobileManagedUser | null;
  const [activeTab, setActiveTab] = useState<RecruiterTab>('overview');
  const [driveStatusFilter, setDriveStatusFilter] = useState<
    'ALL' | MobileDriveStatus
  >('ALL');

  const [drives, setDrives] = useState<MobileDriveItem[]>([]);
  const [payments, setPayments] = useState<MobilePaymentItem[]>([]);
  const [paymentsNextCursor, setPaymentsNextCursor] = useState<
    string | undefined
  >(undefined);
  const [applicationsByDrive, setApplicationsByDrive] = useState<
    Record<string, MobileApplicationItem[]>
  >({});
  const [selectedDriveId, setSelectedDriveId] = useState('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadWorkspace = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [drivesRes, paymentsRes] = await Promise.all([
        fetchMobileDrives(),
        fetchMobilePayments().catch(() => ({
          items: [] as MobilePaymentItem[],
          nextCursor: undefined,
        })),
      ]);
      const driveItems = drivesRes?.items ?? [];
      setDrives(driveItems);
      setPayments(paymentsRes?.items ?? []);
      setPaymentsNextCursor(paymentsRes?.nextCursor);
      setSelectedDriveId((prev) => {
        if (prev && driveItems.some((d) => d.driveId === prev)) return prev;
        return driveItems[0]?.driveId ?? '';
      });

      if (driveItems.length > 0) {
        const appResults = await Promise.allSettled(
          driveItems.map(async (d) => {
            const res = await fetchMobileDriveApplications(d.driveId);
            return [d.driveId, res.items] as const;
          }),
        );
        const nextMap: Record<string, MobileApplicationItem[]> = {};
        for (const r of appResults) {
          if (r.status === 'fulfilled') {
            nextMap[r.value[0]] = r.value[1];
          }
        }
        setApplicationsByDrive(nextMap);
      } else {
        setApplicationsByDrive({});
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to load assigned drives',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(false);
  }, [loadWorkspace]);

  const paymentSummary = useMemo(
    () => computeMobilePaymentSummary(payments),
    [payments],
  );
  const activeDrivesCount = useMemo(
    () => drives.filter((d) => d.status === 'OPEN').length,
    [drives],
  );
  const applicantsToReviewCount = useMemo(() => {
    let count = 0;
    for (const list of Object.values(applicationsByDrive)) {
      for (const app of list) {
        if (REVIEWABLE_STATUSES.has(app.status)) count += 1;
      }
    }
    return count;
  }, [applicationsByDrive]);

  const handleApplicationUpdated = (updated: MobileApplicationItem) => {
    setApplicationsByDrive((prev) => ({
      ...prev,
      [updated.driveId]: (prev[updated.driveId] ?? []).map((a) =>
        a.applicationId === updated.applicationId ? updated : a,
      ),
    }));
  };

  const tabs: Array<{ id: RecruiterTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'drives', label: 'Drives', count: drives.length },
    { id: 'applicants', label: 'Applicants', count: applicantsToReviewCount },
    { id: 'payments', label: 'Payments', count: payments.length },
    { id: 'documents', label: 'Documents' },
    { id: 'profile', label: 'Profile' },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadWorkspace(true)}
        />
      }
    >
      {/* Header */}
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>
              RECRUITER WORKSPACE · {user?.companyName?.trim() || 'COMPANY'}
            </Text>
            <Text style={styles.welcome}>
              Welcome back, {user?.fullName ?? 'Recruiter'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={refreshing}
            onPress={() => void loadWorkspace(true)}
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
                label="Assigned Drives"
                value={drives.length}
                hint="View all drives →"
                onPress={() => {
                  setDriveStatusFilter('ALL');
                  setActiveTab('drives');
                }}
              />
              <KpiCard
                label="Active Drives"
                value={activeDrivesCount}
                hint="Currently open →"
                onPress={() => {
                  setDriveStatusFilter('OPEN');
                  setActiveTab('drives');
                }}
              />
              <KpiCard
                label="Applicants to Review"
                value={applicantsToReviewCount}
                hint="Review pipeline →"
                onPress={() => setActiveTab('applicants')}
              />
              <KpiCard
                label="Successful Payments"
                value={paymentSummary.succeededCount}
                hint={`${formatInr(paymentSummary.totalPaidInr)} verified →`}
                onPress={() => setActiveTab('payments')}
              />
            </View>
          )}

          {/* Assigned Drives Snapshot */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.heading}>Assigned Drives</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setActiveTab('drives')}
              >
                <Text style={styles.linkText}>All Drives</Text>
              </Pressable>
            </View>
            {loading ? (
              <Text style={styles.subtitle}>Loading...</Text>
            ) : drives.length === 0 ? (
              <EmptyState
                title="No assigned drives yet"
                subtitle="Placement drives assigned to your account will appear here."
              />
            ) : (
              drives.slice(0, 3).map((d) => {
                const count = (applicationsByDrive[d.driveId] ?? []).length;
                return (
                  <View key={d.driveId} style={styles.snapshotRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{d.title}</Text>
                      <Text style={styles.subtitle}>
                        {d.companyName} · {count} applicant
                        {count === 1 ? '' : 's'}
                      </Text>
                    </View>
                    <StatusBadge status={d.status} />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setSelectedDriveId(d.driveId);
                        setActiveTab('applicants');
                      }}
                      style={styles.smallBtn}
                    >
                      <Text style={styles.smallBtnText}>Review</Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>

          <NotificationsPanel />
        </View>
      ) : null}

      {activeTab === 'drives' ? (
        <RecruiterDrivesSection
          drives={drives}
          payments={payments}
          applicationsByDrive={applicationsByDrive}
          initialStatusFilter={driveStatusFilter}
          onReviewApplicants={(driveId) => {
            setSelectedDriveId(driveId);
            setActiveTab('applicants');
          }}
          onOpenPayments={() => setActiveTab('payments')}
        />
      ) : null}

      {activeTab === 'applicants' ? (
        <RecruiterApplicantsSection
          drives={drives}
          selectedDriveId={selectedDriveId}
          onSelectDrive={setSelectedDriveId}
          applicationsByDrive={applicationsByDrive}
          onApplicationUpdated={handleApplicationUpdated}
        />
      ) : null}

      {activeTab === 'payments' ? (
        <RecruiterPaymentsSection
          drives={drives}
          payments={payments}
          nextCursor={paymentsNextCursor}
          onPaymentsChange={setPayments}
          onNextCursorChange={setPaymentsNextCursor}
        />
      ) : null}

      {activeTab === 'documents' ? (
        <MobileUploadsCard
          category="offers"
          title="Offer Letters (Private S3)"
        />
      ) : null}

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
  snapshotRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemTitle: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  subtitle: { fontSize: 12, color: '#64748B' },
  error: { fontSize: 13, color: '#DC2626' },
  smallBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallBtnText: { fontSize: 11, fontWeight: '600', color: '#FFFFFF' },
});
