'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { ApiClientError, registerAccount, resendSignupOtp } from '../api';
import { registerFormSchema, type RegisterFormValues } from '../schemas';

export function RegisterForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [existingEmail, setExistingEmail] = useState<string | null>(null);
  const [resendingCode, setResendingCode] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      email: '',
      fullName: '',
      role: 'STUDENT',
      companyName: '',
      enrollmentNumber: '',
    },
  });

  const selectedRole = useWatch({ control, name: 'role' });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    setSuccessMsg(null);
    setExistingEmail(null);
    try {
      const payload = {
        email: values.email,
        fullName: values.fullName,
        role: values.role,
        ...(values.role === 'RECRUITER' && values.companyName
          ? { companyName: values.companyName }
          : {}),
        ...(values.role === 'STUDENT' && values.enrollmentNumber
          ? { enrollmentNumber: values.enrollmentNumber }
          : {}),
      };
      const res = await registerAccount(payload);
      setSuccessMsg(res.message);
      router.push(`/verify-otp?email=${encodeURIComponent(res.email)}`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setServerError(error.message);
        if (error.status === 409) {
          setExistingEmail(values.email.trim());
        }
      } else {
        setServerError('Unable to complete registration. Try again.');
      }
    }
  };

  const handleResendExisting = async () => {
    if (!existingEmail) return;
    setResendingCode(true);
    setServerError(null);
    try {
      await resendSignupOtp({ email: existingEmail });
      router.push(`/verify-otp?email=${encodeURIComponent(existingEmail)}`);
    } catch (error) {
      setServerError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to resend verification code.',
      );
    } finally {
      setResendingCode(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div>
        <label
          htmlFor="register-email"
          className="block text-sm font-medium text-slate-700"
        >
          Email
        </label>
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          {...register('email')}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {errors.email && (
          <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
        )}
      </div>

      <div>
        <label
          htmlFor="register-name"
          className="block text-sm font-medium text-slate-700"
        >
          Full Name
        </label>
        <input
          id="register-name"
          type="text"
          {...register('fullName')}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {errors.fullName && (
          <p className="mt-1 text-xs text-red-600">{errors.fullName.message}</p>
        )}
      </div>

      <div>
        <label
          htmlFor="register-role"
          className="block text-sm font-medium text-slate-700"
        >
          Role
        </label>
        <select
          id="register-role"
          {...register('role')}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="STUDENT">Student</option>
          <option value="RECRUITER">Recruiter (requires TPO approval)</option>
        </select>
      </div>

      {selectedRole === 'STUDENT' ? (
        <div>
          <label
            htmlFor="register-enrollment"
            className="block text-sm font-medium text-slate-700"
          >
            Enrollment Number (optional)
          </label>
          <input
            id="register-enrollment"
            type="text"
            {...register('enrollmentNumber')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      ) : (
        <div>
          <label
            htmlFor="register-company"
            className="block text-sm font-medium text-slate-700"
          >
            Company Name (optional)
          </label>
          <input
            id="register-company"
            type="text"
            {...register('companyName')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          <p>{serverError}</p>
          {existingEmail && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={resendingCode}
                onClick={() => void handleResendExisting()}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {resendingCode
                  ? 'Sending code...'
                  : 'Resend Verification Code & Verify'}
              </button>
              <Link
                href={`/login?email=${encodeURIComponent(existingEmail)}`}
                className="text-xs font-medium text-indigo-700 underline"
              >
                Already verified? Sign In
              </Link>
            </div>
          )}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          {successMsg}
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {isSubmitting ? 'Creating account...' : 'Register with Email OTP'}
      </button>

      <p className="text-center text-sm text-slate-600">
        Already verified?{' '}
        <Link href="/login" className="font-medium text-indigo-600 underline">
          Sign in with Email OTP
        </Link>
      </p>
    </form>
  );
}
