import crypto from 'node:crypto';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handler } from '../../../backend/src/functions/payments/handler.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

function makeEvent(
  method: string,
  rawPath: string,
  body?: unknown,
  headers?: Record<string, string>,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString: '',
    headers: { authorization: 'Bearer test-jwt', ...headers },
    body:
      typeof body === 'string'
        ? body
        : body === undefined
          ? undefined
          : JSON.stringify(body),
    isBase64Encoded: false,
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-id',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method,
        path: rawPath,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest',
      },
      requestId: 'req-pay-1',
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '01/Jan/2027:00:00:00 +0000',
      timeEpoch: 1798761600000,
    },
  };
}

describe('Razorpay Test-Mode Payments API & Security', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    ddbMock.reset();
    vi.restoreAllMocks();
    process.env.DYNAMODB_TABLE_NAME = 'CampusPlacementTable-test';
    process.env.COGNITO_USER_POOL_ID = 'ap-south-1_TestPool';
    process.env.COGNITO_CLIENT_ID = 'client-test';
    process.env.CURSOR_HMAC_SECRET = 'phase7-pay-cursor-secret-012345';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_campus123';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_campus_xyz';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_campus_xyz';
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('blocks STUDENT from payment orders (403, student applications remain free) and allows assigned RECRUITER order creation', async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'stu_1',
        institutionId: 'inst_mit',
        email: 'stu1@mit.edu',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const studentRes = await handler(
      makeEvent('POST', '/v1/payments/orders', {
        driveId: 'drv_1',
        amountInr: 2500,
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'stu_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(studentRes.statusCode).toBe(403);

    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          driveId: 'drv_1',
          institutionId: 'inst_mit',
          title: 'Acme SDE',
          participationFeeInr: 2500,
        },
      })
      .resolvesOnce({
        Item: { driveId: 'drv_1', recruiterId: 'rec_1' },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'order_rp_test1',
            amount: 250000,
            currency: 'INR',
            receipt: 'pay_1',
            status: 'created',
          }),
          { status: 200 },
        ),
      ),
    );

    const recRes = await handler(
      makeEvent('POST', '/v1/payments/orders', {
        driveId: 'drv_1',
        amountInr: 2500,
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(recRes.statusCode).toBe(201);
    const body = JSON.parse(recRes.body ?? '{}') as {
      payment: { status: string; mode: string };
      razorpayOrder: { id: string };
      keyId: string;
    };
    expect(body.payment.status).toBe('PENDING');
    expect(body.payment.mode).toBe('TEST');
    expect(body.razorpayOrder.id).toBe('order_rp_test1');
    expect(body.keyId).toBe('rzp_test_campus123');
  });

  it('verifies client payment signature, rejects tampered signature (403), and handles idempotent webhook', async () => {
    const validSig = crypto
      .createHmac('sha256', 'rzp_secret_campus_xyz')
      .update('order_rp_1|pay_rp_1')
      .digest('hex');

    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          paymentId: 'pay_1',
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          driveTitle: 'Acme SDE',
          recruiterId: 'rec_1',
          status: 'PENDING',
          razorpayOrderId: 'order_rp_1',
          version: 1,
          createdAt: '2027-01-10T10:00:00Z',
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const badSigRes = await handler(
      makeEvent('POST', '/v1/payments/verify', {
        paymentId: 'pay_1',
        razorpayOrderId: 'order_rp_1',
        razorpayPaymentId: 'pay_rp_1',
        razorpaySignature: 'tampered_signature_0123456789',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(badSigRes.statusCode).toBe(403);

    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          paymentId: 'pay_1',
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          driveTitle: 'Acme SDE',
          recruiterId: 'rec_1',
          status: 'PENDING',
          razorpayOrderId: 'order_rp_1',
          version: 1,
          createdAt: '2027-01-10T10:00:00Z',
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const goodSigRes = await handler(
      makeEvent('POST', '/v1/payments/verify', {
        paymentId: 'pay_1',
        razorpayOrderId: 'order_rp_1',
        razorpayPaymentId: 'pay_rp_1',
        razorpaySignature: validSig,
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(goodSigRes.statusCode).toBe(200);

    // Webhook invalid signature -> 401
    const badWh = await handler(
      makeEvent(
        'POST',
        '/v1/payments/webhook',
        '{"event":"payment.captured"}',
        {
          'x-razorpay-signature': 'wrong',
        },
      ),
    );
    expect(badWh.statusCode).toBe(401);

    // Valid webhook
    const whPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: { entity: { id: 'pay_rp_1', order_id: 'order_rp_1' } },
      },
    });
    const whSig = crypto
      .createHmac('sha256', 'whsec_campus_xyz')
      .update(whPayload)
      .digest('hex');

    ddbMock.reset();
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(UpdateCommand).resolves({});
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: { institutionId: 'inst_mit', paymentId: 'pay_1' },
      })
      .resolvesOnce({
        Item: {
          paymentId: 'pay_1',
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          driveTitle: 'Acme SDE',
          recruiterId: 'rec_1',
          status: 'PENDING',
          version: 1,
          createdAt: '2027-01-10T10:00:00Z',
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const goodWh = await handler(
      makeEvent('POST', '/v1/payments/webhook', whPayload, {
        'x-razorpay-signature': whSig,
      }),
    );
    expect(goodWh.statusCode).toBe(200);
  });

  it('requires TPO_ADMIN for refunds (403 for recruiter, 200 for TPO_ADMIN)', async () => {
    ddbMock.on(GetCommand).resolvesOnce({
      Item: {
        userId: 'rec_1',
        institutionId: 'inst_mit',
        email: 'rec@acme.com',
        role: 'RECRUITER',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const recRefund = await handler(
      makeEvent('POST', '/v1/payments/pay_1/refund', {
        reason: 'Drive cancelled',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(recRefund.statusCode).toBe(403);

    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          paymentId: 'pay_1',
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          driveTitle: 'Acme SDE',
          recruiterId: 'rec_1',
          amountPaise: 250000,
          status: 'SUCCEEDED',
          razorpayPaymentId: 'pay_rp_1',
          version: 2,
          createdAt: '2027-01-10T10:00:00Z',
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'rfnd_test1',
            payment_id: 'pay_rp_1',
            amount: 250000,
            status: 'processed',
          }),
          { status: 200 },
        ),
      ),
    );

    const tpoRefund = await handler(
      makeEvent('POST', '/v1/payments/pay_1/refund', {
        reason: 'Drive cancelled by campus cell',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(tpoRefund.statusCode).toBe(200);
    const body = JSON.parse(tpoRefund.body ?? '{}') as {
      payment: { status: string; refundId: string };
    };
    expect(body.payment.status).toBe('REFUNDED');
    expect(body.payment.refundId).toBe('rfnd_test1');
  });

  it('handles failClientPayment, prevents overwriting SUCCEEDED, processes refund webhooks, and rejects duplicate refunds', async () => {
    // 1. Recruiter marks PENDING payment as FAILED
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          paymentId: 'pay_1',
          driveId: 'drv_1',
          driveTitle: 'Acme Drive',
          recruiterId: 'rec_1',
          recruiterEmail: 'rec@acme.com',
          amountPaise: 500000,
          currency: 'INR',
          razorpayOrderId: 'order_test_1',
          status: 'PENDING',
          version: 1,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});

    const failRes = await handler(
      makeEvent('POST', '/v1/payments/fail', {
        paymentId: 'pay_1',
        razorpayOrderId: 'order_test_1',
        reason: 'Card declined in test mode',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(failRes.statusCode).toBe(200);
    expect(
      (
        JSON.parse(failRes.body ?? '{}') as {
          payment: { status: string; amountInr: number };
        }
      ).payment,
    ).toMatchObject({ status: 'FAILED', amountInr: 5000 });

    // 2. Cannot overwrite SUCCEEDED payment with FAILED (409)
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          paymentId: 'pay_1',
          driveId: 'drv_1',
          recruiterId: 'rec_1',
          razorpayOrderId: 'order_test_1',
          status: 'SUCCEEDED',
          version: 2,
        },
      });
    const overwriteRes = await handler(
      makeEvent('POST', '/v1/payments/fail', {
        paymentId: 'pay_1',
        razorpayOrderId: 'order_test_1',
        reason: 'Late failure',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(overwriteRes.statusCode).toBe(409);

    // 3. Duplicate refund on REFUNDED payment returns 409
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'tpo_1',
          institutionId: 'inst_mit',
          email: 'tpo@mit.edu',
          role: 'TPO_ADMIN',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          paymentId: 'pay_1',
          driveId: 'drv_1',
          recruiterId: 'rec_1',
          razorpayOrderId: 'order_test_1',
          razorpayPaymentId: 'pay_rp_1',
          status: 'REFUNDED',
          version: 3,
        },
      });
    const dupRefund = await handler(
      makeEvent('POST', '/v1/payments/pay_1/refund', {
        reason: 'Duplicate refund attempt',
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'tpo_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(dupRefund.statusCode).toBe(409);

    // 4. Valid refund.processed webhook updates SUCCEEDED -> REFUNDED
    ddbMock.reset();
    ddbMock.on(PutCommand).resolves({});
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: { institutionId: 'inst_mit', paymentId: 'pay_1' },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          paymentId: 'pay_1',
          driveId: 'drv_1',
          driveTitle: 'Acme Drive',
          recruiterId: 'rec_1',
          amountPaise: 250000,
          razorpayOrderId: 'order_test_1',
          razorpayPaymentId: 'pay_rp_1',
          status: 'SUCCEEDED',
          version: 2,
        },
      });
    ddbMock.on(TransactWriteCommand).resolves({});
    ddbMock.on(UpdateCommand).resolves({});

    const refundPayload = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_webhook_1',
            payment_id: 'pay_rp_1',
            notes: { order_id: 'order_test_1', reason: 'Drive cancelled' },
          },
        },
      },
    });
    const refundSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(refundPayload)
      .digest('hex');

    const webhookRefundRes = await handler({
      ...makeEvent('POST', '/v1/payments/webhook'),
      body: refundPayload,
      headers: { 'x-razorpay-signature': refundSig },
    });
    expect(webhookRefundRes.statusCode).toBe(200);
    expect(
      (JSON.parse(webhookRefundRes.body ?? '{}') as { processed: boolean })
        .processed,
    ).toBe(true);

    // 5. Authoritative drive fee rejects mismatched client amountInr (400)
    ddbMock.reset();
    ddbMock
      .on(GetCommand)
      .resolvesOnce({
        Item: {
          userId: 'rec_1',
          institutionId: 'inst_mit',
          email: 'rec@acme.com',
          role: 'RECRUITER',
          accountStatus: 'ACTIVE',
          emailVerified: true,
        },
      })
      .resolvesOnce({
        Item: {
          institutionId: 'inst_mit',
          driveId: 'drv_1',
          title: 'Acme Drive',
          participationFeeInr: 5000,
          status: 'OPEN',
        },
      })
      .resolvesOnce({
        Item: {
          driveId: 'drv_1',
          recruiterId: 'rec_1',
        },
      });
    const mismatchRes = await handler(
      makeEvent('POST', '/v1/payments/orders', {
        driveId: 'drv_1',
        amountInr: 100,
      }),
      undefined,
      {
        tokenVerifier: {
          async verifyAccessToken() {
            return { sub: 'rec_1', clientId: 'client-test', exp: 9999999999 };
          },
        },
      },
    );
    expect(mismatchRes.statusCode).toBe(400);
    expect(mismatchRes.body).toContain('INR 5000');
  });
});
