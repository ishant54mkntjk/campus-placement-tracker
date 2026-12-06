import { z } from 'zod';

const SAFE_TEXT_PATTERN = /^[^<>#]+$/;
const OTP_CODE_PATTERN = /^[0-9A-Za-z]{4,10}$/;

export const registerFormSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100)
    .regex(SAFE_TEXT_PATTERN, 'Remove unsupported characters (<, >, #)'),
  role: z.enum(['STUDENT', 'RECRUITER']),
  companyName: z.string().trim().optional(),
  enrollmentNumber: z.string().trim().optional(),
});

export const confirmSignupFormSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  otpCode: z
    .string()
    .trim()
    .regex(OTP_CODE_PATTERN, 'Enter the 4-10 character OTP code from email'),
});

export const sendLoginOtpFormSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export const verifyLoginOtpFormSchema = z.object({
  otpCode: z
    .string()
    .trim()
    .regex(OTP_CODE_PATTERN, 'Enter the 4-10 character OTP code from email'),
});

export type RegisterFormValues = z.infer<typeof registerFormSchema>;
export type ConfirmSignupFormValues = z.infer<typeof confirmSignupFormSchema>;
export type SendLoginOtpFormValues = z.infer<typeof sendLoginOtpFormSchema>;
export type VerifyLoginOtpFormValues = z.infer<typeof verifyLoginOtpFormSchema>;
