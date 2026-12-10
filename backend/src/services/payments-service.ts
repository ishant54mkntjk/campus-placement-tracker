import crypto from 'node:crypto';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ZodType } from 'zod';
import { DEFAULT_DRIVE_PARTICIPATION_FEE_INR } from '../domain/placement.js';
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
import { writeAuditLog } from '../repositories/audit-repository.js';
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
  failPaymentSchema,
  listPaymentsQuerySchema,
  refundPaymentSchema,
  verifyPaymentSchema,
} from '../validators/payments.js';

export interface PublicPaymentSummary extends PaymentRecord {
  amountInr: number;
  recruiterUserId: string;
}

function toPublicPayment(record: PaymentRecord): PublicPaymentSummary {
  return {
    ...record,
    amountInr: Math.round(record.amountPaise / 100),
    recruiterUserId: record.recruiterId,
  };
}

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

    const authoritativeFeeInr =
      drive.participationFeeInr ?? DEFAULT_DRIVE_PARTICIPATION_FEE_INR;
    if (
      input.amountInr !== undefined &&
      input.amountInr !== authoritativeFeeInr
    ) {
      throw new ValidationError(
        `Participation fee for this drive is INR ${authoritativeFeeInr}`,
      );
    }

    const amountPaise = Math.round(authoritativeFeeInr * 100);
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
      payment: toPublicPayment(payment),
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
      return { payment: toPublicPayment(existing) };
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

    return { payment: toPublicPayment(updated) };
  }

  public async failClientPayment(
    actor: AuthActor,
    rawBody: unknown,
    requestId: string,
  ) {
    requireRole(actor, ['RECRUITER']);
    const input = parseInput(failPaymentSchema, rawBody);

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
      throw new ForbiddenError('Cannot update another recruiter payment');
    }
    if (existing.razorpayOrderId !== input.razorpayOrderId) {
      throw new ForbiddenError('Order ID mismatch');
    }

    if (existing.status === 'SUCCEEDED' || existing.status === 'REFUNDED') {
      throw new ConflictError(
        `Cannot mark a ${existing.status} payment as failed`,
      );
    }
    if (existing.status === 'FAILED') {
      return { payment: toPublicPayment(existing) };
    }

    const updated = await transitionPaymentStatusWithAudit(
      this.deps.docClient,
      this.deps.tableName,
      {
        existing,
        toStatus: 'FAILED',
        actorId: actor.userId,
        razorpayPaymentId: input.razorpayPaymentId,
        failureReason: input.reason,
        requestId,
        nowIso: new Date().toISOString(),
      },
    );

    return { payment: toPublicPayment(updated) };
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
        refund?: {
          entity?: {
            id?: string;
            payment_id?: string;
            notes?: { reason?: string; order_id?: string };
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
    const refundEntity = parsed.payload?.refund?.entity;
    const orderId = entity?.order_id ?? refundEntity?.notes?.order_id;
    const rpPaymentId = entity?.id ?? refundEntity?.payment_id;

    if (!orderId) {
      return { processed: false, ignored: true };
    }

    const idemKey = `${eventName}_${refundEntity?.id ?? rpPaymentId ?? orderId}`;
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
    } else if (
      (eventName === 'refund.processed' || eventName === 'refund.created') &&
      payment.status === 'SUCCEEDED'
    ) {
      await transitionPaymentStatusWithAudit(
        this.deps.docClient,
        this.deps.tableName,
        {
          existing: payment,
          toStatus: 'REFUNDED',
          actorId: 'RAZORPAY_WEBHOOK',
          refundId: refundEntity?.id,
          refundReason:
            refundEntity?.notes?.reason ?? 'Refunded via Razorpay webhook',
          requestId,
          nowIso,
        },
      );
    } else if (eventName === 'refund.failed') {
      await writeAuditLog(this.deps.docClient, this.deps.tableName, {
        institutionId: payment.institutionId,
        entityType: 'PAYMENT',
        entityId: payment.paymentId,
        actorId: 'RAZORPAY_WEBHOOK',
        action: 'PAYMENT_REFUND_FAILED',
        requestId,
        summary: `Webhook refund.failed for payment ${payment.paymentId}`,
        createdAtIso: nowIso,
      });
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

    let refundRes;
    try {
      refundRes = await rp.client.refundPayment({
        razorpayPaymentId: existing.razorpayPaymentId,
        amountPaise: existing.amountPaise,
        notes: {
          reason: input.reason,
          refundedBy: actor.userId,
          order_id: existing.razorpayOrderId,
        },
      });
    } catch (error) {
      await writeAuditLog(this.deps.docClient, this.deps.tableName, {
        institutionId: existing.institutionId,
        entityType: 'PAYMENT',
        entityId: existing.paymentId,
        actorId: actor.userId,
        action: 'PAYMENT_REFUND_FAILED',
        requestId,
        summary: `Razorpay refund failed for payment ${existing.paymentId}`,
      });
      throw error;
    }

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

    return { payment: toPublicPayment(updated) };
  }

  public async listPayments(actor: AuthActor, rawQuery: unknown) {
    requireRole(actor, ['TPO_ADMIN', 'RECRUITER']);
    const query = parseInput(listPaymentsQuerySchema, rawQuery ?? {});

    if (actor.role === 'TPO_ADMIN') {
      const res = await listPaymentsByInstitution(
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
      return {
        items: res.items.map(toPublicPayment),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    }

    const res = await listPaymentsByRecruiter(
      this.deps.docClient,
      this.deps.tableName,
      {
        institutionId: actor.institutionId,
        recruiterId: actor.userId,
        limit: query.limit,
        cursor: query.cursor,
        cursorSecret: this.deps.cursorSecret,
      },
    );
    return {
      items: res.items.map(toPublicPayment),
      ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
    };
  }
}
