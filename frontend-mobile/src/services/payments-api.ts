import { callAuthedMobileApi } from './api-client';

export type MobilePaymentStatus =
  'PENDING' | 'SUCCEEDED' | 'SUCCESSFUL' | 'FAILED' | 'REFUNDED';

export interface MobilePaymentItem {
  paymentId: string;
  institutionId: string;
  driveId: string;
  driveTitle?: string;
  recruiterId?: string;
  recruiterUserId: string;
  recruiterEmail?: string;
  amountPaise?: number;
  amountInr: number;
  currency: 'INR';
  status: MobilePaymentStatus;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  refundId?: string;
  refundReason?: string;
  refundedByUserId?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MobilePaymentSummary {
  totalPaidInr: number;
  refundedInr: number;
  succeededCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  totalCount: number;
}

export function formatMobilePaymentAmount(p: MobilePaymentItem): number {
  if (typeof p.amountInr === 'number' && !Number.isNaN(p.amountInr)) {
    return p.amountInr;
  }
  return typeof p.amountPaise === 'number'
    ? Math.round(p.amountPaise / 100)
    : 0;
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function isSucceededPaymentStatus(status: MobilePaymentStatus): boolean {
  return status === 'SUCCEEDED' || status === 'SUCCESSFUL';
}

export function computeMobilePaymentSummary(
  items: MobilePaymentItem[],
): MobilePaymentSummary {
  let totalPaidInr = 0;
  let refundedInr = 0;
  let succeededCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let refundedCount = 0;

  for (const item of items) {
    const amount = formatMobilePaymentAmount(item);
    if (isSucceededPaymentStatus(item.status)) {
      totalPaidInr += amount;
      succeededCount += 1;
    } else if (item.status === 'PENDING') {
      pendingCount += 1;
    } else if (item.status === 'FAILED') {
      failedCount += 1;
    } else if (item.status === 'REFUNDED') {
      refundedInr += amount;
      refundedCount += 1;
    }
  }

  return {
    totalPaidInr,
    refundedInr,
    succeededCount,
    pendingCount,
    failedCount,
    refundedCount,
    totalCount: items.length,
  };
}

export function shortenReference(id?: string): string {
  if (!id) return 'Not available';
  const trimmed = id.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-6)}`;
}

export function fetchMobilePayments(cursor?: string) {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return callAuthedMobileApi<{
    items: MobilePaymentItem[];
    nextCursor?: string;
  }>(`/v1/payments${qs}`, { method: 'GET' });
}

export function createMobilePaymentOrder(driveId: string, amountInr?: number) {
  return callAuthedMobileApi<{
    payment: MobilePaymentItem;
    razorpayOrder: { id: string; amount: number; currency: string };
    keyId: string;
  }>('/v1/payments/orders', {
    method: 'POST',
    body: amountInr !== undefined ? { driveId, amountInr } : { driveId },
  });
}

export function verifyMobilePayment(input: {
  paymentId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  return callAuthedMobileApi<{ payment: MobilePaymentItem }>(
    '/v1/payments/verify',
    {
      method: 'POST',
      body: input,
    },
  );
}

export function failMobilePayment(input: {
  paymentId: string;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  reason: string;
}) {
  return callAuthedMobileApi<{ payment: MobilePaymentItem }>(
    '/v1/payments/fail',
    {
      method: 'POST',
      body: input,
    },
  );
}

export function refundMobilePayment(paymentId: string, reason: string) {
  return callAuthedMobileApi<{ payment: MobilePaymentItem }>(
    `/v1/payments/${encodeURIComponent(paymentId)}/refund`,
    {
      method: 'POST',
      body: { reason },
    },
  );
}
