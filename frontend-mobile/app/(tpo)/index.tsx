import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { ProfileSection } from '@/components/ProfileSection';
import { MobileApiError } from '@/services/auth-api';
import {
  fetchMobileDrives,
  updateMobileDriveStatus,
  type MobileDriveItem,
} from '@/services/placement-api';
import {
  fetchMobileUsers,
  updateMobileUserStatus,
  type MobileManagedUser,
} from '@/services/users-api';

export default function TpoHomeScreen() {
  const [users, setUsers] = useState<MobileManagedUser[]>([]);
  const [drives, setDrives] = useState<MobileDriveItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const [usersRes, drivesRes] = await Promise.all([
          fetchMobileUsers({
            role: 'RECRUITER',
            status: 'PENDING_APPROVAL',
          }),
          fetchMobileDrives(),
        ]);
        setUsers(usersRes?.items ?? []);
        setDrives(drivesRes?.items ?? []);
      } catch (err) {
        setErrorMsg(
          err instanceof MobileApiError
            ? err.message
            : 'Unable to load TPO data',
        );
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handlePublishDrive = async (driveId: string) => {
    try {
      const res = await updateMobileDriveStatus(driveId, 'OPEN');
      setDrives((prev) =>
        prev.map((d) => (d.driveId === driveId ? res.drive : d)),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Drive publish failed',
      );
    }
  };

  const handleApprove = async (userId: string) => {
    try {
      const res = await updateMobileUserStatus(userId, {
        accountStatus: 'ACTIVE',
      });
      setUsers((prev) => prev.map((u) => (u.userId === userId ? res.user : u)));
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Approval failed',
      );
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ProfileSection />
      <NotificationsPanel />
      <View style={styles.section}>
        <Text style={styles.heading}>Pending Recruiter Approvals</Text>
        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
        {loading ? (
          <Text style={styles.muted}>Loading...</Text>
        ) : users.length === 0 ? (
          <Text style={styles.muted}>No pending recruiters.</Text>
        ) : (
          users.map((u) => (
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
                  onPress={() => void handleApprove(u.userId)}
                  style={styles.approveBtn}
                >
                  <Text style={styles.approveText}>Approve</Text>
                </Pressable>
              ) : null}
            </View>
          ))
        )}
      </View>
      <View style={styles.section}>
        <Text style={styles.heading}>Placement Drives</Text>
        {drives.length === 0 ? (
          <Text style={styles.muted}>No placement drives found.</Text>
        ) : (
          drives.map((d) => (
            <View key={d.driveId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>
                  {d.title} ({d.companyName})
                </Text>
                <Text style={styles.muted}>
                  {d.packageLpa} LPA · {d.status}
                </Text>
              </View>
              {d.status === 'DRAFT' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handlePublishDrive(d.driveId)}
                  style={styles.approveBtn}
                >
                  <Text style={styles.approveText}>Publish</Text>
                </Pressable>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 16 },
  section: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 16,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  heading: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontWeight: '600', color: '#0F172A' },
  muted: { fontSize: 13, color: '#64748B' },
  error: { fontSize: 13, color: '#DC2626' },
  approveBtn: {
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
  },
  approveText: { color: '#FFFFFF', fontWeight: '600', fontSize: 12 },
});
