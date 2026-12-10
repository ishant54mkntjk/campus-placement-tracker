import { z } from 'zod';
import { DRIVE_STATUSES } from '../domain/statuses.js';

const SAFE_TEXT_PATTERN = /^[^<>#]+$/;
const SAFE_KEY_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

const safeText = (label: string, min = 2, max = 120) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(
      SAFE_TEXT_PATTERN,
      `${label} contains unsupported characters (<, >, or #)`,
    );

const isoDatetimeString = (label: string) =>
  z
    .string()
    .trim()
    .datetime({
      offset: true,
      message: `${label} must be a valid UTC ISO datetime`,
    });

export const safeKeyIdSchema = (label: string) =>
  z
    .string()
    .trim()
    .regex(
      SAFE_KEY_ID_PATTERN,
      `${label} must match 3-80 characters of [A-Za-z0-9_-]`,
    );

export const createDriveSchema = z
  .object({
    title: safeText('Drive title', 3, 120),
    companyName: safeText('Company name', 2, 120),
    description: safeText('Description', 10, 2000),
    jobRole: safeText('Job role', 2, 100),
    location: safeText('Location', 2, 100),
    packageLpa: z.number().positive('Package LPA must be positive').max(500),
    minCgpa: z.number().min(0).max(10).default(0),
    allowedBranches: z
      .array(safeText('Branch', 2, 40))
      .max(20)
      .default([]),
    graduationYears: z
      .array(z.number().int().min(2000).max(2100))
      .max(10)
      .default([]),
    driveDate: isoDatetimeString('Drive date'),
    applicationDeadline: isoDatetimeString('Application deadline'),
    participationFeeInr: z
      .number()
      .min(100, 'Participation fee must be at least INR 100')
      .max(500000, 'Participation fee must be at most INR 500,000')
      .optional(),
    recruiterIds: z.array(safeKeyIdSchema('Recruiter ID')).max(20).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const deadlineMs = new Date(val.applicationDeadline).getTime();
    const driveMs = new Date(val.driveDate).getTime();
    if (deadlineMs > driveMs) {
      ctx.addIssue({
        code: 'custom',
        path: ['applicationDeadline'],
        message: 'Application deadline cannot be after the drive date',
      });
    }
  });

export const updateDriveSchema = z
  .object({
    title: safeText('Drive title', 3, 120).optional(),
    companyName: safeText('Company name', 2, 120).optional(),
    description: safeText('Description', 10, 2000).optional(),
    jobRole: safeText('Job role', 2, 100).optional(),
    location: safeText('Location', 2, 100).optional(),
    packageLpa: z.number().positive().max(500).optional(),
    minCgpa: z.number().min(0).max(10).optional(),
    allowedBranches: z
      .array(safeText('Branch', 2, 40))
      .max(20)
      .optional(),
    graduationYears: z
      .array(z.number().int().min(2000).max(2100))
      .max(10)
      .optional(),
    driveDate: isoDatetimeString('Drive date').optional(),
    applicationDeadline: isoDatetimeString('Application deadline').optional(),
    participationFeeInr: z
      .number()
      .min(100, 'Participation fee must be at least INR 100')
      .max(500000, 'Participation fee must be at most INR 500,000')
      .optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Provide at least one drive field to update',
  });

export const updateDriveStatusSchema = z
  .object({
    status: z.enum(DRIVE_STATUSES),
    reason: safeText('Reason', 3, 250).optional(),
  })
  .strict();

export const assignRecruitersSchema = z
  .object({
    recruiterIds: z.array(safeKeyIdSchema('Recruiter ID')).min(1).max(20),
  })
  .strict();

export const listDrivesQuerySchema = z
  .object({
    status: z.enum(DRIVE_STATUSES).optional(),
    company: safeText('Company prefix', 1, 80).optional(),
    dateFrom: isoDatetimeString('dateFrom').optional(),
    dateTo: isoDatetimeString('dateTo').optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.company && (val.status || val.dateFrom || val.dateTo)) {
      ctx.addIssue({
        code: 'custom',
        path: ['company'],
        message:
          'Company prefix search cannot be combined with status or date filters',
      });
    }
    if ((val.dateFrom || val.dateTo) && !val.status) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateFrom'],
        message: 'Date range filtering requires specifying status',
      });
    }
    if (
      val.dateFrom &&
      val.dateTo &&
      new Date(val.dateFrom).getTime() > new Date(val.dateTo).getTime()
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateTo'],
        message: 'dateTo must be greater than or equal to dateFrom',
      });
    }
  });

export type CreateDriveInput = z.infer<typeof createDriveSchema>;
export type UpdateDriveInput = z.infer<typeof updateDriveSchema>;
export type UpdateDriveStatusInput = z.infer<typeof updateDriveStatusSchema>;
export type AssignRecruitersInput = z.infer<typeof assignRecruitersSchema>;
export type ListDrivesQuery = z.infer<typeof listDrivesQuerySchema>;
