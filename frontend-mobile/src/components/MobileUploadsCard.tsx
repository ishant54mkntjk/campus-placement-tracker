import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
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
    try {
      const res = await fetchMobileDownloadUrl(uploadId);
      await Linking.openURL(res.downloadUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to open download URL',
      );
    }
  };

  const handleDelete = async (uploadId: string) => {
    try {
      await deleteMobileUpload(uploadId);
      setItems((prev) => prev.filter((item) => item.uploadId !== uploadId));
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Unable to delete file',
      );
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {loading ? (
        <Text style={styles.subtitle}>Loading documents...</Text>
      ) : items.length === 0 ? (
        <Text style={styles.subtitle}>No uploaded files yet.</Text>
      ) : (
        items.map((item) => (
          <View key={item.uploadId} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>
                {item.fileName} ({item.status})
              </Text>
            </View>
            {item.status === 'COMPLETED' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleOpen(item.uploadId)}
                style={styles.primaryBtn}
              >
                <Text style={styles.btnText}>Download</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleDelete(item.uploadId)}
              style={styles.dangerBtn}
            >
              <Text style={styles.btnText}>Delete</Text>
            </Pressable>
          </View>
        ))
      )}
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
