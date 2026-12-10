'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import { fetchDrives, type DriveItem } from '@/features/drives/api';
import {
  createPaymentOrder,
  failPayment,
  fetchPayments,
  verifyPayment,
  type PaymentItem,
  type PaymentStatus,
} from '../api';
import {
  computePaymentSummary,
  formatDateTime,
  formatInr,
  formatPaymentAmount,
  formatShortDate,
  getCompanyInitials,
  getStatusBadgeMeta,
  isSucceededStatus,
  shortenReference,
} from '../utils';

const DEFAULT_PARTICIPATION_FEE_INR = 5000;

interface RazorpayCheckoutInstance {
  open(): void;
  on(
    event: 'payment.failed',
    handler: (resp: {
      error?: { description?: string; metadata?: { payment_id?: string } };
    }) => void,
  ): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      name: string;
      description: string;
      order_id: string;
      config?: {
        display?: {
          blocks?: Record<
            string,
            { name: string; instruments: Array<{ method: string }> }
          >;
          hide?: Array<{ method: string }>;
          sequence?: string[];
          preferences?: { show_default_blocks?: boolean };
        };
      };
      handler: (response: {
        razorpay_payment_id: string;
        razorpay_order_id: string;
        razorpay_signature: string;
      }) => void;
      modal?: { ondismiss?: () => void };
    }) => RazorpayCheckoutInstance;
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function getLatestDrivePayment(
  driveId: string,
  items: PaymentItem[],
): PaymentItem | undefined {
  const drivePayments = items
    .filter((p) => p.driveId === driveId)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  const verified = drivePayments.find((p) => isSucceededStatus(p.status));
  return verified ?? drivePayments[0];
}

