import { ApiClientError } from '@/features/auth/api';

export type PaymentStatus =
  'PENDING' | 'SUCCEEDED' | 'SUCCESSFUL' | 'FAILED' | 'REFUNDED';

export interface PaymentItem {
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
  status: PaymentStatus;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  refundId?: string;
  refundReason?: string;
  refundedByUserId?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

async function parseProxyJson<T>(res: Response): Promise<T> {
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
      typeof json.message === 'string' ? json.message : 'Request failed',
    );
  }
  return json as T;
}

export async function fetchPayments(cursor?: string) {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const res = await fetch(`/api/proxy/v1/payments${qs}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  return parseProxyJson<{ items: PaymentItem[]; nextCursor?: string }>(res);
}

export async function createPaymentOrder(driveId: string, amountInr?: number) {
  const res = await fetch('/api/proxy/v1/payments/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(
      amountInr !== undefined ? { driveId, amountInr } : { driveId },
    ),
  });
  return parseProxyJson<{
    payment: PaymentItem;
    razorpayOrder: { id: string; amount: number; currency: string };
    keyId: string;
  }>(res);
}

export async function verifyPayment(input: {
  paymentId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  const res = await fetch('/api/proxy/v1/payments/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(input),
  });
  return parseProxyJson<{ payment: PaymentItem }>(res);
}

export async function failPayment(input: {
  paymentId: string;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  reason: string;
}) {
  const res = await fetch('/api/proxy/v1/payments/fail', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(input),
  });
  return parseProxyJson<{ payment: PaymentItem }>(res);
}

export async function refundPayment(paymentId: string, reason: string) {
  const res = await fetch(
    `/api/proxy/v1/payments/${encodeURIComponent(paymentId)}/refund`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ reason }),
    },
  );
  return parseProxyJson<{ payment: PaymentItem }>(res);
}
