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
  formatMobileDateTime,
} from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import {
  issueMobileOffer,
  scheduleMobileInterview,
  updateMobileApplicationStatus,
  type MobileApplicationItem,
  type MobileApplicationStatus,
  type MobileDriveItem,
} from '@/services/placement-api';

const APP_FILTERS: Array<'ALL' | MobileApplicationStatus> = [
  'ALL',
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'SELECTED',
  'OFFER_ISSUED',
  'REJECTED',
];

export function RecruiterApplicantsSection({
  drives,
  selectedDriveId,
  onSelectDrive,
  applicationsByDrive,
  onApplicationUpdated,
}: {
  drives: MobileDriveItem[];
  selectedDriveId: string;
  onSelectDrive: (driveId: string) => void;
  applicationsByDrive: Record<string, MobileApplicationItem[]>;
  onApplicationUpdated: (updated: MobileApplicationItem) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | MobileApplicationStatus
  >('ALL');
  const [inspectedApp, setInspectedApp] =
    useState<MobileApplicationItem | null>(null);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedDrive = useMemo(
    () =>
      drives.find((d) => d.driveId === selectedDriveId) ?? drives[0] ?? null,
    [drives, selectedDriveId],
  );

  const applicants = useMemo(
    () =>
      selectedDrive ? (applicationsByDrive[selectedDrive.driveId] ?? []) : [],
    [selectedDrive, applicationsByDrive],
  );

  const progress = useMemo(() => {
    const counts = {
      total: applicants.length,
      applied: 0,
      shortlisted: 0,
      interview: 0,
      selectedOrOffer: 0,
      rejected: 0,
    };
    for (const a of applicants) {
      if (a.status === 'APPLIED') counts.applied += 1;
      else if (a.status === 'SHORTLISTED') counts.shortlisted += 1;
      else if (a.status === 'INTERVIEW_SCHEDULED') counts.interview += 1;
      else if (a.status === 'SELECTED' || a.status === 'OFFER_ISSUED') {
        counts.selectedOrOffer += 1;
      } else if (a.status === 'REJECTED') counts.rejected += 1;
    }
    return counts;
  }, [applicants]);

  const filteredApplicants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applicants.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.studentName.toLowerCase().includes(q) ||
        a.studentEmail.toLowerCase().includes(q) ||
        (a.studentBranch ?? '').toLowerCase().includes(q)
      );
    });
  }, [applicants, search, statusFilter]);

  const handleStatusUpdate = async (
    applicationId: string,
    status: 'SHORTLISTED' | 'SELECTED' | 'REJECTED',
  ) => {
    setBusyAppId(applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await updateMobileApplicationStatus(applicationId, status);
      onApplicationUpdated(res.application);
      setInspectedApp((prev) =>
        prev?.applicationId === applicationId ? res.application : prev,
      );
      setStatusMsg(
        `Updated ${res.application.studentName} to ${res.application.status}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Status update failed.',
      );
    } finally {
      setBusyAppId(null);
    }
  };

  const handleScheduleInterview = async (app: MobileApplicationItem) => {
    setBusyAppId(app.applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const scheduledAt = new Date(Date.now() + 2 * 86400 * 1000).toISOString();
      const res = await scheduleMobileInterview(app.applicationId, {
        roundNumber: 1,
        roundName: 'Technical Interview',
        scheduledAt,
        mode: 'ONLINE',
        locationOrLink: 'https://meet.example.com/interview',
      });
      onApplicationUpdated(res.application);
      setStatusMsg(`Scheduled Round 1 interview for ${app.studentName}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to schedule interview.',
      );
    } finally {
      setBusyAppId(null);
    }
  };

  const handleIssueOffer = async (app: MobileApplicationItem) => {
    setBusyAppId(app.applicationId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const joiningDate = new Date(Date.now() + 90 * 86400 * 1000)
        .toISOString()
        .slice(0, 10);
      const res = await issueMobileOffer(app.applicationId, {
        roleTitle: selectedDrive?.jobRole ?? 'Software Engineer',
        ctcLpa: selectedDrive?.packageLpa ?? 12,
        joiningDate,
      });
      onApplicationUpdated(res.application);
      setStatusMsg(`Issued offer to ${app.studentName}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Failed to issue offer.',
      );
    } finally {
      setBusyAppId(null);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Applicant Review</Text>
      <Text style={styles.sub}>
        {selectedDrive
          ? `${selectedDrive.title} · ${selectedDrive.companyName}`
          : 'Select an assigned drive to evaluate applicants.'}
      </Text>

      {drives.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {drives.map((d) => {
            const active = selectedDrive?.driveId === d.driveId;
            return (
              <Pressable
                key={d.driveId}
                accessibilityRole="button"
                onPress={() => onSelectDrive(d.driveId)}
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
                  {d.title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {selectedDrive ? (
        <View style={styles.progressRow}>
          <Text style={styles.progressChip}>Total: {progress.total}</Text>
          <Text style={styles.progressChip}>Applied: {progress.applied}</Text>
          <Text style={styles.progressChip}>
            Shortlisted: {progress.shortlisted}
          </Text>
          <Text style={styles.progressChip}>
            Interview: {progress.interview}
          </Text>
          <Text style={styles.progressChip}>
            Selected/Offer: {progress.selectedOrOffer}
          </Text>
          <Text style={styles.progressChip}>Rejected: {progress.rejected}</Text>
        </View>
      ) : null}

      <TextInput
        accessibilityLabel="Search applicants"
        placeholder="Search student name, email, branch..."
        value={search}
        onChangeText={setSearch}
        style={styles.input}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {APP_FILTERS.map((f) => {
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

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}

      {drives.length === 0 ? (
        <EmptyState
          title="No assigned drives"
          subtitle="Applicants will appear once a drive is assigned to you."
        />
      ) : filteredApplicants.length === 0 ? (
        <EmptyState
          title={
            applicants.length === 0
              ? 'No applicants yet'
              : 'No applicants match your filters'
          }
          subtitle={
            applicants.length === 0
              ? 'Applicants will appear after eligible students apply to this drive.'
              : 'Try adjusting your search or status filter.'
          }
        />
      ) : (
        filteredApplicants.map((a) => {
          const busy = busyAppId === a.applicationId;
          return (
            <View key={a.applicationId} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{a.studentName}</Text>
                  <Text style={styles.sub}>
                    {a.studentEmail} · {a.studentBranch ?? 'Branch N/A'} · CGPA{' '}
                    {a.studentCgpa ?? 'N/A'}
                  </Text>
                </View>
                <StatusBadge status={a.status} />
              </View>

              <View style={styles.actionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setInspectedApp(a)}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>Inspect</Text>
                </Pressable>
                {a.status === 'APPLIED' ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() =>
                        void handleStatusUpdate(a.applicationId, 'SHORTLISTED')
                      }
                      style={styles.indigoBtn}
                    >
                      <Text style={styles.btnText}>Shortlist</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() =>
                        void handleStatusUpdate(a.applicationId, 'REJECTED')
                      }
                      style={styles.dangerBtn}
                    >
                      <Text style={styles.btnText}>Reject</Text>
                    </Pressable>
                  </>
                ) : null}
                {a.status === 'SHORTLISTED' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void handleScheduleInterview(a)}
                    style={styles.skyBtn}
                  >
                    <Text style={styles.btnText}>Schedule Round 1</Text>
                  </Pressable>
                ) : null}
                {a.status === 'SHORTLISTED' ||
                a.status === 'INTERVIEW_SCHEDULED' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() =>
                      void handleStatusUpdate(a.applicationId, 'SELECTED')
                    }
                    style={styles.emeraldBtn}
                  >
                    <Text style={styles.btnText}>Select</Text>
                  </Pressable>
                ) : null}
                {a.status === 'SELECTED' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void handleIssueOffer(a)}
                    style={styles.purpleBtn}
                  >
                    <Text style={styles.btnText}>Issue Offer</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      <DetailModal
        visible={Boolean(inspectedApp)}
        title={inspectedApp?.studentName ?? 'Applicant Details'}
        subtitle={inspectedApp?.studentEmail}
        onClose={() => setInspectedApp(null)}
      >
        {inspectedApp ? (
          <View style={styles.detailList}>
            <Text style={styles.detailItem}>Status: {inspectedApp.status}</Text>
            <Text style={styles.detailItem}>
              Branch: {inspectedApp.studentBranch ?? 'Not available'}
            </Text>
            <Text style={styles.detailItem}>
              CGPA: {inspectedApp.studentCgpa ?? 'Not available'}
            </Text>
            <Text style={styles.detailItem}>
              Drive: {inspectedApp.driveTitle} ({inspectedApp.companyName})
            </Text>
            <Text style={styles.detailItem}>
              Applied At: {formatMobileDateTime(inspectedApp.createdAt)}
            </Text>
            <Text style={styles.detailItem}>
              Application ID: {inspectedApp.applicationId}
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
  success: { fontSize: 12, color: '#047857' },
  progressRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  progressChip: {
    fontSize: 11,
    color: '#334155',
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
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
  outlineBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  indigoBtn: {
    backgroundColor: '#4F46E5',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dangerBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  skyBtn: {
    backgroundColor: '#0284C7',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emeraldBtn: {
    backgroundColor: '#059669',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  purpleBtn: {
    backgroundColor: '#7C3AED',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  btnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  detailList: { gap: 8 },
  detailItem: { fontSize: 13, color: '#334155' },
});
