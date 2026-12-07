import crypto from 'node:crypto';
import {
  DynamoDBDocumentClient,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PAYMENT_TRANSITIONS,
  assertValidTransition,
} from '../../../backend/src/domain/statuses.js';
import {
  assertRazorpayTestModeKey,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../../../backend/src/integrations/razorpay/client.js';
import {
  createPendingPaymentWithOrderLock,
  transitionPaymentStatusWithAudit,
} from '../../../backend/src/repositories/payment-repository.js';
import {
  ConflictError,
  ValidationError,
} from '../../../backend/src/shared/errors/app-error.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const TABLE_NAME = 'CampusPlacementTable-test';

describe('Razorpay Test-Mode client, signatures & DynamoDB payment repository', () => {
  beforeEach(() => {
    ddbMock.reset();
  });

  it('enforces TEST MODE keys (rzp_test_*) and rejects live keys', () => {
    expect(() => assertRazorpayTestModeKey('rzp_test_123456')).not.toThrow();
    expect(() => assertRazorpayTestModeKey('rzp_live_123456')).toThrow(
      ValidationError,
    );
  });

  it('verifies Razorpay payment and webhook HMAC-SHA256 signatures accurately', () => {
    const keySecret = 'test_key_secret_abc';
    const orderId = 'order_test_1';
    const paymentId = 'pay_test_1';
    const validSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: validSig,
        keySecret,
      }),
    ).toBe(true);
    expect(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: 'deadbeef'.repeat(8),
        keySecret,
      }),
    ).toBe(false);

    const webhookSecret = 'whsec_test_123';
    const rawBody = JSON.stringify({ event: 'payment.captured' });
    const whSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    expect(
      verifyRazorpayWebhookSignature({
        rawBody,
        signature: whSig,
        webhookSecret,
      }),
    ).toBe(true);
    expect(
      verifyRazorpayWebhookSignature({
        rawBody,
        signature: 'bad_sig',
        webhookSecret,
      }),
    ).toBe(false);
  });

  it('enforces payment state transitions and creates transactional order locks', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const pending = await createPendingPaymentWithOrderLock(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        paymentId: 'pay_1',
        institutionId: 'inst_mit',
        driveId: 'drv_1',
        driveTitle: 'Acme SDE',
        recruiterId: 'rec_1',
        recruiterEmail: 'rec@acme.com',
        amountPaise: 500000,
        razorpayOrderId: 'order_rp_1',
        requestId: 'req_1',
        nowIso: '2027-01-10T10:00:00Z',
      },
    );

    expect(pending.status).toBe('PENDING');
    expect(pending.mode).toBe('TEST');

    const succeeded = await transitionPaymentStatusWithAudit(
      ddbMock as unknown as DynamoDBDocumentClient,
      TABLE_NAME,
      {
        existing: pending,
        toStatus: 'SUCCEEDED',
        actorId: 'rec_1',
        razorpayPaymentId: 'pay_rp_1',
        requestId: 'req_2',
        nowIso: '2027-01-10T10:05:00Z',
      },
    );
    expect(succeeded.status).toBe('SUCCEEDED');

    expect(() =>
      assertValidTransition(
        PAYMENT_TRANSITIONS,
        'REFUNDED',
        'SUCCEEDED',
        'Payment',
      ),
    ).toThrow(ConflictError);
    expect(() =>
      assertValidTransition(
        PAYMENT_TRANSITIONS,
        'FAILED',
        'REFUNDED',
        'Payment',
      ),
    ).toThrow(ConflictError);
  });
});
