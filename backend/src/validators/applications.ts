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

const INTERVIEW_ROUND_TYPES = [
  'Aptitude',
  'Technical',
  'HR',
  'Managerial',
  'Other',
] as const;

const meetingUrlSchema = z
  .string()
  .trim()
  .url('Meeting URL must be a valid http or https URL')
  .refine(
    (val) => /^https?:\/\//i.test(val),
    'Meeting URL must start with http:// or https://',
  );

export const scheduleInterviewSchema = z
  .object({
    roundNumber: z.number().int().min(1).max(20),
    roundName: safeText('Round name', 2, 80),
    roundType: z.enum(INTERVIEW_ROUND_TYPES).optional(),
    scheduledAt: z.string().trim().datetime({
      offset: true,
      message: 'scheduledAt must be a UTC ISO datetime',
    }),
    endAt: z
      .string()
      .trim()
      .datetime({
        offset: true,
        message: 'endAt must be a UTC ISO datetime',
      })
      .optional(),
    timezone: safeText('Timezone', 2, 60).default('Asia/Kolkata'),
    mode: z.enum(['ONLINE', 'IN_PERSON']),
    locationOrLink: safeText('Location or meeting link', 3, 300).optional(),
    meetingUrl: meetingUrlSchema.optional(),
    venue: safeText('Venue', 2, 160).optional(),
    address: safeText('Address', 2, 300).optional(),
    instructions: safeText('Interview instructions', 2, 1000).optional(),
    contactPerson: safeText('Contact person', 2, 100).optional(),
    contactEmail: z
      .string()
      .trim()
      .email('Contact email must be valid')
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.endAt) {
      const startMs = new Date(val.scheduledAt).getTime();
      const endMs = new Date(val.endAt).getTime();
      if (endMs <= startMs) {
        ctx.addIssue({
          code: 'custom',
          path: ['endAt'],
          message: 'End time must be after start time',
        });
      }
    }
    if (val.mode === 'ONLINE') {
      const link = val.meetingUrl ?? val.locationOrLink;
      if (!link) {
        ctx.addIssue({
          code: 'custom',
          path: ['meetingUrl'],
          message: 'Meeting URL is required for online interviews',
        });
      }
    } else {
      const loc = val.venue ?? val.locationOrLink;
      if (!loc) {
        ctx.addIssue({
          code: 'custom',
          path: ['venue'],
          message: 'Venue is required for offline interviews',
        });
      }
    }
  });

export const rescheduleInterviewSchema = z
  .object({
    roundName: safeText('Round name', 2, 80).optional(),
    roundType: z.enum(INTERVIEW_ROUND_TYPES).optional(),
    scheduledAt: z
      .string()
      .trim()
      .datetime({
        offset: true,
        message: 'scheduledAt must be a UTC ISO datetime',
      })
      .optional(),
    endAt: z
      .string()
      .trim()
      .datetime({
        offset: true,
        message: 'endAt must be a UTC ISO datetime',
      })
      .optional(),
    timezone: safeText('Timezone', 2, 60).optional(),
    mode: z.enum(['ONLINE', 'IN_PERSON']).optional(),
    locationOrLink: safeText('Location or meeting link', 3, 300).optional(),
    meetingUrl: meetingUrlSchema.optional(),
    venue: safeText('Venue', 2, 160).optional(),
    address: safeText('Address', 2, 300).optional(),
    instructions: safeText('Interview instructions', 2, 1000).optional(),
    contactPerson: safeText('Contact person', 2, 100).optional(),
    contactEmail: z
      .string()
      .trim()
      .email('Contact email must be valid')
      .optional(),
    outcome: z
      .enum(['SCHEDULED', 'PASSED', 'FAILED', 'CANCELLED', 'NO_SHOW'])
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Object.keys(val).length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['_root'],
        message: 'Provide at least one interview field to update',
      });
    }
    if (val.scheduledAt && val.endAt) {
      const startMs = new Date(val.scheduledAt).getTime();
      const endMs = new Date(val.endAt).getTime();
      if (endMs <= startMs) {
        ctx.addIssue({
          code: 'custom',
          path: ['endAt'],
          message: 'End time must be after start time',
        });
      }
    }
  });

export const listInterviewsQuerySchema = z
  .object({
    driveId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,80}$/, 'Invalid driveId')
      .optional(),
    outcome: z
      .enum(['SCHEDULED', 'PASSED', 'FAILED', 'CANCELLED', 'NO_SHOW'])
      .optional(),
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