export function RecruiterPaymentsDashboard() {
  const [items, setItems] = useState<PaymentItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [creatingOrderDriveId, setCreatingOrderDriveId] = useState<
    string | null
  >(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const [pendingCancel, setPendingCancel] = useState<PaymentItem | null>(null);
  const [selectedTx, setSelectedTx] = useState<PaymentItem | null>(null);
  const [instructionsOpen, setInstructionsOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>(
    'ALL',
  );
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refreshPayments = useCallback(async () => {
    const res = await fetchPayments();
    setItems(res.items);
    setNextCursor(res.nextCursor);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [payRes, drvRes] = await Promise.all([
          fetchPayments(),
          fetchDrives().catch(() => ({ items: [] as DriveItem[] })),
        ]);
        if (!cancelled) {
          setItems(payRes.items);
          setNextCursor(payRes.nextCursor);
          setDrives(drvRes.items);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load payment records.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedTx && !pendingCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingCancel && busyPaymentId !== pendingCancel.paymentId) {
          setPendingCancel(null);
        } else if (selectedTx) {
          setSelectedTx(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedTx, pendingCancel, busyPaymentId]);

  const summary = useMemo(() => computePaymentSummary(items), [items]);

  const driveById = useMemo(() => {
    const map = new Map<string, DriveItem>();
    for (const d of drives) {
      map.set(d.driveId, d);
    }
    return map;
  }, [drives]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'ALL' ||
    sortOrder !== 'newest';

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((p) => {
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'SUCCEEDED') {
          if (!isSucceededStatus(p.status)) return false;
        } else if (p.status !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      const drive = driveById.get(p.driveId);
      return (
        p.driveId.toLowerCase().includes(q) ||
        (p.driveTitle ?? '').toLowerCase().includes(q) ||
        (drive?.companyName ?? '').toLowerCase().includes(q) ||
        p.razorpayOrderId.toLowerCase().includes(q) ||
        (p.razorpayPaymentId ?? '').toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      const diff =
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === 'newest' ? -diff : diff;
    });
  }, [items, searchQuery, statusFilter, sortOrder, driveById]);

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setErrorMsg(null);
    try {
      const res = await fetchPayments(nextCursor);
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.paymentId));
        const merged = [...prev];
        for (const nextItem of res.items) {
          if (!seen.has(nextItem.paymentId)) merged.push(nextItem);
        }
        return merged;
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load more transactions.',
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function initiateOrderForDrive(drive: DriveItem) {
    if (creatingOrderDriveId) return;
    const latest = getLatestDrivePayment(drive.driveId, items);
    if (
      latest &&
      (isSucceededStatus(latest.status) ||
        latest.status === 'PENDING' ||
        latest.status === 'REFUNDED')
    ) {
      return;
    }

    const feeInr = drive.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
    setErrorMsg(null);
    setStatusMsg(null);
    setCreatingOrderDriveId(drive.driveId);
    try {
      const res = await createPaymentOrder(drive.driveId, feeInr);
      setItems((prev) => [res.payment, ...prev]);
      const driveTitle =
        res.payment.driveTitle ?? drive.title ?? `Drive ${drive.driveId}`;
      setStatusMsg(
        `Created Razorpay Test Order ${res.razorpayOrder.id} for ${formatInr(formatPaymentAmount(res.payment))}. Opening Checkout...`,
      );

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        setErrorMsg(
          'Unable to load Razorpay Checkout script. Please check your network and retry.',
        );
        return;
      }

      let settled = false;
      let lastFailureReason: string | undefined;
      const checkout = new window.Razorpay({
        key: res.keyId,
        amount: res.razorpayOrder.amount,
        currency: res.razorpayOrder.currency,
        name: 'Campus Placement Tracker',
        description: `Recruiter participation fee — ${driveTitle}`,
        order_id: res.razorpayOrder.id,
        config: {
          display: {
            blocks: {
              card_block: {
                name: 'Pay Using Domestic Test Card',
                instruments: [{ method: 'card' }],
              },
            },
            hide: [{ method: 'upi' }],
            sequence: ['block.card_block'],
            preferences: { show_default_blocks: true },
          },
        },
        handler: (rpResp) => {
          settled = true;
          void verifyPayment({
            paymentId: res.payment.paymentId,
            razorpayOrderId: rpResp.razorpay_order_id,
            razorpayPaymentId: rpResp.razorpay_payment_id,
            razorpaySignature: rpResp.razorpay_signature,
          })
            .then(async (verified) => {
              setItems((prev) =>
                prev.map((p) =>
                  p.paymentId === verified.payment.paymentId
                    ? verified.payment
                    : p,
                ),
              );
              await refreshPayments().catch(() => undefined);
              setStatusMsg('Payment verified successfully.');
            })
            .catch((verifyErr) => {
              setErrorMsg(
                verifyErr instanceof ApiClientError
                  ? verifyErr.message
                  : 'Payment signature verification failed.',
              );
            });
        },
        modal: {
          ondismiss: () => {
            if (settled) return;
            settled = true;
            void failPayment({
              paymentId: res.payment.paymentId,
              razorpayOrderId: res.razorpayOrder.id,
              reason: lastFailureReason ?? 'Checkout cancelled by recruiter',
            })
              .then(async (failedRes) => {
                setItems((prev) =>
                  prev.map((p) =>
                    p.paymentId === failedRes.payment.paymentId
                      ? failedRes.payment
                      : p,
                  ),
                );
                await refreshPayments().catch(() => undefined);
                setErrorMsg(
                  lastFailureReason ??
                    'Payment cancelled before completion. You can retry anytime.',
                );
              })
              .catch(() => undefined);
          },
        },
      });
      checkout.on('payment.failed', (failResp) => {
        lastFailureReason =
          failResp.error?.description ?? 'Razorpay test payment failed';
        setErrorMsg(lastFailureReason);
      });
      checkout.open();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to create payment order.',
      );
    } finally {
      setCreatingOrderDriveId(null);
    }
  }

  async function handleConfirmCancelPending() {
    if (!pendingCancel || busyPaymentId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyPaymentId(pendingCancel.paymentId);
    try {
      const res = await failPayment({
        paymentId: pendingCancel.paymentId,
        razorpayOrderId: pendingCancel.razorpayOrderId,
        reason: 'Cancelled abandoned pending checkout',
      });
      setItems((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setStatusMsg(
        `Pending order ${pendingCancel.razorpayOrderId} cancelled. You can now retry payment.`,
      );
      setPendingCancel(null);
    } catch (err) {
      setPendingCancel(null);
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to cancel pending order.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  }

  return (
    <section className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      {/* 1. Compact Header */}
      <header className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Payments
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
              />
              Razorpay Test Mode
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Recruiter workspace · Financial overview
          </p>
        </div>
        <p className="max-w-sm text-xs leading-relaxed text-slate-500 sm:text-right">
          Only recruiter participation fees are charged. Student applications
          remain 100% free (₹0).
        </p>
      </header>

      {/* Feedback banners */}
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {errorMsg}
        </div>
      ) : null}
      {statusMsg ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
        >
          {statusMsg}
        </div>
      ) : null}

      {/* 2. Financial Overview */}
      <div aria-label="Financial overview">
        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="h-20 animate-pulse rounded-lg border border-slate-200 bg-slate-50"
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Total Paid
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                {formatInr(summary.totalPaidInr)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Verified collections
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Successful
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-700">
                {summary.succeededCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Verified payments
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Pending
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-amber-700">
                {summary.pendingCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Awaiting completion
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Failed
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-rose-700">
                {summary.failedCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Eligible for retry
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Refunded
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-800">
                {summary.refundedCount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {summary.refundedInr > 0
                  ? `${formatInr(summary.refundedInr)} returned`
                  : 'Excluded from paid total'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 3. Assigned Drives — Primary Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Assigned Drives
            </h3>
            <p className="text-xs text-slate-500">
              Authoritative participation fee per assigned placement drive.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 2 }).map((_, idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
              />
            ))}
          </div>
        ) : drives.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
            <p className="text-sm font-medium text-slate-700">
              No assigned placement drives yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Once a TPO assigns your account to a drive, its participation fee
              will appear here.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {drives.map((d) => {
              const latestPay = getLatestDrivePayment(d.driveId, items);
              const feeInr =
                d.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
              const statusKey: PaymentStatus | 'UNPAID' =
                latestPay?.status ?? 'UNPAID';
              const badge = getStatusBadgeMeta(statusKey);
              const initials = getCompanyInitials(d.companyName);

              return (
                <article
                  key={d.driveId}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-700"
                      >
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <h4 className="truncate text-sm font-semibold text-slate-900">
                          {d.title}
                        </h4>
                        <p className="truncate text-xs text-slate-500">
                          {d.companyName}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.badgeClass}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`}
                      />
                      {badge.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-slate-500">
                        Participation Fee
                      </p>
                      <p className="text-base font-semibold tabular-nums text-slate-900">
                        {formatInr(feeInr)}
                      </p>
                      {latestPay ? (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Last order:{' '}
                          <span className="font-mono">
                            {shortenReference(latestPay.razorpayOrderId)}
                          </span>{' '}
                          · {formatShortDate(latestPay.createdAt)}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          No payment attempted yet
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {!latestPay ? (
                        <button
                          type="button"
                          disabled={creatingOrderDriveId === d.driveId}
                          onClick={() => void initiateOrderForDrive(d)}
                          className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {creatingOrderDriveId === d.driveId
                            ? 'Opening Checkout...'
                            : 'Pay Now'}
                        </button>
                      ) : latestPay.status === 'FAILED' ? (
                        <button
                          type="button"
                          disabled={creatingOrderDriveId === d.driveId}
                          onClick={() => void initiateOrderForDrive(d)}
                          className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {creatingOrderDriveId === d.driveId
                            ? 'Opening Checkout...'
                            : 'Retry Payment'}
                        </button>
                      ) : latestPay.status === 'PENDING' ? (
                        <button
                          type="button"
                          disabled={busyPaymentId === latestPay.paymentId}
                          onClick={() => setPendingCancel(latestPay)}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                        >
                          {busyPaymentId === latestPay.paymentId
                            ? 'Cancelling...'
                            : 'Cancel Pending Order'}
                        </button>
                      ) : isSucceededStatus(latestPay.status) ? (
                        <span className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                          Payment Verified
                        </span>
                      ) : latestPay.status === 'REFUNDED' ? (
                        <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
                          Refund Completed
                        </span>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Transaction History */}
      <div className="space-y-3 border-t border-slate-100 pt-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Transaction History
            </h3>
            <p className="text-xs text-slate-500">
              Complete audit trail of all payment attempts, verifications, and
              refunds.
            </p>
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('ALL');
                setSortOrder('newest');
              }}
              className="self-start rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:self-auto"
            >
              Clear Filters
            </button>
          ) : null}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <label className="block text-xs font-medium text-slate-600">
            Search
            <input
              type="text"
              placeholder="Drive, order ID, or payment ID..."
              aria-label="Search transactions"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Status
            <select
              aria-label="Filter transactions by status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | PaymentStatus)
              }
              className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
            >
              <option value="ALL">All statuses</option>
              <option value="SUCCEEDED">Succeeded</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
              <option value="REFUNDED">Refunded</option>
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Sort
            <select
              aria-label="Sort transactions by date"
              value={sortOrder}
              onChange={(e) =>
                setSortOrder(e.target.value as 'newest' | 'oldest')
              }
              className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-12 animate-pulse rounded-lg border border-slate-200 bg-slate-50"
              />
            ))}
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
            <p className="text-sm font-medium text-slate-700">
              {items.length === 0
                ? 'No transactions recorded yet'
                : 'No transactions match your filters'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {items.length === 0
                ? 'Payment records will appear here after you initiate a drive fee payment.'
                : 'Try adjusting your search query or clearing the status filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Drive / Company</th>
                    <th className="px-4 py-2.5">Amount</th>
                    <th className="hidden px-4 py-2.5 sm:table-cell">Date</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="hidden px-4 py-2.5 md:table-cell">
                      Reference
                    </th>
                    <th className="px-4 py-2.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredTransactions.map((tx) => {
                    const drive = driveById.get(tx.driveId);
                    const badge = getStatusBadgeMeta(tx.status);
                    const refId = tx.razorpayPaymentId ?? tx.razorpayOrderId;
                    return (
                      <tr
                        key={tx.paymentId}
                        className="transition-colors hover:bg-slate-50/70"
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {tx.driveTitle ??
                              drive?.title ??
                              `Drive ${tx.driveId}`}
                          </div>
                          {drive?.companyName ? (
                            <div className="text-[11px] text-slate-500">
                              {drive.companyName}
                            </div>
                          ) : null}
                          <div className="mt-0.5 text-[11px] text-slate-400 sm:hidden">
                            {formatShortDate(tx.createdAt)} ·{' '}
                            <span className="font-mono">
                              {shortenReference(refId)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                          {formatInr(formatPaymentAmount(tx))}
                        </td>
                        <td className="hidden px-4 py-3 text-slate-500 sm:table-cell">
                          {formatShortDate(tx.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.badgeClass}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`}
                            />
                            {badge.label}
                          </span>
                        </td>
                        <td className="hidden px-4 py-3 font-mono text-slate-600 md:table-cell">
                          {shortenReference(refId)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedTx(tx)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {nextCursor ? (
              <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {loadingMore ? 'Loading...' : 'Load More Transactions'}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* 5. Collapsed Test Payment Instructions */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/50">
        <button
          type="button"
          aria-expanded={instructionsOpen}
          onClick={() => setInstructionsOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <span>Test Payment Instructions</span>
          <span className="text-slate-400">
            {instructionsOpen ? 'Hide' : 'Show'}
          </span>
        </button>
        {instructionsOpen ? (
          <div className="space-y-1.5 border-t border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <p>
              UPI QR is disabled in Test Mode. Use a supported Razorpay India
              Domestic Test Card or Netbanking inside Checkout:
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                Visa: <code className="font-mono">4100 2800 0000 1007</code>
              </li>
              <li>
                Mastercard:{' '}
                <code className="font-mono">5555 5100 0008 1006</code>
              </li>
              <li>
                RuPay: <code className="font-mono">6527 6589 0000 1005</code>
              </li>
            </ul>
            <p className="text-slate-500">
              Enter any future expiry, any 3-digit CVV, and any 4–10 digit test
              OTP on the Razorpay bank simulator (or choose Netbanking →
              Success).
            </p>
          </div>
        ) : null}
      </div>

      {/* Cancel Pending Order Confirmation Dialog */}
      {pendingCancel ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-pending-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3
              id="cancel-pending-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              Cancel Pending Order
            </h3>
            <p className="text-sm text-slate-600">
              Cancel pending order{' '}
              <code className="font-mono text-xs">
                {pendingCancel.razorpayOrderId}
              </code>{' '}
              for{' '}
              <strong>
                {pendingCancel.driveTitle ?? `Drive ${pendingCancel.driveId}`}
              </strong>
              ? This marks the abandoned checkout as failed so you can start a
              fresh payment.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyPaymentId === pendingCancel.paymentId}
                onClick={() => setPendingCancel(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={busyPaymentId === pendingCancel.paymentId}
                onClick={() => void handleConfirmCancelPending()}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {busyPaymentId === pendingCancel.paymentId
                  ? 'Cancelling...'
                  : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Transaction Details Drawer */}
      {selectedTx ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-details-title"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedTx(null);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3
                    id="tx-details-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    Transaction Details
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {selectedTx.driveTitle ??
                      driveById.get(selectedTx.driveId)?.title ??
                      `Drive ${selectedTx.driveId}`}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close transaction details"
                  onClick={() => setSelectedTx(null)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>

              <dl className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">Status</dt>
                  <dd className="font-semibold text-slate-900">
                    {selectedTx.status}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">Amount</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {formatInr(formatPaymentAmount(selectedTx))} (
                    {selectedTx.currency})
                  </dd>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <dt className="text-slate-500">Razorpay Order ID</dt>
                  <dd className="mt-0.5 break-all font-mono text-slate-900">
                    {selectedTx.razorpayOrderId}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Razorpay Payment ID</dt>
                  <dd className="mt-0.5 break-all font-mono text-slate-900">
                    {selectedTx.razorpayPaymentId ?? 'Not available'}
                  </dd>
                </div>
                {selectedTx.refundId ? (
                  <div>
                    <dt className="text-slate-500">Refund ID</dt>
                    <dd className="mt-0.5 break-all font-mono text-slate-900">
                      {selectedTx.refundId}
                    </dd>
                  </div>
                ) : null}
                <div className="border-t border-slate-100 pt-3">
                  <dt className="text-slate-500">Drive</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {selectedTx.driveTitle ??
                      driveById.get(selectedTx.driveId)?.title ??
                      selectedTx.driveId}{' '}
                    <span className="font-mono text-[11px] text-slate-400">
                      ({selectedTx.driveId})
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Created At</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {formatDateTime(selectedTx.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Updated At</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {formatDateTime(selectedTx.updatedAt)}
                  </dd>
                </div>
                {selectedTx.failureReason ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                    <dt className="font-medium text-rose-800">
                      Failure Reason
                    </dt>
                    <dd className="mt-0.5 text-rose-700">
                      {selectedTx.failureReason}
                    </dd>
                  </div>
                ) : null}
                {selectedTx.refundReason ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <dt className="font-medium text-slate-800">
                      Refund Reason
                    </dt>
                    <dd className="mt-0.5 text-slate-700">
                      {selectedTx.refundReason}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
