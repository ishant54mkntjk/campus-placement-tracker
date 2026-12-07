import { z } from 'zod';
import {
  ALLOWED_UPLOAD_CONTENT_TYPES,
  MAX_UPLOAD_SIZE_BYTES,
  type AllowedUploadContentType,
} from '../integrations/s3/client.js';

const SAFE_FILENAME_PATTERN = /^[A-Za-z0-9._ -]{3,120}$/;
const SAFE_KEY_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

const CONTENT_TYPE_ALLOWED_EXTENSIONS: Readonly<
  Record<AllowedUploadContentType, readonly string[]>
> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

export const uploadIntentSchema = z
  .object({
    category: z.enum(['resumes', 'offers', 'documents']),
    fileName: z
      .string()
      .trim()
      .regex(
        SAFE_FILENAME_PATTERN,
        'fileName contains invalid characters or length',
      ),
    contentType: z.enum(ALLOWED_UPLOAD_CONTENT_TYPES),
    sizeBytes: z
      .number()
      .int()
      .min(1, 'File size must be at least 1 byte')
      .max(MAX_UPLOAD_SIZE_BYTES, 'File size must not exceed 5 MB'),
    driveId: z.string().trim().regex(SAFE_KEY_ID_PATTERN).optional(),
    applicationId: z.string().trim().regex(SAFE_KEY_ID_PATTERN).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const lower = val.fileName.toLowerCase();
    const allowedExts = CONTENT_TYPE_ALLOWED_EXTENSIONS[val.contentType];
    const matchesExt = allowedExts.some((ext) => lower.endsWith(ext));
    if (!matchesExt) {
      ctx.addIssue({
        code: 'custom',
        path: ['fileName'],
        message: `File extension must match ${val.contentType} (${allowedExts.join(', ')})`,
      });
    }
  });

export const listUploadsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().min(1).max(2048).optional(),
  })
  .strict();

export type UploadIntentInput = z.infer<typeof uploadIntentSchema>;
export type ListUploadsQuery = z.infer<typeof listUploadsQuerySchema>;
