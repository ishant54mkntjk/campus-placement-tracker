export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-12">
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">
          Campus Placement Tracker SaaS
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
          Placement Operations Portal
        </h1>
        <p className="mt-3 text-base text-slate-600">
          Unified workspace for Training &amp; Placement Officers, Students, and
          Recruiters.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 p-4">
            <h2 className="font-semibold text-slate-900">TPO / Admin</h2>
            <p className="mt-1 text-sm text-slate-600">
              Manage drives, eligibility, schedules, and analytics.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <h2 className="font-semibold text-slate-900">Student</h2>
            <p className="mt-1 text-sm text-slate-600">
              Apply to eligible drives, track rounds, and view offers.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <h2 className="font-semibold text-slate-900">Recruiter</h2>
            <p className="mt-1 text-sm text-slate-600">
              Shortlist candidates, evaluate interviews, and issue offers.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
