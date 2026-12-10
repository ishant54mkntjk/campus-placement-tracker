import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ConfirmDialog,
  DetailModal,
  EmptyState,
  StatusBadge,
  formatMobileDate,
} from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import { formatInr } from '@/services/payments-api';
import {
  assignMobileDriveRecruiters,
  createMobileDrive,
  deleteMobileDrive,
  fetchMobileDriveApplications,
  updateMobileApplicationStatus,
  updateMobileDriveStatus,
  type MobileApplicationItem,
  type MobileDriveItem,
  type MobileDriveStatus,
} from '@/services/placement-api';
import type { MobileManagedUser } from '@/services/users-api';

const DRIVE_FILTERS: Array<'ALL' | MobileDriveStatus> = [
  'ALL',
  'DRAFT',
  'OPEN',
  'CLOSED',
  'COMPLETED',
  'CANCELLED',
];

export function TpoDrivesSection({
  drives,
  activeRecruiters,
  onDrivesChange,
  onReload,
}: {
  drives: MobileDriveItem[];
  activeRecruiters: MobileManagedUser[];
  onDrivesChange: (
    updater: (prev: MobileDriveItem[]) => MobileDriveItem[],
  ) => void;
  onReload: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MobileDriveStatus>(
    'ALL',
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobRole, setJobRole] = useState('');
  const [location, setLocation] = useState('');
  const [packageLpa, setPackageLpa] = useState('12');
  const [minCgpa, setMinCgpa] = useState('7.0');
  const [branchesCsv, setBranchesCsv] = useState('CSE, IT');

  const [busyDriveId, setBusyDriveId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<MobileDriveItem | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<MobileDriveItem | null>(
    null,
  );

  const [appsDrive, setAppsDrive] = useState<MobileDriveItem | null>(null);
  const [appsList, setAppsList] = useState<MobileApplicationItem[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredDrives = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drives.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.companyName.toLowerCase().includes(q) ||
        d.jobRole.toLowerCase().includes(q)
      );
    });
  }, [drives, search, statusFilter]);

  const handleCreateDrive = async () => {
    if (creating) return;
    if (
      !title.trim() ||
      !companyName.trim() ||
      !jobRole.trim() ||
      !location.trim()
    ) {
      setErrorMsg('Title, company name, role, and location are required.');
      return;
    }
    const pkg = Number(packageLpa);
    const cgpa = Number(minCgpa || '0');
    if (Number.isNaN(pkg) || pkg <= 0) {
      setErrorMsg('Package LPA must be a positive number.');
      return;
    }

    setCreating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const now = Date.now();
      const res = await createMobileDrive({
        title: title.trim(),
        companyName: companyName.trim(),
        description: `${companyName.trim()} campus recruitment drive for ${jobRole.trim()}.`,
        jobRole: jobRole.trim(),
        location: location.trim(),
        packageLpa: pkg,
        minCgpa: Number.isNaN(cgpa) ? 0 : cgpa,
        allowedBranches: branchesCsv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        graduationYears: [2027],
        applicationDeadline: new Date(now + 10 * 86400 * 1000).toISOString(),
        driveDate: new Date(now + 14 * 86400 * 1000).toISOString(),
      });
      onDrivesChange((prev) => [res.drive, ...prev]);
      setStatusMsg(`Draft drive "${res.drive.title}" created.`);
      setTitle('');
      setCompanyName('');
      setJobRole('');
      setLocation('');
      setCreateOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Failed to create drive.',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (
    driveId: string,
    status: MobileDriveStatus,
  ) => {
    if (busyDriveId) return;
    setBusyDriveId(driveId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await updateMobileDriveStatus(driveId, status);
      onDrivesChange((prev) =>
        prev.map((d) => (d.driveId === driveId ? res.drive : d)),
      );
      setStatusMsg(`Updated "${res.drive.title}" to ${res.drive.status}.`);
    } catch (err) {
      if (err instanceof MobileApiError && err.status === 409) {
        await onReload().catch(() => undefined);
      }
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to update drive status.',
      );
    } finally {
      setBusyDriveId(null);
    }
  };

  const handleAssignRecruiter = async (recruiter: MobileManagedUser) => {
    if (!assignTarget || busyDriveId) return;
    setBusyDriveId(assignTarget.driveId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await assignMobileDriveRecruiters(assignTarget.driveId, [
        recruiter.userId,
      ]);
      setStatusMsg(
        `Assigned ${recruiter.fullName} (${recruiter.email}) to ${assignTarget.title}.`,
      );
      setAssignTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Failed to assign recruiter.',
      );
    } finally {
      setBusyDriveId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || busyDriveId) return;
    const target = deleteTarget;
    setBusyDriveId(target.driveId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await deleteMobileDrive(target.driveId);
      onDrivesChange((prev) =>
        prev.filter((d) => d.driveId !== target.driveId),
      );
      setDeleteTarget(null);
      setStatusMsg(
        res.action === 'ARCHIVED'
          ? `Archived "${target.title}" (historical records preserved).`
          : `Deleted "${target.title}".`,
      );
    } catch (err) {
      setDeleteTarget(null);
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Failed to delete drive.',
      );
    } finally {
      setBusyDriveId(null);
    }
  };

  const handleOpenApplicants = async (drive: MobileDriveItem) => {
    setAppsDrive(drive);
    setAppsLoading(true);
    setAppsList([]);
    try {
      const res = await fetchMobileDriveApplications(drive.driveId);
      setAppsList(res.items);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to load drive applicants.',
      );
    } finally {
      setAppsLoading(false);
    }
  };

  const handleAppStatus = async (
    applicationId: string,
    status: 'SHORTLISTED' | 'SELECTED' | 'REJECTED',
  ) => {
    setBusyAppId(applicationId);
    try {
      const res = await updateMobileApplicationStatus(applicationId, status);
      setAppsList((prev) =>
        prev.map((a) =>
          a.applicationId === applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Application update failed.',
      );
    } finally {
      setBusyAppId(null);
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.heading}>Placement Drives</Text>
          <Text style={styles.sub}>
            Create drafts, publish, assign recruiters, review applicants, or
            archive drives.
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => setCreateOpen(true)}
          style={styles.primaryBtn}
        >
          <Text style={styles.primaryBtnText}>Create Drive</Text>
        </Pressable>
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}

      <TextInput
        accessibilityLabel="Search drives"
        placeholder="Search drive title, company, role..."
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
          title="No placement drives"
          subtitle="Create a new draft drive or adjust your filters."
        />
      ) : (
        filteredDrives.map((d) => {
          const busy = busyDriveId === d.driveId;
          return (
            <View key={d.driveId} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{d.title}</Text>
                  <Text style={styles.sub}>
                    {d.companyName} · {d.jobRole} · {d.location}
                  </Text>
                </View>
                <StatusBadge status={d.status} />
              </View>
              <Text style={styles.meta}>
                {d.packageLpa} LPA · Min CGPA {d.minCgpa} · Fee{' '}
                {formatInr(d.participationFeeInr ?? 5000)} · Deadline{' '}
                {formatMobileDate(d.applicationDeadline)}
              </Text>
              <View style={styles.actionsRow}>
                {d.status === 'DRAFT' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void handleStatusChange(d.driveId, 'OPEN')}
                    style={styles.indigoBtn}
                  >
                    <Text style={styles.btnText}>Publish</Text>
                  </Pressable>
                ) : null}
                {d.status === 'OPEN' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void handleStatusChange(d.driveId, 'CLOSED')}
                    style={styles.amberBtn}
                  >
                    <Text style={styles.btnText}>Close</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAssignTarget(d)}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>Assign Recruiter</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleOpenApplicants(d)}
                  style={styles.outlineBtn}
                >
                  <Text style={styles.outlineBtnText}>Applicants</Text>
                </Pressable>
                {d.status !== 'OPEN' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => setDeleteTarget(d)}
                    style={styles.dangerOutlineBtn}
                  >
                    <Text style={styles.dangerOutlineText}>Delete Drive</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      {/* Create Draft Drive Modal */}
      <Modal
        visible={createOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.heading}>Create Draft Drive</Text>
            <TextInput
              accessibilityLabel="Drive Title"
              placeholder="Drive Title (e.g. Acme SDE 2027)"
              value={title}
              onChangeText={setTitle}
              style={styles.input}
            />
            <TextInput
              accessibilityLabel="Company Name"
              placeholder="Company Name"
              value={companyName}
              onChangeText={setCompanyName}
              style={styles.input}
            />
            <TextInput
              accessibilityLabel="Job Role"
              placeholder="Job Role (e.g. Software Engineer)"
              value={jobRole}
              onChangeText={setJobRole}
              style={styles.input}
            />
            <TextInput
              accessibilityLabel="Location"
              placeholder="Location (e.g. Bengaluru)"
              value={location}
              onChangeText={setLocation}
              style={styles.input}
            />
            <View style={styles.twoCol}>
              <TextInput
                accessibilityLabel="Package LPA"
                placeholder="Package LPA"
                keyboardType="decimal-pad"
                value={packageLpa}
                onChangeText={setPackageLpa}
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                accessibilityLabel="Minimum CGPA"
                placeholder="Min CGPA"
                keyboardType="decimal-pad"
                value={minCgpa}
                onChangeText={setMinCgpa}
                style={[styles.input, { flex: 1 }]}
              />
            </View>
            <TextInput
              accessibilityLabel="Allowed Branches"
              placeholder="Allowed Branches (comma separated)"
              value={branchesCsv}
              onChangeText={setBranchesCsv}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setCreateOpen(false)}
                style={styles.outlineBtn}
              >
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={creating}
                onPress={() => void handleCreateDrive()}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>
                  {creating ? 'Creating...' : 'Create Draft'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign Recruiter Modal */}
      <DetailModal
        visible={Boolean(assignTarget)}
        title="Assign Active Recruiter"
        subtitle={assignTarget?.title}
        onClose={() => setAssignTarget(null)}
      >
        {activeRecruiters.length === 0 ? (
          <EmptyState
            title="No active recruiters"
            subtitle="Approve a recruiter in the Users tab first."
          />
        ) : (
          <View style={{ gap: 8 }}>
            {activeRecruiters.map((rec) => (
              <Pressable
                key={rec.userId}
                accessibilityRole="button"
                disabled={Boolean(busyDriveId)}
                onPress={() => void handleAssignRecruiter(rec)}
                style={styles.recRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{rec.fullName}</Text>
                  <Text style={styles.sub}>
                    {rec.email} · {rec.companyName ?? 'Company N/A'}
                  </Text>
                </View>
                <Text style={styles.assignLink}>Assign</Text>
              </Pressable>
            ))}
          </View>
        )}
      </DetailModal>

      {/* Drive Applicants Review Modal */}
      <DetailModal
        visible={Boolean(appsDrive)}
        title="Drive Applicants"
        subtitle={appsDrive?.title}
        onClose={() => setAppsDrive(null)}
      >
        {appsLoading ? (
          <Text style={styles.sub}>Loading applicants...</Text>
        ) : appsList.length === 0 ? (
          <EmptyState
            title="No applicants yet"
            subtitle="Applications submitted by students will appear here."
          />
        ) : (
          <View style={{ gap: 10 }}>
            {appsList.map((a) => (
              <View key={a.applicationId} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{a.studentName}</Text>
                    <Text style={styles.sub}>
                      {a.studentEmail} · {a.studentBranch ?? 'Branch N/A'} ·
                      CGPA {a.studentCgpa ?? 'N/A'}
                    </Text>
                  </View>
                  <StatusBadge status={a.status} />
                </View>
                <View style={styles.actionsRow}>
                  {a.status === 'APPLIED' ? (
                    <>
                      <Pressable
                        accessibilityRole="button"
                        disabled={busyAppId === a.applicationId}
                        onPress={() =>
                          void handleAppStatus(a.applicationId, 'SHORTLISTED')
                        }
                        style={styles.indigoBtn}
                      >
                        <Text style={styles.btnText}>Shortlist</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={busyAppId === a.applicationId}
                        onPress={() =>
                          void handleAppStatus(a.applicationId, 'REJECTED')
                        }
                        style={styles.dangerOutlineBtn}
                      >
                        <Text style={styles.dangerOutlineText}>Reject</Text>
                      </Pressable>
                    </>
                  ) : null}
                  {a.status === 'SHORTLISTED' ||
                  a.status === 'INTERVIEW_SCHEDULED' ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyAppId === a.applicationId}
                      onPress={() =>
                        void handleAppStatus(a.applicationId, 'SELECTED')
                      }
                      style={styles.indigoBtn}
                    >
                      <Text style={styles.btnText}>Select</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}
      </DetailModal>

      <ConfirmDialog
        visible={Boolean(deleteTarget)}
        title={`Delete Drive: ${deleteTarget?.title ?? ''}`}
        message="If this drive has no applications or payments, it will be permanently deleted. Otherwise it will be archived to preserve historical records."
        confirmLabel="Confirm Delete"
        destructive
        busy={Boolean(deleteTarget && busyDriveId === deleteTarget.driveId)}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heading: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  sub: { fontSize: 12, color: '#64748B' },
  meta: { fontSize: 12, color: '#334155' },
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
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  primaryBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryBtnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  indigoBtn: {
    backgroundColor: '#4F46E5',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  amberBtn: {
    backgroundColor: '#D97706',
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    gap: 10,
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  assignLink: { fontSize: 12, fontWeight: '700', color: '#4F46E5' },
});
