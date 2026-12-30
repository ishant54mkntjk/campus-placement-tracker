import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecruiterWorkspace } from '@/features/recruiter/components/RecruiterWorkspace';
import type { ManagedUser } from '@/features/users/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const BASE_USER: ManagedUser = {
  userId: 'rec_1',
  institutionId: 'inst_default',
  email: 'priya@acme.com',
  fullName: 'Priya Nair',
  role: 'RECRUITER',
  accountStatus: 'ACTIVE',
  companyName: 'Acme Corp',
  emailVerified: true,
};

describe('RecruiterWorkspace UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders header, real overview KPIs, notifications, drives, applicants, documents delete confirmation, and profile update', async () => {
    let notifRead = false;
    let deletedUpload = false;
    let appStatus: 'APPLIED' | 'SHORTLISTED' = 'APPLIED';

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/proxy/v1/drives' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  driveId: 'drv_1',
                  institutionId: 'inst_default',
                  title: 'Acme SDE 2027',
                  companyName: 'Acme Corp',
                  description: 'Full-stack engineering campus hiring drive.',
                  jobRole: 'Software Engineer',
                  location: 'Bengaluru',
                  packageLpa: 18,
                  minCgpa: 7.5,
                  allowedBranches: ['CSE', 'IT'],
                  graduationYears: [2027],
                  driveDate: '2027-02-15T00:00:00Z',
                  applicationDeadline: '2027-02-01T00:00:00Z',
                  status: 'OPEN',
                  participationFeeInr: 5000,
                },
                {
                  driveId: 'drv_2',
                  institutionId: 'inst_default',
                  title: 'Acme Data 2027',
                  companyName: 'Acme Corp',
                  description: 'Data science campus drive.',
                  jobRole: 'Data Analyst',
                  location: 'Hyderabad',
                  packageLpa: 14,
                  minCgpa: 7.0,
                  allowedBranches: ['CSE'],
                  graduationYears: [2027],
                  driveDate: '2027-03-01T00:00:00Z',
                  applicationDeadline: '2027-02-20T00:00:00Z',
                  status: 'DRAFT',
                  participationFeeInr: 5000,
                },
              ],
            }),
            { status: 200 },
          );
        }

        if (url === '/api/proxy/v1/payments' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  paymentId: 'pay_1',
                  institutionId: 'inst_default',
                  driveId: 'drv_1',
                  driveTitle: 'Acme SDE 2027',
                  recruiterUserId: 'rec_1',
                  amountInr: 5000,
                  currency: 'INR',
                  status: 'SUCCEEDED',
                  razorpayOrderId: 'order_paid_1',
                  razorpayPaymentId: 'pay_rp_1',
                  createdAt: '2027-01-10T10:00:00Z',
                  updatedAt: '2027-01-10T10:01:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }

        if (
          url === '/api/proxy/v1/drives/drv_1/applications' &&
          method === 'GET'
        ) {
          return new Response(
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
                  studentCgpa: 8.9,
                  status: appStatus,
                  createdAt: '2027-01-11T09:00:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }

        if (
          url === '/api/proxy/v1/drives/drv_2/applications' &&
          method === 'GET'
        ) {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }

        if (url.startsWith('/api/proxy/v1/notifications') && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  notificationId: 'notif_1',
                  institutionId: 'inst_default',
                  userId: 'rec_1',
                  title: 'New Applicant',
                  message: 'Asha Sharma applied to Acme SDE 2027',
                  isRead: notifRead,
                  createdAt: '2027-01-11T09:05:00Z',
                },
              ],
              unreadCount: notifRead ? 0 : 1,
            }),
            { status: 200 },
          );
        }

        if (
          url === '/api/proxy/v1/notifications/notif_1/read' &&
          method === 'PATCH'
        ) {
          notifRead = true;
          return new Response(
            JSON.stringify({
              notification: {
                notificationId: 'notif_1',
                institutionId: 'inst_default',
                userId: 'rec_1',
                title: 'New Applicant',
                message: 'Asha Sharma applied to Acme SDE 2027',
                isRead: true,
                createdAt: '2027-01-11T09:05:00Z',
              },
              unreadCount: 0,
            }),
            { status: 200 },
          );
        }

        if (
          url === '/api/proxy/v1/applications/app_1/status' &&
          method === 'PATCH'
        ) {
          appStatus = 'SHORTLISTED';
          return new Response(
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
                studentCgpa: 8.9,
                status: 'SHORTLISTED',
                createdAt: '2027-01-11T09:00:00Z',
              },
            }),
            { status: 200 },
          );
        }

        if (url === '/api/proxy/v1/uploads/me' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: deletedUpload
                ? []
                : [
                    {
                      uploadId: 'upl_offer_1',
                      institutionId: 'inst_default',
                      userId: 'rec_1',
                      category: 'offers',
                      fileName: 'offer_asha.pdf',
                      contentType: 'application/pdf',
                      sizeBytes: 4096,
                      status: 'COMPLETED',
                      createdAt: '2027-01-12T10:00:00Z',
                    },
                  ],
            }),
            { status: 200 },
          );
        }

        if (
          url === '/api/proxy/v1/uploads/upl_offer_1' &&
          method === 'DELETE'
        ) {
          deletedUpload = true;
          return new Response(
            JSON.stringify({ deleted: true, uploadId: 'upl_offer_1' }),
            { status: 200 },
          );
        }

        if (url === '/api/proxy/v1/users/me' && method === 'PATCH') {
          return new Response(
            JSON.stringify({
              user: {
                ...BASE_USER,
                fullName: 'Priya Sharma',
                companyName: 'Acme Cloud',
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

    render(<RecruiterWorkspace initialUser={BASE_USER} />);

    // Header & Overview KPIs
    await waitFor(() => {
      expect(screen.getByText('Welcome back, Priya Nair')).toBeInTheDocument();
      expect(
        screen.getByText('₹5,000 verified · View payments →'),
      ).toBeInTheDocument();
    });

    // Mark notification read
    fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Mark read' })).toBeNull();
    });

    // Navigate to Assigned Drives and inspect drive details drawer
    fireEvent.click(screen.getByRole('button', { name: /Assigned Drives 2/i }));
    await waitFor(() => {
      expect(
        screen.getByText('Full-stack engineering campus hiring drive.'),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'View Drive' })[0]!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Close drive details' }),
    );

    // Navigate to Applicants and shortlist candidate
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Review Applicants' })[0]!,
    );
    await waitFor(() => {
      expect(screen.getByText('Asha Sharma')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Shortlist' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Schedule Interview' }),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Schedule Interview' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Navigate to Documents and confirm delete dialog
    fireEvent.click(screen.getByRole('button', { name: 'Documents' }));
    await waitFor(() => {
      expect(screen.getByText('offer_asha.pdf')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => {
      expect(screen.getByText('Deleted offer_asha.pdf.')).toBeInTheDocument();
    });

    // Navigate to Profile and update user
    fireEvent.click(screen.getAllByRole('button', { name: 'Profile' })[0]!);
    fireEvent.change(screen.getByLabelText('Full Name'), {
      target: { value: 'Priya Sharma' },
    });
    fireEvent.change(screen.getByLabelText('Company Name'), {
      target: { value: 'Acme Cloud' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    await waitFor(() => {
      expect(
        screen.getByText('Welcome back, Priya Sharma'),
      ).toBeInTheDocument();
      expect(screen.getByText('Acme Cloud')).toBeInTheDocument();
    });
  });
});
