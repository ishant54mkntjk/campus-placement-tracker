'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiClientError, confirmSignupOtp, resendSignupOtp } from '../api';
import {
  confirmSignupFormSchema,
  type ConfirmSignupFormValues,
} from '../schemas';

export function VerifySignupForm({
  initialEmail = '',
}: {
  initialEmail?: string;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ConfirmSignupFormValues>({
    resolver: zodResolver(confirmSignupFormSchema),
    defaultValues: {
      email: initialEmail,
      otpCode: '',
    },
  });

  const onSubmit = async (values: ConfirmSignupFormValues) => {
    setServerError(null);
    setStatusMessage(null);
    try {
      const res = await confirmSignupOtp(values);
      setStatusMessage(res.message);
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Verification failed. Check your code and try again.',
      );
    }
  };

  const handleResend = async () => {
    const email = getValues('email').trim();
    if (!email) {
      setServerError('Enter your email address before resending the code.');
      return;
    }
    setServerError(null);
    setStatusMessage(null);
    setResending(true);
    try {
      const res = await resendSignupOtp({ email });
      setStatusMessage(res.message);
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to resend verification code.',
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div>
        <label
          htmlFor="verify-email"
          className="block text-sm font-medium text-slate-700"
        >
          Email
        </label>
        <input
          id="verify-email"
          type="email"
          {...register('email')}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {errors.email && (
          <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
        )}
      </div>

      <div>
        <label
          htmlFor="verify-otp"
          className="block text-sm font-medium text-slate-700"
        >
          Email Verification OTP
        </label>
        <input
          id="verify-otp"
          type="text"
          inputMode="numeric"
          {...register('otpCode')}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {errors.otpCode && (
          <p className="mt-1 text-xs text-red-600">{errors.otpCode.message}</p>
        )}
      </div>

      {serverError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {serverError}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          {statusMessage}{' '}
          <Link
            href={
              getValues('email').trim()
                ? `/login?email=${encodeURIComponent(getValues('email').trim())}`
                : '/login'
            }
            className="font-semibold underline"
          >
            Go to Sign In
          </Link>
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {isSubmitting ? 'Verifying...' : 'Confirm Email'}
      </button>

      <button
        type="button"
        disabled={resending}
        onClick={handleResend}
        className="w-full rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        {resending ? 'Sending...' : 'Resend Verification Code'}
      </button>
    </form>
  );
}
