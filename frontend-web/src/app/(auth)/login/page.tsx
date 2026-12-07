import { LoginOtpForm } from '@/features/auth/components/LoginOtpForm';

export default async function LoginPage({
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
          Passwordless Email OTP
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Sign In</h1>
        <p className="mt-1 mb-6 text-sm text-slate-600">
          Verify your identity with a one-time code sent to your email.
        </p>
        <LoginOtpForm initialEmail={initialEmail} />
      </section>
    </main>
  );
}
