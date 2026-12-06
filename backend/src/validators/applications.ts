import { z } from 'zod';
import { APPLICATION_STATUSES } from '../domain/statuses.js';

const SAFE_TEXT_PATTERN = /^[^<>#]+$/;
const SAFE_RESUME_KEY_PATTERN =
  /^institutions\/[A-Za-z0-9_-]+\/users\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.(pdf|jpg|jpeg|png)$/i;

const safeText = (label: string, min = 2, max = 500) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(
      SAFE_TEXT_PATTERN,
      `${label} contains unsupported characters (<, >, or #)`,
    );

export const applyToDriveSchema = z
  .object({
    resumeKey: z
      .string()
      .trim()
      .max(250)
      .regex(
        SAFE_RESUME_KEY_PATTERN,
        'resumeKey must be a valid sanitized institution S3 object key',
      )
      .optional(),
    coverNote: safeText('Cover note', 2, 500).optional(),
  })
  .strict();

export const listApplicationsQuerySchema = z
  .object({
    status: z.enum(APPLICATION_STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();

export const withdrawApplicationSchema = z
  .object({
    reason: safeText('Withdrawal reason', 3, 250).optional(),
  })
  .strict();

export const updateApplicationStatusSchema = z
  .object({
    status: z.enum([
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'SELECTED',
      'REJECTED',
    ]),
    notes: safeText('Notes', 2, 500).optional(),
  })
  .strict();

export const scheduleInterviewSchema = z
  .object({
    roundNumber: z.number().int().min(1).max(20),
    roundName: safeText('Round name', 2, 80),
    scheduledAt: z.string().trim().datetime({
      offset: true,
      message: 'scheduledAt must be a UTC ISO datetime',
    }),
    mode: z.enum(['ONLINE', 'IN_PERSON']),
    locationOrLink: safeText('Location or meeting link', 3, 300),
  })
  .strict();

export const evaluateInterviewSchema = z
  .object({
    outcome: z.enum(['PASSED', 'FAILED', 'CANCELLED', 'NO_SHOW']),
    feedback: safeText('Feedback', 2, 500).optional(),
  })
  .strict();

export const issueOfferSchema = z
  .object({
    roleTitle: safeText('Role title', 2, 100),
    ctcLpa: z.number().positive('CTC LPA must be positive').max(500),
    joiningDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'joiningDate must match YYYY-MM-DD'),
    note: safeText('Offer note', 2, 500).optional(),
  })
  .strict();

export const respondOfferSchema = z
  .object({
    status: z.enum(['ACCEPTED', 'DECLINED', 'REVOKED']),
    responseNote: safeText('Response note', 2, 500).optional(),
  })
  .strict();

export type ApplyToDriveInput = z.infer<typeof applyToDriveSchema>;
export type ListApplicationsQuery = z.infer<typeof listApplicationsQuerySchema>;
export type WithdrawApplicationInput = z.infer<
  typeof withdrawApplicationSchema
>;
export type UpdateApplicationStatusInput = z.infer<
  typeof updateApplicationStatusSchema
>;
export type ScheduleInterviewInput = z.infer<typeof scheduleInterviewSchema>;
export type EvaluateInterviewInput = z.infer<typeof evaluateInterviewSchema>;
export type IssueOfferInput = z.infer<typeof issueOfferSchema>;
export type RespondOfferInput = z.infer<typeof respondOfferSchema>;
