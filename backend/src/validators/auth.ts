import { z } from 'zod';

const SAFE_TEXT_PATTERN = /^[^<>#]+$/;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const OTP_CODE_PATTERN = /^[0-9A-Za-z]{4,10}$/;

export const DEFAULT_INSTITUTION_ID = 'inst_default';

const safeNameField = (label: string, min = 2, max = 100) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`)
    .regex(
      SAFE_TEXT_PATTERN,
      `${label} contains unsupported characters (<, >, or #)`,
    );

export const emailSchema = z
  .string()
  .trim()
  .email('Valid email is required')
  .max(254);

export const registerSchema = z.object({
  email: emailSchema,
  fullName: safeNameField('Full name', 2, 100),
  role: z.enum(['STUDENT', 'RECRUITER']),
  institutionId: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(SAFE_ID_PATTERN, 'Invalid institutionId format')
    .default(DEFAULT_INSTITUTION_ID),
  companyName: safeNameField('Company name', 2, 120).optional(),
  enrollmentNumber: safeNameField('Enrollment number', 2, 40).optional(),
});

export const confirmSignupSchema = z.object({
  email: emailSchema,
  otpCode: z
    .string()
    .trim()
    .regex(OTP_CODE_PATTERN, 'OTP code must be 4-10 alphanumeric characters'),
});

export const resendConfirmationSchema = z.object({
  email: emailSchema,
});

export const sendLoginOtpSchema = z.object({
  email: emailSchema,
});

export const verifyLoginOtpSchema = z.object({
  email: emailSchema,
  session: z
    .string()
    .trim()
    .min(10, 'Auth session token is required')
    .max(4096),
  otpCode: z
    .string()
    .trim()
    .regex(OTP_CODE_PATTERN, 'OTP code must be 4-10 alphanumeric characters'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z
    .string()
    .trim()
    .min(20, 'Refresh token is required')
    .max(4096),
});

export const logoutSchema = z.object({
  refreshToken: z.string().trim().min(20).max(4096).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type ConfirmSignupInput = z.infer<typeof confirmSignupSchema>;
export type ResendConfirmationInput = z.infer<typeof resendConfirmationSchema>;
export type SendLoginOtpInput = z.infer<typeof sendLoginOtpSchema>;
export type VerifyLoginOtpInput = z.infer<typeof verifyLoginOtpSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
