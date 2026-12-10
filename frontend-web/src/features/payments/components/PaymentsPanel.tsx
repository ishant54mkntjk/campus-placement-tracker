'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import { fetchDrives, type DriveItem } from '@/features/drives/api';
import {
  createPaymentOrder,
  failPayment,
  fetchPayments,
  refundPayment,
  verifyPayment,
  type PaymentItem,
  type PaymentStatus,
} from '../api';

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

function formatPaymentAmount(p: PaymentItem): number {
  if (typeof p.amountInr === 'number' && !Number.isNaN(p.amountInr)) {
    return p.amountInr;
  }
  return typeof p.amountPaise === 'number'
    ? Math.round(p.amountPaise / 100)
    : 0;
}

function isRefundEligible(status: PaymentStatus): boolean {
  return status === 'SUCCEEDED' || status === 'SUCCESSFUL';
}

export function PaymentsPanel({ role }: { role: 'RECRUITER' | 'TPO_ADMIN' }) {
  const [items, setItems] = useState<PaymentItem[]>([]);
  const [drives, setDrives] = useState<DriveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refundReason, setRefundReason] = useState('Drive cancelled by TPO');
  const [pendingRefund, setPendingRefund] = useState<PaymentItem | null>(null);
  const [modalRefundReason, setModalRefundReason] = useState(
    'Drive cancelled by TPO',
  );
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [creatingOrderDriveId, setCreatingOrderDriveId] = useState<
    string | null
  >(null);

  // Admin search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>(
    'ALL',
  );
  const [dateFilter, setDateFilter] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refreshPayments = useCallback(async () => {
    const res = await fetchPayments();
    setItems(res.items);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const paymentsPromise = fetchPayments();
        const drivesPromise =
          role === 'RECRUITER'
            ? fetchDrives().catch(() => ({ items: [] as DriveItem[] }))
            : Promise.resolve({ items: [] as DriveItem[] });
        const [payRes, drvRes] = await Promise.all([
          paymentsPromise,
          drivesPromise,
        ]);
        if (!cancelled) {
          setItems(payRes.items);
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
  }, [role]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (dateFilter && !p.createdAt.startsWith(dateFilter)) return false;
      if (!q) return true;
      return (
        p.driveId.toLowerCase().includes(q) ||
        (p.driveTitle ?? '').toLowerCase().includes(q) ||
        (p.recruiterEmail ?? '').toLowerCase().includes(q) ||
        (p.recruiterId ?? p.recruiterUserId ?? '').toLowerCase().includes(q) ||
        p.razorpayOrderId.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, statusFilter, dateFilter]);

  async function initiateOrderForDrive(drive: DriveItem) {
    if (creatingOrderDriveId) return;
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
        `Created Razorpay Test Order ${res.razorpayOrder.id} for INR ${formatPaymentAmount(res.payment)}. Opening Checkout...`,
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
                    'Payment cancelled before completion. You can click Pay Now to retry.',
                );
              })
              .catch(() => undefined);
          },
        },
      });
      checkout.on('payment.failed', (failResp) => {
        // Keep the order PENDING while Checkout remains open so the recruiter can retry another card/method.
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

  async function handleCancelPendingOrder(payment: PaymentItem) {
    if (busyPaymentId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyPaymentId(payment.paymentId);
    try {
      const res = await failPayment({
        paymentId: payment.paymentId,
        razorpayOrderId: payment.razorpayOrderId,
        reason: 'Cancelled abandoned pending checkout',
      });
      setItems((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setStatusMsg(
        `Pending order ${payment.razorpayOrderId} marked FAILED. You can now click Pay Now to retry.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to cancel pending order.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleConfirmRefund() {
    if (!pendingRefund || busyPaymentId) return;
    const reason = modalRefundReason.trim();
    if (reason.length < 3) {
      setErrorMsg('Refund reason must be at least 3 characters.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyPaymentId(pendingRefund.paymentId);
    try {
      const res = await refundPayment(pendingRefund.paymentId, reason);
      setItems((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setStatusMsg(`Refunded payment ${pendingRefund.paymentId}.`);
      setPendingRefund(null);
    } catch (err) {
      setPendingRefund(null);
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Refund failed.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">
        Recruiter Drive Payments (Razorpay Test Mode)
      </h2>
      <p className="mt-1 text-xs text-slate-500">
        Student applications remain 100% free. Only recruiter participation fees
        use Razorpay Test Mode (Domestic Test Card / Netbanking — UPI QR
        disabled in Test Mode).
      </p>
      {role === 'RECRUITER' && (
        <p className="mt-1 text-xs text-slate-500">
          Supported Razorpay India Test Cards: Visa{' '}
          <code className="font-mono">4100 2800 0000 1007</code>, Mastercard{' '}
          <code className="font-mono">5555 5100 0008 1006</code>, or RuPay{' '}
          <code className="font-mono">6527 6589 0000 1005</code> (any future
          expiry, any 3-digit CVV; on the Razorpay bank simulator enter any 4–10
          digit test OTP or use Netbanking → Success).
        </p>
      )}

      {role === 'RECRUITER' ? (
        <div className="mt-4 space-y-3">
          {drives.length === 0 ? (
            <p className="text-sm text-slate-500">
              No assigned placement drives available for payment yet.
            </p>
          ) : (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase text-slate-600">
                Assigned Drives Participation Fee
              </p>
              {drives.map((d) => {
                const latestPay = items.find((p) => p.driveId === d.driveId);
                const feeInr =
                  d.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
                return (
                  <div
                    key={d.driveId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-white px-3 py-2 text-sm shadow-xs"
                  >
                    <div>
                      <span className="font-medium text-slate-900">
                        {d.title} — {d.companyName}
                      </span>
                      <span className="ml-2 text-xs text-slate-500">
                        Fee: INR {feeInr.toLocaleString('en-IN')} · Status:{' '}
                        <strong>{latestPay?.status ?? 'UNPAID'}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(!latestPay || latestPay.status === 'FAILED') && (
                        <button
                          type="button"
                          disabled={creatingOrderDriveId === d.driveId}
                          onClick={() => void initiateOrderForDrive(d)}
                          className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {creatingOrderDriveId === d.driveId
                            ? 'Opening Checkout...'
                            : 'Pay Now'}
                        </button>
                      )}
                      {latestPay?.status === 'PENDING' && (
                        <button
                          type="button"
                          disabled={busyPaymentId === latestPay.paymentId}
                          onClick={() =>
                            void handleCancelPendingOrder(latestPay)
                          }
                          className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                        >
                          Cancel Pending Order
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {role === 'TPO_ADMIN' ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <label className="text-xs font-medium text-slate-700 sm:col-span-2">
            Default Refund Reason
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Search Payments
            <input
              type="text"
              placeholder="Drive, recruiter, order ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <div className="flex gap-2">
            <label className="flex-1 text-xs font-medium text-slate-700">
              Status
              <select
                aria-label="Filter payments by status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | PaymentStatus)
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              >
                <option value="ALL">All</option>
                <option value="PENDING">PENDING</option>
                <option value="SUCCEEDED">SUCCEEDED</option>
                <option value="FAILED">FAILED</option>
                <option value="REFUNDED">REFUNDED</option>
              </select>
            </label>
            <label className="flex-1 text-xs font-medium text-slate-700">
              Date
              <input
                type="date"
                aria-label="Filter payments by date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
            </label>
          </div>
        </div>
      ) : null}

      {errorMsg ? (
        <p role="alert" className="mt-2 text-sm text-rose-600">
          {errorMsg}
        </p>
      ) : null}
      {statusMsg ? (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {statusMsg}
        </p>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        {loading ? (
          <p className="text-sm text-slate-500">Loading payments...</p>
        ) : filteredItems.length === 0 ? (
          <p className="text-sm text-slate-500">No payments recorded yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Recruiter</th>
                <th className="py-2 pr-3">Drive</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Order / Payment ID</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Refund</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((p) => (
                <tr key={p.paymentId}>
                  <td className="py-2.5 pr-3 text-slate-700">
                    {p.recruiterEmail ?? p.recruiterId ?? p.recruiterUserId}
                  </td>
                  <td className="py-2.5 pr-3 font-medium text-slate-900">
                    {p.driveTitle ?? `Drive ${p.driveId}`}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">
                    INR {formatPaymentAmount(p)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-600">
                    <div>{p.razorpayOrderId}</div>
                    {p.razorpayPaymentId && (
                      <div className="text-[11px] text-slate-400">
                        {p.razorpayPaymentId}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{p.status}</td>
                  <td className="py-2.5 pr-3 text-slate-500">
                    {new Date(p.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">
                    {p.refundId ? (
                      <span title={p.refundReason}>{p.refundId}</span>
                    ) : p.status === 'REFUNDED' ? (
                      'REFUNDED'
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5">
                    {role === 'TPO_ADMIN' && isRefundEligible(p.status) ? (
                      <button
                        type="button"
                        disabled={busyPaymentId === p.paymentId}
                        onClick={() => {
                          setModalRefundReason(refundReason);
                          setPendingRefund(p);
                        }}
                        className="rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        Refund
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {pendingRefund ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-xl bg-white p-6 shadow-xl">
            <h3
              id="refund-dialog-title"
              className="text-base font-semibold text-slate-900"
            >
              Confirm Refund
            </h3>
            <p className="text-sm text-slate-600">
              Refund <strong>INR {formatPaymentAmount(pendingRefund)}</strong>{' '}
              for{' '}
              <strong>
                {pendingRefund.driveTitle ?? pendingRefund.driveId}
              </strong>{' '}
              (
              {pendingRefund.recruiterEmail ??
                pendingRefund.recruiterId ??
                pendingRefund.recruiterUserId}
              )?
            </p>
            <label className="block text-xs font-medium text-slate-700">
              Refund Reason
              <input
                type="text"
                value={modalRefundReason}
                onChange={(e) => setModalRefundReason(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyPaymentId === pendingRefund.paymentId}
                onClick={() => setPendingRefund(null)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyPaymentId === pendingRefund.paymentId}
                onClick={() => void handleConfirmRefund()}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {busyPaymentId === pendingRefund.paymentId
                  ? 'Refunding...'
                  : 'Confirm Refund'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
