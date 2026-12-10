import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog, StatusBadge } from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import {
  deleteMobileUpload,
  fetchMobileDownloadUrl,
  fetchMobileMyUploads,
  type MobileUploadItem,
} from '@/services/uploads-api';

export function MobileUploadsCard({
  category,
  title,
}: {
  category: 'resumes' | 'offers' | 'documents';
  title: string;
}) {
  const [items, setItems] = useState<MobileUploadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MobileUploadItem | null>(
    null,
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetchMobileMyUploads();
        setItems(res.items.filter((i) => i.category === category));
      } catch (err) {
        setErrorMsg(
          err instanceof MobileApiError
            ? err.message
            : 'Unable to load private documents',
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [category]);

  const handleOpen = async (uploadId: string) => {
    setBusyId(uploadId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetchMobileDownloadUrl(uploadId);
      await Linking.openURL(res.downloadUrl);
      setStatusMsg(`Opened ${res.fileName}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to open download URL',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || busyId) return;
    const target = pendingDelete;
    setBusyId(target.uploadId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteMobileUpload(target.uploadId);
      setItems((prev) =>
        prev.filter((item) => item.uploadId !== target.uploadId),
      );
      setStatusMsg(`Deleted ${target.fileName}.`);
      setPendingDelete(null);
    } catch (err) {
      setPendingDelete(null);
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Unable to delete file',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>
        Private S3 storage via short-lived pre-signed URLs (PDF / JPG / PNG, max
        5 MB).
      </Text>
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}
      {loading ? (
        <Text style={styles.subtitle}>Loading documents...</Text>
      ) : items.length === 0 ? (
        <Text style={styles.subtitle}>No uploaded files yet.</Text>
      ) : (
        items.map((item) => (
          <View key={item.uploadId} style={styles.row}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.itemTitle}>{item.fileName}</Text>
              <View style={styles.metaRow}>
                <Text style={styles.subtitle}>
                  {Math.max(1, Math.round(item.sizeBytes / 1024))} KB
                </Text>
                <StatusBadge status={item.status} />
              </View>
            </View>
            {item.status === 'COMPLETED' ? (
              <Pressable
                accessibilityRole="button"
                disabled={busyId === item.uploadId}
                onPress={() => void handleOpen(item.uploadId)}
                style={styles.primaryBtn}
              >
                <Text style={styles.btnText}>
                  {busyId === item.uploadId ? 'Opening...' : 'Download'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={busyId === item.uploadId}
              onPress={() => setPendingDelete(item)}
              style={styles.dangerBtn}
            >
              <Text style={styles.btnText}>Delete</Text>
            </Pressable>
          </View>
        ))
      )}
      <ConfirmDialog
        visible={Boolean(pendingDelete)}
        title="Delete Document"
        message={`Delete ${pendingDelete?.fileName ?? 'this file'} from private storage?`}
        confirmLabel="Confirm Delete"
        destructive
        busy={Boolean(pendingDelete && busyId === pendingDelete.uploadId)}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
  success: { fontSize: 13, color: '#047857' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryBtn: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  dangerBtn: {
    backgroundColor: '#E11D48',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  btnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 12 },
});
