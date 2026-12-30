import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TpoInterviewsPanel } from '@/features/interviews/components/TpoInterviewsPanel';
import { StudentWorkspace } from '@/features/student/components/StudentWorkspace';
import type { ManagedUser } from '@/features/users/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const STUDENT_USER: ManagedUser = {
  userId: 'stu_1',
  institutionId: 'inst_default',
  email: 'asha@campus.edu',
  fullName: 'Asha Sharma',
  role: 'STUDENT',
  accountStatus: 'ACTIVE',
  emailVerified: true,
  branch: 'CSE',
  cgpa: 8.6,
  graduationYear: 2026,
};

describe('Interview Scheduling UI (Student & TPO Admin)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays online Join Interview, offline venue, and fallback message accurately on StudentWorkspace', async () => {
    const futureIso = new Date(Date.now() + 3 * 86400 * 1000).toISOString();
    const futureEndIso = new Date(
      Date.now() + 3 * 86400 * 1000 + 45 * 60 * 1000,
    ).toISOString();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/proxy/v1/drives') {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }
        if (url === '/api/proxy/v1/applications/me') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  applicationId: 'app_online',
                  driveId: 'drv_1',
                  driveTitle: 'Cloud SDE',
                  companyName: 'CloudScale',
                  studentId: 'stu_1',
                  studentName: 'Asha Sharma',
                  studentEmail: 'asha@campus.edu',
                  status: 'INTERVIEW_SCHEDULED',
                  createdAt: '2026-12-20T10:00:00Z',
                },
                {
                  applicationId: 'app_offline',
                  driveId: 'drv_2',
                  driveTitle: 'Core Systems',
                  companyName: 'ChipWorks',
                  studentId: 'stu_1',
                  studentName: 'Asha Sharma',
                  studentEmail: 'asha@campus.edu',
                  status: 'INTERVIEW_SCHEDULED',
                  createdAt: '2026-12-21T10:00:00Z',
                },
                {
                  applicationId: 'app_pending_details',
                  driveId: 'drv_3',
                  driveTitle: 'Product Analyst',
                  companyName: 'FinEdge',
                  studentId: 'stu_1',
                  studentName: 'Asha Sharma',
                  studentEmail: 'asha@campus.edu',
                  status: 'INTERVIEW_SCHEDULED',
                  createdAt: '2026-12-22T10:00:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/proxy/v1/interviews') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  interviewId: 'int_online',
                  applicationId: 'app_online',
                  driveId: 'drv_1',
                  studentId: 'stu_1',
                  roundNumber: 1,
                  roundName: 'Technical Round',
                  roundType: 'Technical',
                  scheduledAt: futureIso,
                  endAt: futureEndIso,
                  timezone: 'Asia/Kolkata',
                  mode: 'ONLINE',
                  locationOrLink: 'https://meet.google.com/xyz-1234-abc',
                  meetingUrl: 'https://meet.google.com/xyz-1234-abc',
                  instructions: 'Keep college ID ready.',
                  contactPerson: 'Riya HR',
                  contactEmail: 'riya@cloudscale.com',
                  companyName: 'CloudScale',
                  driveTitle: 'Cloud SDE',
                  jobRole: 'Backend Engineer',
                  outcome: 'SCHEDULED',
                  createdAt: '2026-12-25T10:00:00Z',
                  updatedAt: '2026-12-25T10:00:00Z',
                },
                {
                  interviewId: 'int_offline',
                  applicationId: 'app_offline',
                  driveId: 'drv_2',
                  studentId: 'stu_1',
                  roundNumber: 2,
                  roundName: 'HR Discussion',
                  roundType: 'HR',
                  scheduledAt: futureIso,
                  endAt: futureEndIso,
                  timezone: 'Asia/Kolkata',
                  mode: 'IN_PERSON',
                  locationOrLink: 'Placement Hall B, Block C',
                  venue: 'Placement Hall B',
                  address: 'Block C, 2nd Floor',
                  companyName: 'ChipWorks',
                  driveTitle: 'Core Systems',
                  jobRole: 'Systems Engineer',
                  outcome: 'SCHEDULED',
                  createdAt: '2026-12-25T10:00:00Z',
                  updatedAt: '2026-12-25T10:00:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ items: [], unreadCount: 0 }), {
          status: 200,
        });
      }),
    );

    render(<StudentWorkspace initialUser={STUDENT_USER} />);

    await waitFor(() => {
      expect(screen.getByText('Upcoming Interviews')).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getAllByRole('button', { name: /My Applications/i })[0]!,
    );

    expect(screen.getByText('Interview Details')).toBeInTheDocument();
    const joinLink = screen.getByRole('link', { name: 'Join Interview' });
    expect(joinLink).toHaveAttribute(
      'href',
      'https://meet.google.com/xyz-1234-abc',
    );
    expect(screen.getByText(/Keep college ID ready\./)).toBeInTheDocument();
    expect(
      screen.getByText(/Placement Hall B — Block C, 2nd Floor/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Your interview has been scheduled\. Interview details will be shared by the recruiter\./,
      ),
    ).toBeInTheDocument();
  });

  it('allows TPO Admin to view and reschedule interviews on TpoInterviewsPanel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url === '/api/proxy/v1/interviews' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  interviewId: 'int_1',
                  applicationId: 'app_1',
                  driveId: 'drv_1',
                  studentId: 'stu_1',
                  studentName: 'Asha Sharma',
                  companyName: 'CloudScale',
                  driveTitle: 'Cloud SDE',
                  roundNumber: 1,
                  roundName: 'Technical Round',
                  roundType: 'Technical',
                  scheduledAt: '2027-01-15T04:30:00Z',
                  endAt: '2027-01-15T05:15:00Z',
                  timezone: 'Asia/Kolkata',
                  mode: 'ONLINE',
                  locationOrLink: 'https://meet.google.com/xyz-1234-abc',
                  meetingUrl: 'https://meet.google.com/xyz-1234-abc',
                  outcome: 'SCHEDULED',
                  createdAt: '2026-12-25T10:00:00Z',
                  updatedAt: '2026-12-25T10:00:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (
          url === '/api/proxy/v1/applications/app_1/interviews/1/int_1' &&
          method === 'PUT'
        ) {
          return new Response(
            JSON.stringify({
              interview: {
                interviewId: 'int_1',
                applicationId: 'app_1',
                driveId: 'drv_1',
                studentId: 'stu_1',
                studentName: 'Asha Sharma',
                companyName: 'CloudScale',
                driveTitle: 'Cloud SDE',
                roundNumber: 1,
                roundName: 'Updated Technical Round',
                roundType: 'Technical',
                scheduledAt: '2027-01-16T04:30:00Z',
                endAt: '2027-01-16T05:15:00Z',
                timezone: 'Asia/Kolkata',
                mode: 'ONLINE',
                locationOrLink: 'https://meet.google.com/new-room',
                meetingUrl: 'https://meet.google.com/new-room',
                outcome: 'SCHEDULED',
                createdAt: '2026-12-25T10:00:00Z',
                updatedAt: '2026-12-30T10:00:00Z',
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }),
    );

    render(<TpoInterviewsPanel />);

    await waitFor(() => {
      expect(screen.getByText('Asha Sharma')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reschedule / Edit' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Round Label'), {
      target: { value: 'Updated Technical Round' },
    });
    fireEvent.change(screen.getByLabelText('Meeting URL'), {
      target: { value: 'https://meet.google.com/new-room' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Updated interview schedule for Asha Sharma/),
      ).toBeInTheDocument();
    });
  });
});
