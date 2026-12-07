import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MobileUploadsCard } from '@/components/MobileUploadsCard';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { ProfileSection } from '@/components/ProfileSection';
import { MobileApiError } from '@/services/auth-api';
import {
  fetchMobileDriveApplications,
  fetchMobileDrives,
  updateMobileApplicationStatus,
  type MobileApplicationItem,
  type MobileDriveItem,
} from '@/services/placement-api';

export default function RecruiterHomeScreen() {
  const [drives, setDrives] = useState<MobileDriveItem[]>([]);
  const [applicants, setApplicants] = useState<MobileApplicationItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const dRes = await fetchMobileDrives();
        setDrives(dRes.items);
        if (dRes.items[0]?.driveId) {
          const aRes = await fetchMobileDriveApplications(
            dRes.items[0].driveId,
          );
          setApplicants(aRes.items);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof MobileApiError
            ? err.message
            : 'Unable to load assigned drives',
        );
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleShortlist = async (applicationId: string) => {
    try {
      const res = await updateMobileApplicationStatus(
        applicationId,
        'SHORTLISTED',
      );
      setApplicants((prev) =>
        prev.map((a) =>
          a.applicationId === applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Shortlist failed',
      );
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ProfileSection />
      <NotificationsPanel />
      <MobileUploadsCard category="offers" title="Offer Letters (Private S3)" />
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      <View style={styles.card}>
        <Text style={styles.title}>Assigned Drives & Applicants</Text>
        {loading ? (
          <Text style={styles.subtitle}>Loading...</Text>
        ) : drives.length === 0 ? (
          <Text style={styles.subtitle}>No assigned drives yet.</Text>
        ) : applicants.length === 0 ? (
          <Text style={styles.subtitle}>
            No applicants for {drives[0]?.title}.
          </Text>
        ) : (
          applicants.map((a) => (
            <View key={a.applicationId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{a.studentName}</Text>
                <Text style={styles.subtitle}>
                  {a.studentEmail} · {a.status}
                </Text>
              </View>
              {a.status === 'APPLIED' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleShortlist(a.applicationId)}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.btnText}>Shortlist</Text>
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
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 16,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  title: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  itemTitle: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  subtitle: { fontSize: 13, color: '#64748B' },
  error: { fontSize: 13, color: '#DC2626' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryBtn: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  btnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 12 },
});
