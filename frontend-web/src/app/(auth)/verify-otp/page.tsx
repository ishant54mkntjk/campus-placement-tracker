import { VerifySignupForm } from '@/features/auth/components/VerifySignupForm';

export default async function VerifyOtpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawEmail = params.email;
  const initialEmail = typeof rawEmail === 'string' ? rawEmail : '';

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
          Email Verification
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Verify Signup OTP
        </h1>
        <p className="mt-1 mb-6 text-sm text-slate-600">
          Enter the confirmation code sent to your email address.
        </p>
        <VerifySignupForm initialEmail={initialEmail} />
      </section>
    </main>
  );
}
