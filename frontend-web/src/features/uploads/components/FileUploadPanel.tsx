'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  completeUpload,
  createUploadIntent,
  deleteUpload,
  downloadPresignedUpload,
  fetchMyUploads,
  uploadFileToPresignedUrl,
  type UploadCategory,
  type UploadItem,
} from '../api';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 120;
const MIN_FILENAME_LENGTH = 3;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

const MIME_DEFAULT_EXT: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

const MIME_VALID_EXTS: Readonly<Record<string, readonly string[]>> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

/**
 * Normalizes a user-selected filename to match backend SAFE_FILENAME_PATTERN
 * (`^[A-Za-z0-9._ -]{3,120}$`) and MIME extension requirements without
 * weakening backend validation. Returns null when the filename has no
 * usable characters left.
 */
export function normalizeUploadFilename(
  rawName: string,
  contentType: string,
): string | null {
  const validExts = MIME_VALID_EXTS[contentType];
  if (!validExts) return null;

  const trimmed = rawName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  const rawExt = lastDot > 0 ? trimmed.slice(lastDot).toLowerCase() : '';
  const ext = validExts.includes(rawExt)
    ? rawExt
    : (MIME_DEFAULT_EXT[contentType] ?? '');
  const rawBase = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;

  const cleanedBase = rawBase
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .replace(/__+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');

  if (!cleanedBase) {
    return null;
  }

  const maxBaseLen = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  const boundedBase = cleanedBase.slice(0, maxBaseLen).replace(/[_.-]+$/g, '');

  if (!boundedBase) {
    return null;
  }

  const finalName = `${boundedBase}${ext}`;
  if (
    finalName.length < MIN_FILENAME_LENGTH ||
    finalName.length > MAX_FILENAME_LENGTH
  ) {
    return null;
  }
  return finalName;
}

export function FileUploadPanel({
  category,
  title,
  driveId,
  applicationId,
}: {
  category: UploadCategory;
  title: string;
  driveId?: string;
  applicationId?: string;
}) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<UploadItem | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMyUploads()
      .then((res) => {
        if (cancelled) return;
        setItems(res.items.filter((i) => i.category === category));
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load uploads.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  async function handleUpload() {
    if (!selectedFile) {
      setErrorMsg('Please select a PDF, JPG, or PNG file.');
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(selectedFile.type)) {
      setErrorMsg('Only PDF, JPG/JPEG, and PNG files are allowed.');
      return;
    }
    if (selectedFile.size <= 0 || selectedFile.size > MAX_FILE_BYTES) {
      setErrorMsg('File size must be between 1 byte and 5 MB.');
      return;
    }

    const normalizedName = normalizeUploadFilename(
      selectedFile.name,
      selectedFile.type,
    );
    if (!normalizedName) {
      setErrorMsg(
        'Filename is empty or contains only unsupported characters. Rename the file using letters or numbers and try again.',
      );
      return;
    }

    const uploadFile =
      normalizedName === selectedFile.name
        ? selectedFile
        : new File([selectedFile], normalizedName, { type: selectedFile.type });

    setSubmitting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const intent = await createUploadIntent({
        category,
        fileName: normalizedName,
        contentType: uploadFile.type,
        sizeBytes: uploadFile.size,
        ...(driveId ? { driveId } : {}),
        ...(applicationId ? { applicationId } : {}),
      });
      await uploadFileToPresignedUrl(intent.presignedPutUrl, uploadFile);
      const completed = await completeUpload(intent.upload.uploadId);
      setItems((prev) => [completed.upload, ...prev]);
      setSelectedFile(null);
      setStatusMsg(`Uploaded ${completed.upload.fileName} securely.`);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Upload failed.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function triggerBrowserDownload(blob: Blob, fileName: string) {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  async function handleDownload(item: UploadItem) {
    setDownloadingId(item.uploadId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { blob, fileName } = await downloadPresignedUpload(
        item.uploadId,
        item.fileName,
      );
      triggerBrowserDownload(blob, fileName);
      setStatusMsg(`Downloaded ${fileName}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Unable to download file.',
      );
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || deletingId) return;
    setDeletingId(pendingDelete.uploadId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteUpload(pendingDelete.uploadId);
      setItems((prev) =>
        prev.filter((item) => item.uploadId !== pendingDelete.uploadId),
      );
      setStatusMsg(`Deleted ${pendingDelete.fileName}.`);
      setPendingDelete(null);
    } catch (err) {
      setPendingDelete(null);
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Delete failed.',
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-xs text-slate-500">
        Private S3 storage via short-lived pre-signed URLs. Max size 5 MB.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          aria-label={title}
          onChange={(e) => {
            setSelectedFile(e.target.files?.[0] ?? null);
            setErrorMsg(null);
          }}
          className="text-sm text-slate-700"
        />
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleUpload()}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {submitting ? 'Uploading...' : 'Upload File'}
        </button>
      </div>

      {errorMsg ? (
        <p role="alert" className="mt-2 text-sm text-rose-600">
          {errorMsg}
        </p>
      ) : null}
      {statusMsg ? (
        <p className="mt-2 text-sm text-emerald-700">{statusMsg}</p>
      ) : null}

      <div className="mt-4 space-y-2">
        {loading ? (
          <p className="text-sm text-slate-500">Loading files...</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500">No files uploaded yet.</p>
        ) : (
          items.map((item) => (
            <div
              key={item.uploadId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm"
            >
              <div>
                <span className="font-medium text-slate-900">
                  {item.fileName}
                </span>
                <span className="ml-2 text-xs text-slate-500">
                  ({Math.max(1, Math.round(item.sizeBytes / 1024))} KB ·{' '}
                  {item.status})
                </span>
              </div>
              <div className="flex items-center gap-2">
                {item.status === 'COMPLETED' ? (
                  <button
                    type="button"
                    disabled={downloadingId === item.uploadId}
                    onClick={() => void handleDownload(item)}
                    className="rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    {downloadingId === item.uploadId
                      ? 'Downloading...'
                      : 'Download'}
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={deletingId === item.uploadId}
                  onClick={() => setPendingDelete(item)}
                  className="rounded bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {deletingId === item.uploadId ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {pendingDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-upload-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3
              id="delete-upload-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              Delete Document
            </h3>
            <p className="text-sm text-slate-600">
              Delete <strong>{pendingDelete.fileName}</strong>? This removes the
              file from private storage and cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingId === pendingDelete.uploadId}
                onClick={() => setPendingDelete(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId === pendingDelete.uploadId}
                onClick={() => void handleConfirmDelete()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingId === pendingDelete.uploadId
                  ? 'Deleting...'
                  : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
