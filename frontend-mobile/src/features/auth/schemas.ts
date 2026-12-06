import { z } from 'zod';

const SAFE_TEXT_PATTERN = /^[^<>#]+$/;
const OTP_CODE_PATTERN = /^[0-9A-Za-z]{4,10}$/;

export const mobileRegisterSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100)
    .regex(SAFE_TEXT_PATTERN, 'Remove unsupported characters (<, >, #)'),
  role: z.enum(['STUDENT', 'RECRUITER']),
});

export const mobileOtpSchema = z.object({
  otpCode: z
    .string()
    .trim()
    .regex(OTP_CODE_PATTERN, 'Enter the 4-10 character OTP code'),
});

export const mobileEmailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});
