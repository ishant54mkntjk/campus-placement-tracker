import crypto from 'node:crypto';
import { AppError, ValidationError } from '../../shared/errors/app-error.js';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

export function assertRazorpayTestModeKey(keyId: string): void {
  const trimmed = keyId.trim();
  if (!trimmed.startsWith('rzp_test_')) {
    throw new ValidationError(
      'Only Razorpay TEST MODE keys (rzp_test_*) are permitted',
    );
  }
}

export function verifyRazorpayPaymentSignature(input: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (
    !input.orderId ||
    !input.paymentId ||
    !input.signature ||
    !input.keySecret
  ) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', input.keySecret)
    .update(`${input.orderId}|${input.paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(input.signature.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyRazorpayWebhookSignature(input: {
  rawBody: string;
  signature: string | undefined;
  webhookSecret: string;
}): boolean {
  if (!input.signature || !input.webhookSecret) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', input.webhookSecret)
    .update(input.rawBody)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(input.signature.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export interface RazorpayRefundResponse {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
}

export interface RazorpayClient {
  createOrder(input: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }): Promise<RazorpayOrderResponse>;
  refundPayment(input: {
    razorpayPaymentId: string;
    amountPaise: number;
    notes: Record<string, string>;
  }): Promise<RazorpayRefundResponse>;
}

export function createRazorpayClient(input: {
  keyId: string;
  keySecret: string;
}): RazorpayClient {
  assertRazorpayTestModeKey(input.keyId);
  const authHeader = `Basic ${Buffer.from(`${input.keyId}:${input.keySecret}`).toString('base64')}`;

  return {
    async createOrder(params): Promise<RazorpayOrderResponse> {
      const res = await fetch(`${RAZORPAY_API_BASE}/orders`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          currency: params.currency,
          receipt: params.receipt,
          notes: params.notes,
        }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok || typeof json.id !== 'string') {
        throw new AppError(
          502,
          'RAZORPAY_ORDER_FAILED',
          'Failed to create Razorpay test-mode order',
        );
      }
      return json as unknown as RazorpayOrderResponse;
    },

    async refundPayment(params): Promise<RazorpayRefundResponse> {
      const res = await fetch(
        `${RAZORPAY_API_BASE}/payments/${encodeURIComponent(params.razorpayPaymentId)}/refund`,
        {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: params.amountPaise,
            notes: params.notes,
          }),
        },
      );
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok || typeof json.id !== 'string') {
        throw new AppError(
          502,
          'RAZORPAY_REFUND_FAILED',
          'Failed to refund Razorpay test-mode payment',
        );
      }
      return json as unknown as RazorpayRefundResponse;
    },
  };
}
