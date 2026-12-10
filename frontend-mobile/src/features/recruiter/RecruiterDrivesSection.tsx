import { useMemo, useState } from 'react';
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
  StatusBadge,
  formatMobileDate,
  getCompanyInitials,
} from '@/components/MobileDesignSystem';
import {
  formatInr,
  isSucceededPaymentStatus,
  type MobilePaymentItem,
} from '@/services/payments-api';
import type {
  MobileApplicationItem,
  MobileDriveItem,
  MobileDriveStatus,
} from '@/services/placement-api';

const DRIVE_FILTERS: Array<'ALL' | MobileDriveStatus> = [
  'ALL',
  'OPEN',
  'DRAFT',
  'CLOSED',
  'COMPLETED',
  'CANCELLED',
];

function getLatestDrivePayment(
  driveId: string,
  payments: MobilePaymentItem[],
): MobilePaymentItem | undefined {
  const list = payments
    .filter((p) => p.driveId === driveId)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  return list.find((p) => isSucceededPaymentStatus(p.status)) ?? list[0];
}

export function RecruiterDrivesSection({
  drives,
  payments,
  applicationsByDrive,
  initialStatusFilter = 'ALL',
  onReviewApplicants,
  onOpenPayments,
}: {
  drives: MobileDriveItem[];
  payments: MobilePaymentItem[];
  applicationsByDrive: Record<string, MobileApplicationItem[]>;
  initialStatusFilter?: 'ALL' | MobileDriveStatus;
  onReviewApplicants: (driveId: string) => void;
  onOpenPayments: () => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MobileDriveStatus>(
    initialStatusFilter,
  );
  const [inspectedDrive, setInspectedDrive] = useState<MobileDriveItem | null>(
    null,
  );

  const filteredDrives = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drives.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.companyName.toLowerCase().includes(q) ||
        d.jobRole.toLowerCase().includes(q) ||
        d.location.toLowerCase().includes(q)
      );
    });
  }, [drives, search, statusFilter]);

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Assigned Drives</Text>
      <Text style={styles.sub}>
        Review drive eligibility, deadlines, applicant counts, and participation
        fees.
      </Text>

      <TextInput
        accessibilityLabel="Search assigned drives"
        placeholder="Search title, company, role..."
        value={search}
        onChangeText={setSearch}
        style={styles.input}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {DRIVE_FILTERS.map((f) => {
          const active = statusFilter === f;
          return (
            <Pressable
              key={f}
              accessibilityRole="button"
              onPress={() => setStatusFilter(f)}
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
                {f}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {filteredDrives.length === 0 ? (
        <EmptyState
          title={
            drives.length === 0
              ? 'No drives assigned yet'
              : 'No drives match your filters'
          }
          subtitle="Assigned placement drives from your TPO will appear here."
        />
      ) : (
        filteredDrives.map((d) => {
          const latestPay = getLatestDrivePayment(d.driveId, payments);
          const feeInr = d.participationFeeInr ?? 5000;
          const appCount = (applicationsByDrive[d.driveId] ?? []).length;
          const needsPayment = !latestPay || latestPay.status === 'FAILED';

          return (
            <View key={d.driveId} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.initialsBox}>
                  <Text style={styles.initialsText}>
                    {getCompanyInitials(d.companyName)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{d.title}</Text>
                  <Text style={styles.sub}>
                    {d.companyName} · {d.jobRole} · {d.location}
                  </Text>
                </View>
                <StatusBadge status={d.status} />
              </View>

              {d.description ? (
                <Text numberOfLines={2} style={styles.desc}>
                  {d.description}
                </Text>
              ) : null}

              <Text style={styles.meta}>
                {d.packageLpa} LPA · Min CGPA {d.minCgpa} · {appCount} applicant
                {appCount === 1 ? '' : 's'} · Fee {formatInr(feeInr)} (
                {latestPay?.status ?? 'UNPAID'})
              </Text>

              <View style={styles.actionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setInspectedDrive(d)}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>View Drive</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onReviewApplicants(d.driveId)}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>Review Applicants</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={onOpenPayments}
                  style={needsPayment ? styles.primaryBtn : styles.outlineBtn}
                >
                  <Text
                    style={
                      needsPayment
                        ? styles.primaryBtnText
                        : styles.outlineBtnText
                    }
                  >
                    {needsPayment ? 'Pay Participation Fee' : 'View Payment'}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })
      )}

      <DetailModal
        visible={Boolean(inspectedDrive)}
        title={inspectedDrive?.title ?? 'Drive Details'}
        subtitle={
          inspectedDrive
            ? `${inspectedDrive.companyName} · ${inspectedDrive.jobRole}`
            : undefined
        }
        onClose={() => setInspectedDrive(null)}
      >
        {inspectedDrive ? (
          <View style={styles.detailList}>
            <Text style={styles.detailItem}>
              Status: {inspectedDrive.status}
            </Text>
            <Text style={styles.detailItem}>
              Location: {inspectedDrive.location}
            </Text>
            <Text style={styles.detailItem}>
              Package: {inspectedDrive.packageLpa} LPA
            </Text>
            <Text style={styles.detailItem}>
              Minimum CGPA: {inspectedDrive.minCgpa}
            </Text>
            <Text style={styles.detailItem}>
              Branches:{' '}
              {inspectedDrive.allowedBranches?.length
                ? inspectedDrive.allowedBranches.join(', ')
                : 'All branches'}
            </Text>
            <Text style={styles.detailItem}>
              Drive Date: {formatMobileDate(inspectedDrive.driveDate)}
            </Text>
            <Text style={styles.detailItem}>
              Application Deadline:{' '}
              {formatMobileDate(inspectedDrive.applicationDeadline)}
            </Text>
            <Text style={styles.detailItem}>
              Participation Fee:{' '}
              {formatInr(inspectedDrive.participationFeeInr ?? 5000)}
            </Text>
            {inspectedDrive.description ? (
              <Text style={styles.detailItem}>
                Description: {inspectedDrive.description}
              </Text>
            ) : null}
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
  desc: { fontSize: 12, color: '#475569', lineHeight: 17 },
  meta: { fontSize: 11, color: '#334155' },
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
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  initialsBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  primaryBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  primaryBtnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  outlineBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  detailList: { gap: 8 },
  detailItem: { fontSize: 13, color: '#334155' },
});
