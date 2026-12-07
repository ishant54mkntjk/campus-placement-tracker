import { z } from 'zod';

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{2,80}$/;

const booleanQueryParam = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return undefined;
}, z.boolean().optional());

export const listNotificationsQuerySchema = z
  .object({
    unreadOnly: booleanQueryParam.default(false),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();

export const markNotificationReadBodySchema = z
  .object({
    createdAt: z
      .string()
      .trim()
      .datetime({
        offset: true,
        message: 'createdAt must be a UTC ISO timestamp',
      }),
  })
  .strict();

export const listAuditQuerySchema = z
  .object({
    entityType: z
      .string()
      .trim()
      .regex(SAFE_ID_PATTERN, 'Invalid entityType')
      .optional(),
    entityId: z
      .string()
      .trim()
      .regex(SAFE_ID_PATTERN, 'Invalid entityId')
      .optional(),
    actorId: z
      .string()
      .trim()
      .regex(SAFE_ID_PATTERN, 'Invalid actorId')
      .optional(),
    dateFrom: z
      .string()
      .trim()
      .datetime({
        offset: true,
        message: 'dateFrom must be a UTC ISO datetime',
      })
      .optional(),
    dateTo: z
      .string()
      .trim()
      .datetime({ offset: true, message: 'dateTo must be a UTC ISO datetime' })
      .optional(),
    limit: z.coerce.number().int().min(1).max(50).default(25),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      (val.entityType && !val.entityId) ||
      (!val.entityType && val.entityId)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['entityId'],
        message: 'entityType and entityId must be provided together',
      });
    }
    if (val.actorId && (val.entityType || val.entityId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['actorId'],
        message:
          'Cannot combine actorId filter with entityType/entityId filter',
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

export type ListNotificationsQuery = z.infer<
  typeof listNotificationsQuerySchema
>;
export type MarkNotificationReadBody = z.infer<
  typeof markNotificationReadBodySchema
>;
export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;
