import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog, StatusBadge } from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import {
  MAX_MOBILE_UPLOAD_BYTES,
  completeMobileUpload,
  createMobileUploadIntent,
  deleteMobileUpload,
  fetchMobileDownloadUrl,
  fetchMobileMyUploads,
  normalizeMobileUploadFilename,
  resolveMobileUploadMimeType,
  uploadMobileBlobToPresignedUrl,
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
  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MobileUploadItem | null>(
    null,
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadUploads = useCallback(async () => {
    const res = await fetchMobileMyUploads();
    setItems(res.items.filter((i) => i.category === category));
  }, [category]);

  useEffect(() => {
    let cancelled = false;
    fetchMobileMyUploads()
      .then((res) => {
        if (!cancelled) {
          setItems(res.items.filter((i) => i.category === category));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof MobileApiError
              ? err.message
              : 'Unable to load private documents',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  const handlePickAndUpload = async () => {
    if (uploading) return;
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (picked.canceled || !picked.assets || picked.assets.length === 0) {
        return;
      }

      const asset = picked.assets[0]!;
      const resolvedMime = resolveMobileUploadMimeType(
        asset.mimeType,
        asset.name,
      );
      if (!resolvedMime) {
        setErrorMsg('Only PDF, JPG/JPEG, and PNG files are allowed.');
        return;
      }

      if (
        typeof asset.size === 'number' &&
        (asset.size <= 0 || asset.size > MAX_MOBILE_UPLOAD_BYTES)
      ) {
        setErrorMsg('File size must be between 1 byte and 5 MB.');
        return;
      }

      const normalizedName = normalizeMobileUploadFilename(
        asset.name,
        resolvedMime,
      );
      if (!normalizedName) {
        setErrorMsg(
          'Filename is empty or contains only unsupported characters. Rename the file and try again.',
        );
        return;
      }

      setUploading(true);
      setUploadStage('Reading selected file...');

      const fileRes = await fetch(asset.uri);
      if (!fileRes.ok) {
        throw new Error('Unable to read the selected file from device.');
      }
      const blob = await fileRes.blob();
      const sizeBytes =
        typeof asset.size === 'number' && asset.size > 0
          ? asset.size
          : blob.size;

      if (sizeBytes <= 0 || sizeBytes > MAX_MOBILE_UPLOAD_BYTES) {
        setErrorMsg('File size must be between 1 byte and 5 MB.');
        return;
      }

      setUploadStage('Requesting secure upload slot...');
      const intent = await createMobileUploadIntent({
        category,
        fileName: normalizedName,
        contentType: resolvedMime,
        sizeBytes,
      });

      setUploadStage('Uploading to private storage...');
      await uploadMobileBlobToPresignedUrl(
        intent.presignedPutUrl,
        blob,
        resolvedMime,
      );

      setUploadStage('Finalizing upload...');
      const completed = await completeMobileUpload(intent.upload.uploadId);
      await loadUploads().catch(() => {
        setItems((prev) => [completed.upload, ...prev]);
      });
      setStatusMsg(`Uploaded ${completed.upload.fileName} securely.`);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Upload failed.',
      );
    } finally {
      setUploading(false);
      setUploadStage(null);
    }
  };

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
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>
            Private S3 storage via short-lived pre-signed URLs (PDF / JPG / PNG,
            max 5 MB).
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={uploading}
          onPress={() => void handlePickAndUpload()}
          style={[styles.uploadBtn, uploading ? styles.disabledBtn : null]}
        >
          <Text style={styles.btnText}>
            {uploading ? 'Uploading...' : 'Upload File'}
          </Text>
        </Pressable>
      </View>
      {uploadStage ? <Text style={styles.progress}>{uploadStage}</Text> : null}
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
  progress: { fontSize: 12, color: '#4F46E5', fontWeight: '600' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  uploadBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  disabledBtn: { opacity: 0.5 },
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
