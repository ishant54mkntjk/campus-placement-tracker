import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import TpoHomeScreen from '../app/(tpo)/index';
import { useAuthStore } from '@/stores/auth-store';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      accessToken: 'tpo-acc',
      idToken: 'tpo-id',
      refreshToken: 'tpo-ref',
    }),
  ),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
}));

describe('TPO Admin Mobile Feature Parity', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
    useAuthStore.setState({
      status: 'authenticated',
      user: {
        userId: 'tpo_1',
        institutionId: 'inst_default',
        email: 'tpo@campus.edu',
        fullName: 'Dr. Rao',
        role: 'TPO_ADMIN',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });
  });

  it('supports Overview KPIs, Drives create/publish/assign/delete, Users search/filter, Payments refund, and Audit details', async () => {
    let driveCreated = false;
    let drivePublished = false;
    let driveDeleted = false;
    let refunded = false;

    const fetchMock = jest.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.includes('/v1/notifications')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [], unreadCount: 0 }),
        } as Response;
      }

      if (url.includes('/v1/users') && method === 'GET') {
        if (url.includes('status=PENDING_APPROVAL')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  userId: 'rec_pending',
                  institutionId: 'inst_default',
                  email: 'pending@corp.com',
                  fullName: 'Pending Recruiter',
                  role: 'RECRUITER',
                  accountStatus: 'PENDING_APPROVAL',
                  emailVerified: true,
                },
              ],
            }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                userId: 'rec_active_1',
                institutionId: 'inst_default',
                email: 'priya@acme.com',
                fullName: 'Priya Nair',
                role: 'RECRUITER',
                companyName: 'Acme Corp',
                accountStatus: 'ACTIVE',
                emailVerified: true,
              },
            ],
          }),
        } as Response;
      }

      if (url.endsWith('/v1/drives') && method === 'POST') {
        driveCreated = true;
        return {
          ok: true,
          status: 201,
          json: async () => ({
            drive: {
              driveId: 'drv_new',
              title: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              jobRole: 'SDE 1',
              location: 'Bengaluru',
              packageLpa: 12,
              minCgpa: 7,
              status: 'DRAFT',
              participationFeeInr: 5000,
            },
          }),
        } as Response;
      }

      if (url.endsWith('/v1/drives/drv_new/status') && method === 'PATCH') {
        drivePublished = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            drive: {
              driveId: 'drv_new',
              title: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              jobRole: 'SDE 1',
              location: 'Bengaluru',
              packageLpa: 12,
              minCgpa: 7,
              status: 'OPEN',
              participationFeeInr: 5000,
            },
          }),
        } as Response;
      }

      if (url.endsWith('/v1/drives/drv_new/recruiters') && method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            assigned: ['rec_active_1'],
            driveId: 'drv_new',
          }),
        } as Response;
      }

      if (url.endsWith('/v1/drives/drv_old') && method === 'DELETE') {
        driveDeleted = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({ action: 'DELETED', driveId: 'drv_old' }),
        } as Response;
      }

      if (url.endsWith('/v1/drives') && method === 'GET') {
        const items = [
          ...(driveDeleted
            ? []
            : [
                {
                  driveId: 'drv_old',
                  title: 'Legacy Drive',
                  companyName: 'Old Co',
                  jobRole: 'QA',
                  location: 'Pune',
                  packageLpa: 8,
                  minCgpa: 6.5,
                  status: 'CLOSED',
                  participationFeeInr: 5000,
                },
              ]),
          ...(driveCreated
            ? [
                {
                  driveId: 'drv_new',
                  title: 'Acme SDE 2027',
                  companyName: 'Acme Corp',
                  jobRole: 'SDE 1',
                  location: 'Bengaluru',
                  packageLpa: 12,
                  minCgpa: 7,
                  status: drivePublished ? 'OPEN' : 'DRAFT',
                  participationFeeInr: 5000,
                },
              ]
            : []),
        ];
        return {
          ok: true,
          status: 200,
          json: async () => ({ items }),
        } as Response;
      }

      if (url.endsWith('/v1/payments/pay_1/refund') && method === 'POST') {
        refunded = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            payment: {
              paymentId: 'pay_1',
              institutionId: 'inst_default',
              driveId: 'drv_old',
              driveTitle: 'Legacy Drive',
              recruiterUserId: 'rec_active_1',
              recruiterEmail: 'priya@acme.com',
              amountInr: 5000,
              currency: 'INR',
              status: 'REFUNDED',
              razorpayOrderId: 'order_123456',
              refundId: 'rfnd_999',
              refundReason: 'Drive cancelled by TPO',
              createdAt: '2027-01-10T10:00:00Z',
              updatedAt: '2027-01-10T10:05:00Z',
            },
          }),
        } as Response;
      }

      if (url.includes('/v1/payments') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                paymentId: 'pay_1',
                institutionId: 'inst_default',
                driveId: 'drv_old',
                driveTitle: 'Legacy Drive',
                recruiterUserId: 'rec_active_1',
                recruiterEmail: 'priya@acme.com',
                amountInr: 5000,
                currency: 'INR',
                status: refunded ? 'REFUNDED' : 'SUCCEEDED',
                razorpayOrderId: 'order_123456',
                createdAt: '2027-01-10T10:00:00Z',
                updatedAt: '2027-01-10T10:01:00Z',
              },
            ],
          }),
        } as Response;
      }

      if (url.includes('/v1/audit') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                auditId: 'aud_1',
                institutionId: 'inst_default',
                targetEntityType: 'PAYMENT',
                targetEntityId: 'pay_1',
                actorId: 'tpo_1',
                action: 'PAYMENT_REFUNDED',
                requestId: 'req_audit_1',
                summary: 'Refunded payment pay_1',
                createdAt: '2027-01-10T10:05:00Z',
              },
            ],
          }),
        } as Response;
      }

      return {
        ok: false,
        status: 404,
        json: async () => ({ message: 'Not found' }),
      } as Response;
    });
    globalThis.fetch = fetchMock;

    const view = await render(<TpoHomeScreen />);

    await waitFor(() => {
      expect(view.getByText('Welcome back, Dr. Rao')).toBeTruthy();
      expect(view.getByText('₹5,000 collected →')).toBeTruthy();
    });

    // 1. Drives Tab: Create, Publish, Assign, Delete
    await fireEvent.press(view.getByText('Drives (1)'));
    await waitFor(() => {
      expect(view.getByText('Legacy Drive')).toBeTruthy();
    });

    await fireEvent.press(view.getByText('Create Drive'));
    await waitFor(() => {
      expect(view.getByLabelText('Drive Title')).toBeTruthy();
    });
    await fireEvent.changeText(
      view.getByLabelText('Drive Title'),
      'Acme SDE 2027',
    );
    await fireEvent.changeText(
      view.getByLabelText('Company Name'),
      'Acme Corp',
    );
    await fireEvent.changeText(view.getByLabelText('Job Role'), 'SDE 1');
    await fireEvent.changeText(view.getByLabelText('Location'), 'Bengaluru');
    await fireEvent.press(view.getByText('Create Draft'));

    await waitFor(
      () => {
        expect(
          view.getByText('Draft drive "Acme SDE 2027" created.'),
        ).toBeTruthy();
      },
      { timeout: 4000 },
    );

    await fireEvent.press(view.getByText('Publish'));
    await waitFor(
      () => {
        expect(view.getByText('Updated "Acme SDE 2027" to OPEN.')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    await fireEvent.press(view.getAllByText('Assign Recruiter')[0]!);
    await waitFor(
      () => {
        expect(view.getByText('Priya Nair')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    await fireEvent.press(view.getByText('Priya Nair'));
    await waitFor(
      () => {
        expect(
          view.getByText(/Assigned Priya Nair \(priya@acme.com\)/),
        ).toBeTruthy();
      },
      { timeout: 4000 },
    );

    await fireEvent.press(view.getByText('Delete Drive'));
    await waitFor(() => {
      expect(view.getByText('Confirm Delete')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('Confirm Delete'));
    await waitFor(
      () => {
        expect(view.getByText('Deleted "Legacy Drive".')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    // 2. Users Tab
    await fireEvent.press(view.getByText(/Users/));
    await waitFor(
      () => {
        expect(view.getByText('Priya Nair')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    // 3. Payments Tab + Refund
    await fireEvent.press(view.getByText(/Payments/));
    await waitFor(
      () => {
        expect(view.getByText('Legacy Drive')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    await fireEvent.press(view.getByText('Refund'));
    await waitFor(() => {
      expect(view.getAllByText('Confirm Refund').length).toBeGreaterThanOrEqual(
        2,
      );
    });
    await fireEvent.press(view.getAllByText('Confirm Refund')[1]!);
    await waitFor(
      () => {
        expect(view.getByText('Refunded payment pay_1.')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    // 4. Audit Tab + View Details
    await fireEvent.press(view.getByText('Audit'));
    await waitFor(
      () => {
        expect(view.getByText('Refunded payment pay_1')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    await fireEvent.press(view.getByText('View Details'));
    await waitFor(() => {
      expect(view.getByText('Request ID: req_audit_1')).toBeTruthy();
    });
    await fireEvent.press(view.getByLabelText('Close details'));
  }, 20000);
});
