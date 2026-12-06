import { RegisterForm } from '@/features/auth/components/RegisterForm';

export default function RegisterPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
          Campus Placement Tracker
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Create Account
        </h1>
        <p className="mt-1 mb-6 text-sm text-slate-600">
          Register as a Student or Recruiter using your email address.
        </p>
        <RegisterForm />
      </section>
    </main>
  );
}
