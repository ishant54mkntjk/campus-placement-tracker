import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecruiterDrivesPanel } from '@/features/drives/components/RecruiterDrivesPanel';
import { StudentDrivesPanel } from '@/features/drives/components/StudentDrivesPanel';
import { TpoDrivesPanel } from '@/features/drives/components/TpoDrivesPanel';

describe('Web Phase 5 Student & Recruiter Placement UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows open drives, eligibility status, and applies on StudentDrivesPanel', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                driveId: 'drv_1',
                institutionId: 'inst_mit',
                title: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                description: 'SDE role',
                jobRole: 'SDE 1',
                location: 'Bengaluru',
                packageLpa: 18,
                minCgpa: 7.5,
                allowedBranches: ['CSE'],
                graduationYears: [2027],
                driveDate: '2027-03-01T09:00:00Z',
                applicationDeadline: '2027-02-20T23:59:59Z',
                status: 'OPEN',
                hasApplied: false,
                eligibility: { eligible: true, reasons: [] },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            application: {
              applicationId: 'app_1',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              studentId: 'stu_1',
              studentName: 'Asha',
              studentEmail: 'asha@mit.edu',
              status: 'APPLIED',
              createdAt: '2027-01-05T10:00:00Z',
            },
          }),
          { status: 201 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<StudentDrivesPanel />);

    await waitFor(() => {
      expect(screen.getByText(/Acme SDE 2027/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Apply Now' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Applied' })).toBeDisabled();
    });
  });

  it('lists assigned drive applicants and shortlists candidate on RecruiterDrivesPanel', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                driveId: 'drv_1',
                title: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                jobRole: 'SDE 1',
                packageLpa: 18,
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                applicationId: 'app_1',
                driveId: 'drv_1',
                driveTitle: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                studentId: 'stu_1',
                studentName: 'Asha Sharma',
                studentEmail: 'asha@mit.edu',
                studentBranch: 'CSE',
                studentCgpa: 8.6,
                status: 'APPLIED',
                createdAt: '2027-01-05T10:00:00Z',
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            application: {
              applicationId: 'app_1',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              studentId: 'stu_1',
              studentName: 'Asha Sharma',
              studentEmail: 'asha@mit.edu',
              studentBranch: 'CSE',
              studentCgpa: 8.6,
              status: 'SHORTLISTED',
              createdAt: '2027-01-05T10:00:00Z',
            },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<RecruiterDrivesPanel />);

    await waitFor(() => {
      expect(screen.getByText(/Asha Sharma/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Shortlist' }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Schedule Round 1' }),
      ).toBeInTheDocument();
    });
  });

  it('loads active recruiters, creates draft drive, assigns by userId, and transitions DRAFT -> OPEN -> CLOSED on TpoDrivesPanel', async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/proxy/v1/drives' && method === 'GET') {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }
        if (
          url.startsWith('/api/proxy/v1/users?role=RECRUITER&status=ACTIVE') &&
          method === 'GET'
        ) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  userId: 'rec_uuid_123',
                  institutionId: 'inst_default',
                  email: 'recruiter@acme.com',
                  fullName: 'Riya HR',
                  role: 'RECRUITER',
                  accountStatus: 'ACTIVE',
                  emailVerified: true,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/proxy/v1/drives' && method === 'POST') {
          return new Response(
            JSON.stringify({
              drive: {
                driveId: 'drv_99',
                institutionId: 'inst_default',
                title: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                description: 'Acme Corp campus recruitment drive for SDE 1.',
                jobRole: 'SDE 1',
                location: 'Bengaluru',
                packageLpa: 12,
                minCgpa: 7,
                allowedBranches: ['CSE', 'IT'],
                graduationYears: [2027],
                driveDate: '2027-03-01T09:00:00Z',
                applicationDeadline: '2027-02-20T23:59:59Z',
                status: 'DRAFT',
              },
            }),
            { status: 201 },
          );
        }
        if (
          url === '/api/proxy/v1/drives/drv_99/recruiters' &&
          method === 'POST'
        ) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as {
            recruiterIds: string[];
          };
          expect(parsed.recruiterIds).toEqual(['rec_uuid_123']);
          return new Response(JSON.stringify({ recruiters: [] }), {
            status: 200,
          });
        }
        if (url === '/api/proxy/v1/drives/drv_99' && method === 'DELETE') {
          return new Response(
            JSON.stringify({
              deleted: true,
              deletionMode: 'HARD_DELETE',
              driveId: 'drv_99',
            }),
            { status: 200 },
          );
        }
        if (
          url === '/api/proxy/v1/drives/drv_99/status' &&
          method === 'PATCH'
        ) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as {
            status: string;
          };
          return new Response(
            JSON.stringify({
              drive: {
                driveId: 'drv_99',
                institutionId: 'inst_default',
                title: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                description: 'Acme Corp campus recruitment drive for SDE 1.',
                jobRole: 'SDE 1',
                location: 'Bengaluru',
                packageLpa: 12,
                minCgpa: 7,
                allowedBranches: ['CSE', 'IT'],
                graduationYears: [2027],
                driveDate: '2027-03-01T09:00:00Z',
                applicationDeadline: '2027-02-20T23:59:59Z',
                status: parsed.status,
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ message: 'Unexpected call' }), {
          status: 500,
        });
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<TpoDrivesPanel />);

    await waitFor(() => {
      expect(
        screen.getByText(/No placement drives created yet/i),
      ).toBeInTheDocument();
    });

    fireEvent.change(
      screen.getByPlaceholderText('Drive title (e.g. Acme SDE 2027)'),
      { target: { value: 'Acme SDE 2027' } },
    );
    fireEvent.change(screen.getByPlaceholderText('Company name'), {
      target: { value: 'Acme Corp' },
    });
    fireEvent.change(screen.getByPlaceholderText('Job role'), {
      target: { value: 'SDE 1' },
    });
    fireEvent.change(screen.getByPlaceholderText('Location'), {
      target: { value: 'Bengaluru' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Draft Drive' }));

    await waitFor(() => {
      expect(screen.getByText(/Acme SDE 2027 — Acme Corp/)).toBeInTheDocument();
    });

    const select = screen.getByLabelText('Select recruiter for Acme SDE 2027');
    fireEvent.change(select, { target: { value: 'rec_uuid_123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign Recruiter' }));

    await waitFor(() => {
      expect(screen.getByText(/Assigned Riya HR/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Publish (OPEN)' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Close Applications' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: 'Delete Drive' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close Applications' }));
    await waitFor(() => {
      expect(screen.getByText(/status updated to CLOSED/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete Drive' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText(/Delete Drive: Acme SDE 2027/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => {
      expect(
        screen.getByText(/Drive "Acme SDE 2027" deleted\./i),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText(/Acme SDE 2027 — Acme Corp/),
    ).not.toBeInTheDocument();
  });
});
