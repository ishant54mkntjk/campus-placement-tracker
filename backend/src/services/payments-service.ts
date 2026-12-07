import crypto from 'node:crypto';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  type RazorpayClient,
} from '../integrations/razorpay/client.js';
import {
  requireInstitutionScope,
  requireRole,
  type AuthActor,
} from '../middleware/auth-context.js';
import {
  beginIdempotentOperation,
  completeIdempotentOperation,
} from '../repositories/base-repository.js';
import {
  getDriveById,
  getRecruiterAssignment,
} from '../repositories/drive-repository.js';
import {
  createPendingPaymentWithOrderLock,
  getPaymentById,
  getPaymentByRazorpayOrderId,
  listPaymentsByInstitution,
  listPaymentsByRecruiter,
  transitionPaymentStatusWithAudit,
  type PaymentRecord,
} from '../repositories/payment-repository.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../shared/errors/app-error.js';
import {
  createPaymentOrderSchema,
  listPaymentsQuerySchema,
  refundPaymentSchema,
  verifyPaymentSchema,
} from '../validators/payments.js';

export interface PaymentsServiceDeps {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  cursorSecret: string;
  razorpayClient?: RazorpayClient;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
}

function parseInput<T>(schema: ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || '_root';
      const list = fieldErrors[key] ?? [];
      list.push(issue.message);
      fieldErrors[key] = list;
    }
    throw new ValidationError('Request validation failed', fieldErrors);
  }
  return parsed.data;
}

function assertRazorpayConfigured(deps: PaymentsServiceDeps): {
  client: RazorpayClient;
  keyId: string;
  keySecret: string;
} {
  if (!deps.razorpayClient || !deps.razorpayKeyId || !deps.razorpayKeySecret) {
    throw new ValidationError(
      'Razorpay test-mode credentials are not configured on the backend',
    );
  }
  return {
    client: deps.razorpayClient,
    keyId: deps.razorpayKeyId,
    keySecret: deps.razorpayKeySecret,
  };
}

export class PaymentsService {
  private readonly deps: PaymentsServiceDeps;

  constructor(deps: PaymentsServiceDeps) {
    this.deps = deps;
  }

  public async createDriveParticipationOrder(
    actor: AuthActor,
    rawBody: unknown,
    idempotencyKey: string | undefined,
    requestId: string,
  ) {
    requireRole(actor, ['RECRUITER']);
    const input = parseInput(createPaymentOrderSchema, rawBody);
    const rp = assertRazorpayConfigured(this.deps);

    const cleanIdem = idempotencyKey?.trim();
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');

    if (cleanIdem) {
      const idem = await beginIdempotentOperation(
        this.deps.docClient,
        this.deps.tableName,
        {
          scope: 'PAYMENT_ORDER',
          actorId: actor.userId,
          idempotencyKey: cleanIdem,
          requestHash,
        },
      );
      if (idem.status === 'REPLAY' && idem.responseBody) {
        return JSON.parse(idem.responseBody) as {
          payment: PaymentRecord;
          razorpayOrder: { id: string; amount: number; currency: string };
          keyId: string;
        };
      }
    }

    const drive = await getDriveById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      input.driveId,
    );
    if (!drive) {
      throw new NotFoundError('Placement drive not found');
    }
    requireInstitutionScope(actor, drive.institutionId);

    const assignment = await getRecruiterAssignment(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      drive.driveId,
      actor.userId,
    );
    if (!assignment) {
      throw new ForbiddenError('Recruiter is not assigned to this drive');
    }

    const amountPaise = Math.round(input.amountInr * 100);
    const paymentId = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const rpOrder = await rp.client.createOrder({
      amountPaise,
      currency: 'INR',
      receipt: paymentId,
      notes: {
        institutionId: actor.institutionId,
        driveId: drive.driveId,
        recruiterId: actor.userId,
      },
    });

    const payment = await createPendingPaymentWithOrderLock(
      this.deps.docClient,
      this.deps.tableName,
      {
        paymentId,
        institutionId: actor.institutionId,
        driveId: drive.driveId,
        driveTitle: drive.title,
        recruiterId: actor.userId,
        recruiterEmail: actor.email,
        amountPaise,
        razorpayOrderId: rpOrder.id,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    const payload = {
      payment,
      razorpayOrder: {
        id: rpOrder.id,
        amount: rpOrder.amount,
        currency: rpOrder.currency,
      },
      keyId: rp.keyId,
    };

    if (cleanIdem) {
      await completeIdempotentOperation(
        this.deps.docClient,
        this.deps.tableName,
        {
          scope: 'PAYMENT_ORDER',
          actorId: actor.userId,
          idempotencyKey: cleanIdem,
          responseStatus: 201,
          responseBody: JSON.stringify(payload),
        },
      );
    }

    return payload;
  }

  public async verifyClientPayment(
    actor: AuthActor,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['RECRUITER']);
    const input = parseInput(verifyPaymentSchema, rawBody);
    const rp = assertRazorpayConfigured(this.deps);

    const existing = await getPaymentById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      input.paymentId,
    );
    if (!existing) {
      throw new NotFoundError('Payment record not found');
    }
    requireInstitutionScope(actor, existing.institutionId);
    if (existing.recruiterId !== actor.userId) {
      throw new ForbiddenError('Cannot verify another recruiter payment');
    }
    if (existing.razorpayOrderId !== input.razorpayOrderId) {
      throw new ForbiddenError('Order ID mismatch');
    }

