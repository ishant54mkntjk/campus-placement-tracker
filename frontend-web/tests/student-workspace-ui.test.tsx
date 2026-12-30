import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentWorkspace } from '@/features/student/components/StudentWorkspace';
import type { ManagedUser } from '@/features/users/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const BASE_STUDENT: ManagedUser = {
  userId: 'stu_1',
  institutionId: 'inst_default',
  email: 'asha@campus.edu',
  fullName: 'Asha Sharma',
  role: 'STUDENT',
  accountStatus: 'ACTIVE',
  emailVerified: true,
  branch: 'CSE',
  cgpa: 8.4,
  graduationYear: 2026,
};

describe('StudentWorkspace UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders overview, drive eligibility badges, separate missing reasons, apply flow, withdraw confirmation, and profile update', async () => {
    let appliedToEligible = false;
    let withdrawnApp = false;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url === '/api/proxy/v1/drives' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  driveId: 'drv_eligible',
                  institutionId: 'inst_default',
                  title: 'Cloud Backend Intern',
                  companyName: 'CloudScale',
                  description: 'Build distributed services',
                  jobRole: 'SDE Intern',
                  location: 'Bengaluru',
                  packageLpa: 14,
                  minCgpa: 7.5,
                  allowedBranches: ['CSE', 'IT'],
                  graduationYears: [2026],
                  driveDate: '2027-06-01T09:00:00Z',
                  applicationDeadline: '2027-12-31T23:59:59Z',
                  status: 'OPEN',
                  hasApplied: appliedToEligible,
                  eligibility: appliedToEligible
                    ? {
                        eligible: false,
                        reasons: ['Already applied to this drive'],
                      }
                    : { eligible: true, reasons: [] },
                },
                {
                  driveId: 'drv_applied',
                  institutionId: 'inst_default',
                  title: 'Platform Engineer 2026',
                  companyName: 'Apex Systems',
                  description: 'Platform engineering',
                  jobRole: 'Platform SDE',
                  location: 'Pune',
                  packageLpa: 18,
                  minCgpa: 8.0,
                  allowedBranches: ['CSE'],
                  graduationYears: [2026],
                  driveDate: '2027-05-01T09:00:00Z',
                  applicationDeadline: '2027-12-31T23:59:59Z',
                  status: 'OPEN',
                  hasApplied: true,
                  eligibility: {
                    eligible: false,
                    reasons: ['Already applied to this drive'],
                  },
                },
                {
                  driveId: 'drv_ineligible',
                  institutionId: 'inst_default',
                  title: 'Quant Analyst',
                  companyName: 'AlphaQuant',
                  description: 'Quant role',
                  jobRole: 'Analyst',
                  location: 'Mumbai',
                  packageLpa: 24,
                  minCgpa: 9.2,
                  allowedBranches: ['CSE'],
                  graduationYears: [2025],
                  driveDate: '2027-05-15T09:00:00Z',
                  applicationDeadline: '2027-12-31T23:59:59Z',
                  status: 'OPEN',
                  hasApplied: false,
                  eligibility: {
                    eligible: false,
                    reasons: [
                      'CGPA 8.4 is below minimum required 9.2',
                      'Graduation year 2026 is not in allowed years (2025)',
                    ],
                  },
                },
                {
                  driveId: 'drv_expired',
                  institutionId: 'inst_default',
                  title: 'Legacy Systems',
                  companyName: 'OldCorp',
                  description: 'Past deadline',
                  jobRole: 'Developer',
                  location: 'Hyderabad',
                  packageLpa: 10,
                  minCgpa: 7.0,
                  allowedBranches: ['CSE'],
                  graduationYears: [2026],
                  driveDate: '2025-05-15T09:00:00Z',
                  applicationDeadline: '2024-01-01T00:00:00Z',
                  status: 'OPEN',
                  hasApplied: false,
                  eligibility: {
                    eligible: false,
                    reasons: ['Application deadline has passed'],
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }

        if (url === '/api/proxy/v1/applications/me' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  applicationId: 'app_existing',
                  driveId: 'drv_applied',
                  driveTitle: 'Platform Engineer 2026',
                  companyName: 'Apex Systems',
                  studentId: 'stu_1',
                  studentName: 'Asha Sharma',
                  studentEmail: 'asha@campus.edu',
                  status: withdrawnApp ? 'WITHDRAWN' : 'APPLIED',
                  createdAt: '2026-12-20T10:00:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }

        if (url === '/api/proxy/v1/offers/me' && method === 'GET') {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }

        if (url.startsWith('/api/proxy/v1/notifications') && method === 'GET') {
          return new Response(JSON.stringify({ items: [], unreadCount: 0 }), {
            status: 200,
          });
        }

        if (
          url === '/api/proxy/v1/drives/drv_eligible/applications' &&
          method === 'POST'
        ) {
          appliedToEligible = true;
          return new Response(
            JSON.stringify({
              application: {
                applicationId: 'app_new',
                driveId: 'drv_eligible',
                driveTitle: 'Cloud Backend Intern',
                companyName: 'CloudScale',
                studentId: 'stu_1',
                studentName: 'Asha Sharma',
                studentEmail: 'asha@campus.edu',
                status: 'APPLIED',
                createdAt: '2026-12-30T12:00:00Z',
              },
            }),
            { status: 201 },
          );
        }

        if (
          url === '/api/proxy/v1/applications/app_existing/withdraw' &&
          method === 'PATCH'
        ) {
          withdrawnApp = true;
          return new Response(
            JSON.stringify({
              application: {
                applicationId: 'app_existing',
                driveId: 'drv_applied',
                driveTitle: 'Platform Engineer 2026',
                companyName: 'Apex Systems',
                studentId: 'stu_1',
                studentName: 'Asha Sharma',
                studentEmail: 'asha@campus.edu',
                status: 'WITHDRAWN',
                createdAt: '2026-12-20T10:00:00Z',
              },
            }),
            { status: 200 },
          );
        }

        if (url === '/api/proxy/v1/users/me' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            fullName?: string;
            branch?: string;
            cgpa?: number;
            graduationYear?: number;
          };
          return new Response(
            JSON.stringify({
              user: {
                ...BASE_STUDENT,
                fullName: body.fullName ?? BASE_STUDENT.fullName,
                branch: body.branch ?? BASE_STUDENT.branch,
                cgpa: body.cgpa ?? BASE_STUDENT.cgpa,
                graduationYear:
                  body.graduationYear ?? BASE_STUDENT.graduationYear,
              },
            }),
            { status: 200 },
          );
        }

        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      },
    );

    vi.stubGlobal('fetch', fetchMock);

    render(<StudentWorkspace initialUser={BASE_STUDENT} />);

    // 1. Header & Overview
    expect(screen.getByText('Student Workspace')).toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Asha Sharma/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('3/3')).toBeInTheDocument();
    });

    // 2. Navigate to Placement Drives tab
    fireEvent.click(screen.getByRole('button', { name: /Placement Drives/i }));
    expect(screen.getByText('Cloud Backend Intern')).toBeInTheDocument();
    expect(screen.getByText('Platform Engineer 2026')).toBeInTheDocument();
    expect(screen.getByText('Quant Analyst')).toBeInTheDocument();
    expect(screen.getByText('Legacy Systems')).toBeInTheDocument();

    // Missing requirements shown as separate list items (2 ineligible/expired drives; applied & eligible drives must NOT show it)
    const reqLists = screen.getAllByRole('list', {
      name: 'Eligibility requirements',
    });
    expect(reqLists).toHaveLength(2);
    expect(reqLists[0]?.querySelectorAll('li')).toHaveLength(2);
    expect(reqLists[1]?.querySelectorAll('li')).toHaveLength(1);
    expect(
      screen.queryByText('Already applied to this drive'),
    ).not.toBeInTheDocument();

    // Apply Now works on the eligible drive
    const applyButtons = screen.getAllByRole('button', { name: 'Apply Now' });
    const enabledApply = applyButtons.find(
      (b) => !(b as HTMLButtonElement).disabled,
    );
    expect(enabledApply).toBeDefined();
    fireEvent.click(enabledApply!);

    await waitFor(() => {
      expect(
        screen.getByText(/Application submitted for Cloud Backend Intern/),
      ).toBeInTheDocument();
    });

    // 3. Navigate to My Applications tab & test withdrawal confirmation on Platform Engineer 2026
    fireEvent.click(screen.getByRole('button', { name: /My Applications/i }));
    const apexRow = screen.getByText('Apex Systems').closest('tr');
    expect(apexRow).not.toBeNull();
    const withdrawBtn = apexRow!.querySelector('button');
    expect(withdrawBtn).not.toBeNull();
    fireEvent.click(withdrawBtn!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Withdraw' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Withdrew application for Platform Engineer 2026/),
      ).toBeInTheDocument();
    });

    // 4. Navigate to Profile tab & verify saved graduationYear
    fireEvent.click(
      screen
        .getByRole('navigation', { name: 'Student sections' })
        .querySelector('button:last-child')!,
    );
    expect(screen.getByLabelText('Graduation Year')).toHaveValue(2026);
    fireEvent.change(screen.getByLabelText('Graduation Year'), {
      target: { value: '2027' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Profile updated successfully\./),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Batch 2027/)).toBeInTheDocument();
  });
});
