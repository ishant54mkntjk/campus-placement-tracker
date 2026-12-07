import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MobileUploadsCard } from '@/components/MobileUploadsCard';
import { NotificationsPanel } from '@/components/NotificationsPanel';
import { ProfileSection } from '@/components/ProfileSection';
import {
  loadCachedPlacementSnapshot,
  saveCachedDrivesAndApplications,
} from '@/offline/sqlite-store';
import { useOfflineSync } from '@/offline/use-offline-sync';
import { MobileApiError } from '@/services/auth-api';
import {
  applyToMobileDrive,
  fetchMobileDrives,
  fetchMobileMyApplications,
  fetchMobileMyOffers,
  respondToMobileOffer,
  withdrawMobileApplication,
  type MobileApplicationItem,
  type MobileDriveItem,
  type MobileOfferItem,
} from '@/services/placement-api';
import { useAuthStore } from '@/stores/auth-store';

export default function StudentHomeScreen() {
  const user = useAuthStore((s) => s.user);
  const [drives, setDrives] = useState<MobileDriveItem[]>([]);
  const [applications, setApplications] = useState<MobileApplicationItem[]>([]);
  const [offers, setOffers] = useState<MobileOfferItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadServerData = useCallback(async () => {
    const [dRes, aRes, oRes] = await Promise.all([
      fetchMobileDrives(),
      fetchMobileMyApplications(),
      fetchMobileMyOffers(),
    ]);
    setDrives(dRes.items);
    setApplications(aRes.items);
    setOffers(oRes.items);
    if (user?.userId && user?.institutionId) {
      await saveCachedDrivesAndApplications({
        userId: user.userId,
        institutionId: user.institutionId,
        drives: dRes.items,
        applications: aRes.items,
      }).catch(() => {});
    }
  }, [user?.userId, user?.institutionId]);

  const offlineSync = useOfflineSync({
    userId: user?.userId,
    institutionId: user?.institutionId,
    refreshCache: loadServerData,
  });

  useEffect(() => {
    void (async () => {
      if (user?.userId && user?.institutionId) {
        try {
          const cached = await loadCachedPlacementSnapshot(
            user.userId,
            user.institutionId,
          );
          if (cached.drives.length > 0 || cached.applications.length > 0) {
            setDrives(cached.drives);
            setApplications(cached.applications);
          }
        } catch {
          // SQLite unavailable in non-mocked unit tests
        }
      }
      try {
        await loadServerData();
      } catch (err) {
        if (err instanceof MobileApiError) {
          setErrorMsg(err.message);
        } else {
          setOfflineNotice('Offline mode: showing cached placement data.');
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [loadServerData, user?.userId, user?.institutionId]);

  const handleApply = async (driveId: string) => {
    setErrorMsg(null);
    setOfflineNotice(null);
    if (!offlineSync.isOnline && user?.userId && user?.institutionId) {
      await offlineSync.queueAction('APPLY_DRIVE', driveId, {});
      setOfflineNotice('Queued drive application for offline sync.');
      return;
    }
    try {
      const res = await applyToMobileDrive(driveId);
      setApplications((prev) => [res.application, ...prev]);
      setDrives((prev) =>
        prev.map((d) =>
          d.driveId === driveId ? { ...d, hasApplied: true } : d,
        ),
      );
    } catch (err) {
      if (err instanceof MobileApiError) {
        setErrorMsg(err.message);
      } else if (user?.userId && user?.institutionId) {
        await offlineSync.queueAction('APPLY_DRIVE', driveId, {});
        setOfflineNotice('Network unavailable. Queued application offline.');
      } else {
        setErrorMsg('Application failed');
      }
    }
  };

  const handleWithdraw = async (applicationId: string) => {
    setErrorMsg(null);
    setOfflineNotice(null);
    if (!offlineSync.isOnline && user?.userId && user?.institutionId) {
      await offlineSync.queueAction('WITHDRAW_APPLICATION', applicationId, {});
      setOfflineNotice('Queued application withdrawal for offline sync.');
      return;
    }
    try {
      const res = await withdrawMobileApplication(applicationId);
      setApplications((prev) =>
        prev.map((a) =>
          a.applicationId === applicationId ? res.application : a,
        ),
      );
    } catch (err) {
      if (err instanceof MobileApiError) {
        setErrorMsg(err.message);
      } else if (user?.userId && user?.institutionId) {
        await offlineSync.queueAction(
          'WITHDRAW_APPLICATION',
          applicationId,
          {},
        );
        setOfflineNotice('Network unavailable. Queued withdrawal offline.');
      } else {
        setErrorMsg('Withdrawal failed');
      }
    }
  };

  const handleOfferAccept = async (applicationId: string) => {
    try {
      const res = await respondToMobileOffer(applicationId, 'ACCEPTED');
      setOffers((prev) =>
        prev.map((o) => (o.applicationId === applicationId ? res.offer : o)),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Offer accept failed',
      );
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ProfileSection />
      <NotificationsPanel />
      <MobileUploadsCard category="resumes" title="My Resumes (Private S3)" />
      {offlineSync.outboxItems.length > 0 ||
      !offlineSync.isOnline ||
      offlineNotice ? (
        <View style={styles.card}>
          <Text style={styles.title}>
            Offline & Sync Outbox ({offlineSync.isOnline ? 'Online' : 'Offline'}
            )
          </Text>
          {offlineNotice ? (
            <Text style={styles.subtitle}>{offlineNotice}</Text>
          ) : null}
          {offlineSync.lastResult?.status === 'PAUSED_AUTH' ? (
            <Text style={styles.error}>
              Sync paused: session expired. Please sign in again.
            </Text>
          ) : null}
          {offlineSync.outboxItems.map((op) => (
            <View key={op.opId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>
                  {op.opType} · {op.status}
                </Text>
                {op.lastError ? (
                  <Text style={styles.error}>{op.lastError}</Text>
                ) : null}
              </View>
              {op.status === 'FAILED' || op.status === 'CONFLICT' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void offlineSync.dismissItem(op.opId)}
                  style={styles.dangerBtn}
                >
                  <Text style={styles.btnText}>Dismiss</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          {offlineSync.isOnline && offlineSync.outboxItems.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void offlineSync.syncNow()}
              style={styles.primaryBtn}
            >
              <Text style={styles.btnText}>
                {offlineSync.syncing ? 'Syncing...' : 'Sync Now'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.title}>Open Placement Drives</Text>
        {loading ? (
          <Text style={styles.subtitle}>Loading drives...</Text>
        ) : drives.length === 0 ? (
          <Text style={styles.subtitle}>No open placement drives yet.</Text>
        ) : (
          drives.map((d) => (
            <View key={d.driveId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>
                  {d.title} ({d.companyName})
                </Text>
                <Text style={styles.subtitle}>
                  {d.jobRole} · {d.packageLpa} LPA
                </Text>
              </View>
              {!d.hasApplied && d.eligibility?.eligible !== false ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleApply(d.driveId)}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.btnText}>Apply</Text>
                </Pressable>
              ) : (
                <Text style={styles.subtitle}>
                  {d.hasApplied ? 'Applied' : 'Ineligible'}
                </Text>
              )}
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>My Applications</Text>
        {applications.length === 0 ? (
          <Text style={styles.subtitle}>No applications submitted.</Text>
        ) : (
          applications.map((a) => (
            <View key={a.applicationId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>
                  {a.driveTitle} · {a.status}
                </Text>
              </View>
              {a.status === 'APPLIED' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleWithdraw(a.applicationId)}
                  style={styles.dangerBtn}
                >
                  <Text style={styles.btnText}>Withdraw</Text>
                </Pressable>
              ) : null}
            </View>
          ))
        )}
      </View>

      {offers.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.title}>My Offers</Text>
          {offers.map((o) => (
            <View key={o.offerId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>
                  {o.companyName} — {o.roleTitle} ({o.status})
                </Text>
              </View>
              {o.status === 'ISSUED' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleOfferAccept(o.applicationId)}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.btnText}>Accept Offer</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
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
  dangerBtn: {
    backgroundColor: '#E11D48',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  btnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 12 },
});
