import { z } from 'zod';
import { ACCOUNT_STATUSES } from '../domain/statuses.js';
import { USER_ROLES } from '../types/roles.js';

const SAFE_TEXT_PATTERN = /^[^<>#]+$/;

const safeText = (label: string, min = 2, max = 100) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(
      SAFE_TEXT_PATTERN,
      `${label} contains unsupported characters (<, >, or #)`,
    );

export const listUsersQuerySchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(ACCOUNT_STATUSES).optional(),
    search: safeText('Search query', 1, 80).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.status && !val.role) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'Filtering by status requires specifying a role',
      });
    }
    if (val.search && (val.role || val.status)) {
      ctx.addIssue({
        code: 'custom',
        path: ['search'],
        message: 'Prefix search cannot be combined with role or status filters',
      });
    }
  });

export const updateMyProfileSchema = z
  .object({
    fullName: safeText('Full name', 2, 100).optional(),
    branch: safeText('Branch', 2, 60).optional(),
    cgpa: z.number().min(0).max(10).optional(),
    graduationYear: z.number().int().min(2000).max(2100).optional(),
    enrollmentNumber: safeText('Enrollment number', 2, 40).optional(),
    companyName: safeText('Company name', 2, 120).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Provide at least one profile field to update',
  });

export const updateUserStatusSchema = z
  .object({
    accountStatus: z.enum(['ACTIVE', 'DISABLED']),
    reason: safeText('Reason', 3, 250).optional(),
  })
  .strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type UpdateMyProfileInput = z.infer<typeof updateMyProfileSchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
