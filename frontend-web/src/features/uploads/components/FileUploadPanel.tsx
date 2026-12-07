'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  completeUpload,
  createUploadIntent,
  deleteUpload,
  fetchMyUploads,
  getUploadDownloadUrl,
  uploadFileToPresignedUrl,
  type UploadCategory,
  type UploadItem,
} from '../api';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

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

    setSubmitting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const intent = await createUploadIntent({
        category,
        fileName: selectedFile.name,
        contentType: selectedFile.type,
        sizeBytes: selectedFile.size,
        ...(driveId ? { driveId } : {}),
        ...(applicationId ? { applicationId } : {}),
      });
      await uploadFileToPresignedUrl(intent.presignedPutUrl, selectedFile);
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

  async function handleDownload(uploadId: string) {
    setErrorMsg(null);
    try {
      const res = await getUploadDownloadUrl(uploadId);
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to generate download URL.',
      );
    }
  }

  async function handleDelete(uploadId: string) {
    setErrorMsg(null);
    try {
      await deleteUpload(uploadId);
      setItems((prev) => prev.filter((item) => item.uploadId !== uploadId));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Delete failed.',
      );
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
                    onClick={() => void handleDownload(item.uploadId)}
                    className="rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-900"
                  >
                    Download
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleDelete(item.uploadId)}
                  className="rounded bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700"
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