    const sigValid = verifyRazorpayPaymentSignature({
      orderId: input.razorpayOrderId,
      paymentId: input.razorpayPaymentId,
      signature: input.razorpaySignature,
      keySecret: rp.keySecret,
    });
    if (!sigValid) {
      throw new ForbiddenError('Invalid Razorpay payment signature');
    }

    if (existing.status === 'SUCCEEDED') {
      return { payment: existing };
    }

    const updated = await transitionPaymentStatusWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        toStatus: 'SUCCEEDED',
        actorId: actor.userId,
        razorpayPaymentId: input.razorpayPaymentId,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { payment: updated };
  }

  public async handleWebhook(
    rawBody: string,
    signatureHeader: string | undefined,
    requestId: string,
  ) {
    if (!this.deps.razorpayWebhookSecret) {
      throw new ValidationError('Razorpay webhook secret is not configured');
    }

    const valid = verifyRazorpayWebhookSignature({
      rawBody,
      signature: signatureHeader,
      webhookSecret: this.deps.razorpayWebhookSecret,
    });
    if (!valid) {
      throw new UnauthorizedError('Invalid Razorpay webhook signature');
    }

    let parsed: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            error_description?: string;
          };
        };
      };
    };
    try {
      parsed = JSON.parse(rawBody) as typeof parsed;
    } catch {
      throw new ValidationError('Invalid webhook JSON payload');
    }

    const eventName = parsed.event ?? '';
    const entity = parsed.payload?.payment?.entity;
    const orderId = entity?.order_id;
    const rpPaymentId = entity?.id;

    if (!orderId) {
      return { processed: false, ignored: true };
    }

    const idemKey = `${eventName}_${rpPaymentId ?? orderId}`;
    const requestHash = crypto
      .createHash('sha256')
      .update(rawBody)
      .digest('hex');

    const idem = await beginIdempotentOperation(
      this.deps.docClient,
      this.deps.tableName,
      {
        scope: 'RAZORPAY_WEBHOOK',
        actorId: orderId,
        idempotencyKey: idemKey,
        requestHash,
      },
    );
    if (idem.status === 'REPLAY') {
      return { processed: true, idempotentReplay: true };
    }

    const payment = await getPaymentByRazorpayOrderId(
      this.deps.docClient,
      this.deps.tableName,
      orderId,
    );
    if (!payment) {
      return { processed: false, ignored: true };
    }

    const nowIso = new Date().toISOString();
    if (eventName === 'payment.captured' && payment.status === 'PENDING') {
      await transitionPaymentStatusWithAudit(
        this.deps.docClient,
        this.deps.tableName,
        {
          existing: payment,
          toStatus: 'SUCCEEDED',
          actorId: 'RAZORPAY_WEBHOOK',
          razorpayPaymentId: rpPaymentId,
          requestId,
          nowIso,
        },
      );
    } else if (eventName === 'payment.failed' && payment.status === 'PENDING') {
      await transitionPaymentStatusWithAudit(
        this.deps.docClient,
        this.deps.tableName,
        {
          existing: payment,
          toStatus: 'FAILED',
          actorId: 'RAZORPAY_WEBHOOK',
          razorpayPaymentId: rpPaymentId,
          failureReason: entity?.error_description ?? 'Payment failed',
          requestId,
          nowIso,
        },
      );
    }

    await completeIdempotentOperation(
      this.deps.docClient,
      this.deps.tableName,
      {
        scope: 'RAZORPAY_WEBHOOK',
        actorId: orderId,
        idempotencyKey: idemKey,
        responseStatus: 200,
        responseBody: JSON.stringify({ processed: true }),
      },
    );

    return { processed: true };
  }

  public async refundPayment(
    actor: AuthActor,
    paymentId: string,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['TPO_ADMIN']);
    const input = parseInput(refundPaymentSchema, rawBody);
    const rp = assertRazorpayConfigured(this.deps);

    const existing = await getPaymentById(
      this.deps.docClient,
      this.deps.tableName,
      actor.institutionId,
      paymentId,
    );
    if (!existing) {
      throw new NotFoundError('Payment record not found');
    }
    requireInstitutionScope(actor, existing.institutionId);

    if (existing.status !== 'SUCCEEDED' || !existing.razorpayPaymentId) {
      throw new ConflictError(
        `Cannot refund payment in ${existing.status} state`,
      );
    }

    const refundRes = await rp.client.refundPayment({
      razorpayPaymentId: existing.razorpayPaymentId,
      amountPaise: existing.amountPaise,
      notes: { reason: input.reason, refundedBy: actor.userId },
    });

    const updated = await transitionPaymentStatusWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        toStatus: 'REFUNDED',
        actorId: actor.userId,
        refundId: refundRes.id,
        refundReason: input.reason,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { payment: updated };
  }

  public async listPayments(actor: AuthActor, rawQuery: unknown) {
    requireRole(actor, ['TPO_ADMIN', 'RECRUITER']);
    const query = parseInput(listPaymentsQuerySchema, rawQuery ?? {});

    if (actor.role === 'TPO_ADMIN') {
      return listPaymentsByInstitution(
        this.deps.docClient,
        this.deps.tableName,
        {
          institutionId: actor.institutionId,
          status: query.status,
          limit: query.limit,
          cursor: query.cursor,
          cursorSecret: this.deps.cursorSecret,
        },
      );
    }

    return listPaymentsByRecruiter(this.deps.docClient, this.deps.tableName, {
      institutionId: actor.institutionId,
      recruiterId: actor.userId,
      limit: query.limit,
      cursor: query.cursor,
      cursorSecret: this.deps.cursorSecret,
    });
  }
}
