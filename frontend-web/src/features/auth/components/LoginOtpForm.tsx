'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { getWebDashboardRoute } from '@/lib/roles';
import {
  ApiClientError,
  resendSignupOtp,
  sendLoginOtp,
  verifyLoginOtp,
} from '../api';
import {
  sendLoginOtpFormSchema,
  verifyLoginOtpFormSchema,
  type SendLoginOtpFormValues,
  type VerifyLoginOtpFormValues,
} from '../schemas';

export function LoginOtpForm({ initialEmail = '' }: { initialEmail?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [challengeSession, setChallengeSession] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [resendingLoginOtp, setResendingLoginOtp] = useState(false);

  const sendForm = useForm<SendLoginOtpFormValues>({
    resolver: zodResolver(sendLoginOtpFormSchema),
    defaultValues: { email: initialEmail },
  });

  const verifyForm = useForm<VerifyLoginOtpFormValues>({
    resolver: zodResolver(verifyLoginOtpFormSchema),
    defaultValues: { otpCode: '' },
  });

  const handleSendOtp = async (values: SendLoginOtpFormValues) => {
    setServerError(null);
    setStatusMsg(null);
    setUnverifiedEmail(null);
    try {
      const res = await sendLoginOtp({ email: values.email });
      setEmail(values.email);
      setChallengeSession(res.session);
      setStatusMsg(res.message);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
        if (/confirm your email verification code/i.test(error.message)) {
          setUnverifiedEmail(values.email.trim());
        }
      } else {
        setServerError('Unable to send login OTP.');
      }
    }
  };

  const handleRecoverUnverifiedEmail = async () => {
    if (!unverifiedEmail) return;
    setResendingVerification(true);
    setServerError(null);
    try {
      await resendSignupOtp({ email: unverifiedEmail });
      router.push(`/verify-otp?email=${encodeURIComponent(unverifiedEmail)}`);
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to resend verification code.',
      );
    } finally {
      setResendingVerification(false);
    }
  };

  const handleVerifyOtp = async (values: VerifyLoginOtpFormValues) => {
    if (!challengeSession) return;
    setServerError(null);
    setStatusMsg(null);
    try {
      const res = await verifyLoginOtp({
        email,
        session: challengeSession,
        otpCode: values.otpCode,
      });
      router.push(getWebDashboardRoute(res.user.role));
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Invalid or expired OTP code.',
      );
    }
  };

  const handleResendLoginOtp = async () => {
    if (!email) return;
    setResendingLoginOtp(true);
    setServerError(null);
    setStatusMsg(null);
    try {
      const res = await sendLoginOtp({ email });
      setChallengeSession(res.session);
      setStatusMsg('A fresh login OTP has been sent to your email.');
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to resend login OTP.',
      );
    } finally {
      setResendingLoginOtp(false);
    }
  };

  return (
    <div className="space-y-4">
      {!challengeSession ? (
        <form
          onSubmit={sendForm.handleSubmit(handleSendOtp)}
          className="space-y-4"
          noValidate
        >
          <div>
            <label
              htmlFor="login-email"
              className="block text-sm font-medium text-slate-700"
            >
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              {...sendForm.register('email')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {sendForm.formState.errors.email && (
              <p className="mt-1 text-xs text-red-600">
                {sendForm.formState.errors.email.message}
              </p>
            )}
          </div>

          {serverError && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              <p>{serverError}</p>
              {unverifiedEmail && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={resendingVerification}
                    onClick={() => void handleRecoverUnverifiedEmail()}
                    className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {resendingVerification
                      ? 'Sending verification code...'
                      : 'Resend Verification Code & Verify Email'}
                  </button>
                  <Link
                    href={`/verify-otp?email=${encodeURIComponent(unverifiedEmail)}`}
                    className="text-xs font-medium text-indigo-700 underline"
                  >
                    Already have a code? Verify email
                  </Link>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={sendForm.formState.isSubmitting}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {sendForm.formState.isSubmitting
              ? 'Sending OTP...'
              : 'Send Email OTP'}
          </button>
        </form>
      ) : (
        <form
          onSubmit={verifyForm.handleSubmit(handleVerifyOtp)}
          className="space-y-4"
          noValidate
        >
          <p className="text-sm text-slate-600">
            Enter the one-time code sent to <strong>{email}</strong>.
          </p>
          <div>
            <label
              htmlFor="login-otp"
              className="block text-sm font-medium text-slate-700"
            >
              One-Time Password (OTP)
            </label>
            <input
              id="login-otp"
              type="text"
              inputMode="numeric"
              {...verifyForm.register('otpCode')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {verifyForm.formState.errors.otpCode && (
              <p className="mt-1 text-xs text-red-600">
                {verifyForm.formState.errors.otpCode.message}
              </p>
            )}
          </div>

          {serverError && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              <p>{serverError}</p>
              {unverifiedEmail && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={resendingVerification}
                    onClick={() => void handleRecoverUnverifiedEmail()}
                    className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {resendingVerification
                      ? 'Sending verification code...'
                      : 'Resend Verification Code & Verify Email'}
                  </button>
                  <Link
                    href={`/verify-otp?email=${encodeURIComponent(unverifiedEmail)}`}
                    className="text-xs font-medium text-indigo-700 underline"
                  >
                    Already have a code? Verify email
                  </Link>
                </div>
              )}
            </div>
          )}

          {statusMsg && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
            >
              {statusMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={verifyForm.formState.isSubmitting}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {verifyForm.formState.isSubmitting
              ? 'Verifying...'
              : 'Verify & Sign In'}
          </button>

          <button
            type="button"
            disabled={resendingLoginOtp}
            onClick={() => void handleResendLoginOtp()}
            className="w-full rounded-lg border border-indigo-200 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
          >
            {resendingLoginOtp ? 'Resending OTP...' : 'Resend Login OTP'}
          </button>

          <button
            type="button"
            onClick={() => {
              setChallengeSession(null);
              setServerError(null);
            }}
            className="w-full rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Use Different Email
          </button>
        </form>
      )}

      <p className="text-center text-sm text-slate-600">
        New to the placement portal?{' '}
        <Link
          href="/register"
          className="font-medium text-indigo-600 underline"
        >
          Register here
        </Link>
      </p>
    </div>
  );
}
