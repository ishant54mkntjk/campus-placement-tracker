import { z } from 'zod';
import { PAYMENT_STATUSES } from '../domain/statuses.js';

const SAFE_KEY_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;
const SAFE_TEXT_PATTERN = /^[^<>#]+$/;

export const createPaymentOrderSchema = z
  .object({
    driveId: z
      .string()
      .trim()
      .regex(SAFE_KEY_ID_PATTERN, 'Invalid driveId format'),
    amountInr: z
      .number()
      .min(100, 'Minimum drive fee is INR 100')
      .max(500000, 'Maximum drive fee is INR 500,000')
      .optional(),
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    paymentId: z
      .string()
      .trim()
      .regex(SAFE_KEY_ID_PATTERN, 'Invalid paymentId'),
    razorpayOrderId: z.string().trim().min(5).max(100),
    razorpayPaymentId: z.string().trim().min(5).max(100),
    razorpaySignature: z.string().trim().min(16).max(256),
  })
  .strict();

export const failPaymentSchema = z
  .object({
    paymentId: z
      .string()
      .trim()
      .regex(SAFE_KEY_ID_PATTERN, 'Invalid paymentId'),
    razorpayOrderId: z.string().trim().min(5).max(100),
    razorpayPaymentId: z.string().trim().min(5).max(100).optional(),
    reason: z
      .string()
      .trim()
      .min(2)
      .max(250)
      .regex(SAFE_TEXT_PATTERN, 'Reason contains unsupported characters')
      .default('Payment failed or cancelled by recruiter'),
  })
  .strict();

export const refundPaymentSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3)
      .max(250)
      .regex(SAFE_TEXT_PATTERN, 'Reason contains unsupported characters'),
  })
  .strict();

export const listPaymentsQuerySchema = z
  .object({
    status: z.enum(PAYMENT_STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();

export type CreatePaymentOrderInput = z.infer<typeof createPaymentOrderSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
