'use client';

import { useEffect, useState } from 'react';
import { ApiClientError } from '@/features/auth/api';
import {
  createPaymentOrder,
  fetchPayments,
  refundPayment,
  verifyPayment,
  type PaymentItem,
} from '../api';

export function PaymentsPanel({ role }: { role: 'RECRUITER' | 'TPO_ADMIN' }) {
  const [items, setItems] = useState<PaymentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [driveId, setDriveId] = useState('');
  const [amountInr, setAmountInr] = useState('5000');
  const [activeOrder, setActiveOrder] = useState<{
    paymentId: string;
    orderId: string;
    keyId: string;
  } | null>(null);
  const [razorpayPaymentId, setRazorpayPaymentId] = useState('');
  const [razorpaySignature, setRazorpaySignature] = useState('');
  const [refundReason, setRefundReason] = useState('Drive cancelled by TPO');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPayments()
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load payment records.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await createPaymentOrder(driveId.trim(), Number(amountInr));
      setItems((prev) => [res.payment, ...prev]);
      setActiveOrder({
        paymentId: res.payment.paymentId,
        orderId: res.razorpayOrder.id,
        keyId: res.keyId,
      });
      setStatusMsg(
        `Created Razorpay Test Order ${res.razorpayOrder.id} (${res.keyId}).`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to create payment order.',
      );
    }
  }

  async function handleVerifyOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await verifyPayment({
        paymentId: activeOrder.paymentId,
        razorpayOrderId: activeOrder.orderId,
        razorpayPaymentId: razorpayPaymentId.trim(),
        razorpaySignature: razorpaySignature.trim(),
      });
      setItems((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setActiveOrder(null);
      setRazorpayPaymentId('');
      setRazorpaySignature('');
      setStatusMsg('Payment verified successfully.');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Payment verification failed.',
      );
    }
  }

  async function handleRefund(paymentId: string) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await refundPayment(paymentId, refundReason.trim());
      setItems((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setStatusMsg(`Refunded payment ${paymentId}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Refund failed.',
      );
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">
        Recruiter Drive Payments (Razorpay Test Mode)
      </h2>
      <p className="mt-1 text-xs text-slate-500">
        Student applications remain 100% free. Only recruiter participation fees
        use Razorpay Test Mode.
      </p>

      {role === 'RECRUITER' ? (
        <form
          onSubmit={(e) => void handleCreateOrder(e)}
          className="mt-4 flex flex-wrap items-end gap-3"
        >
          <label className="text-xs font-medium text-slate-700">
            Drive ID
            <input
              type="text"
              required
              value={driveId}
              onChange={(e) => setDriveId(e.target.value)}
              placeholder="drv_..."
              className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Amount (INR)
            <input
              type="number"
              required
              min={100}
              max={500000}
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value)}
              className="mt-1 block w-32 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Create Test Order
          </button>
        </form>
      ) : null}

      {activeOrder ? (
        <form
          onSubmit={(e) => void handleVerifyOrder(e)}
          className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-indigo-100 bg-indigo-50 p-3"
        >
          <label className="text-xs font-medium text-slate-700">
            Razorpay Payment ID
            <input
              type="text"
              required
              value={razorpayPaymentId}
              onChange={(e) => setRazorpayPaymentId(e.target.value)}
              placeholder="pay_..."
              className="mt-1 block rounded border border-slate-300 bg-white px-2.5 py-1 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Razorpay Signature
            <input
              type="text"
              required
              value={razorpaySignature}
              onChange={(e) => setRazorpaySignature(e.target.value)}
              placeholder="HMAC SHA-256 hex"
              className="mt-1 block rounded border border-slate-300 bg-white px-2.5 py-1 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
          >
            Verify Payment
          </button>
        </form>
      ) : null}

      {role === 'TPO_ADMIN' ? (
        <div className="mt-4">
          <label className="text-xs font-medium text-slate-700">
            Default Refund Reason
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="mt-1 block w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
        </div>
      ) : null}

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
          <p className="text-sm text-slate-500">Loading payments...</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500">No payments recorded yet.</p>
        ) : (
          items.map((p) => (
            <div
              key={p.paymentId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm"
            >
              <div>
                <span className="font-medium text-slate-900">
                  Drive {p.driveId} · INR {p.amountInr}
                </span>
                <span className="ml-2 text-xs text-slate-500">
                  {p.status} · {p.razorpayOrderId}
                </span>
              </div>
              {role === 'TPO_ADMIN' && p.status === 'SUCCESSFUL' ? (
                <button
                  type="button"
                  onClick={() => void handleRefund(p.paymentId)}
                  className="rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
                >
                  Refund
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
