import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import RecruiterHomeScreen from '../app/(recruiter)/index';
import { computeMobilePaymentSummary } from '@/services/payments-api';
import { useAuthStore } from '@/stores/auth-store';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      accessToken: 'rec-acc',
      idToken: 'rec-id',
      refreshToken: 'rec-ref',
    }),
  ),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
}));

describe('Recruiter Mobile Feature Parity', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
    useAuthStore.setState({
      status: 'authenticated',
      user: {
        userId: 'rec_1',
        institutionId: 'inst_default',
        email: 'priya@acme.com',
        fullName: 'Priya Nair',
        role: 'RECRUITER',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });
  });

  it('computes mobile payment summary excluding refunded amounts from total paid', () => {
    const summary = computeMobilePaymentSummary([
      {
        paymentId: 'p1',
        institutionId: 'inst_1',
        driveId: 'd1',
        recruiterUserId: 'r1',
        amountInr: 5000,
        currency: 'INR',
        status: 'SUCCEEDED',
        razorpayOrderId: 'order_1',
        createdAt: '2027-01-10T10:00:00Z',
        updatedAt: '2027-01-10T10:01:00Z',
      },
      {
        paymentId: 'p2',
        institutionId: 'inst_1',
        driveId: 'd2',
        recruiterUserId: 'r1',
        amountInr: 5000,
        currency: 'INR',
        status: 'REFUNDED',
        razorpayOrderId: 'order_2',
        createdAt: '2027-01-11T10:00:00Z',
        updatedAt: '2027-01-11T10:05:00Z',
      },
    ]);
    expect(summary.totalPaidInr).toBe(5000);
    expect(summary.refundedInr).toBe(5000);
    expect(summary.succeededCount).toBe(1);
    expect(summary.refundedCount).toBe(1);
  });

  it('supports Overview KPIs, Drives inspection, Applicants pipeline (Shortlist/Interview/Select/Offer), Payments checkout/cancel, Documents delete dialog, and Profile save', async () => {
    let appStatus:
      | 'APPLIED'
      | 'SHORTLISTED'
      | 'INTERVIEW_SCHEDULED'
      | 'SELECTED'
      | 'OFFER_ISSUED' = 'APPLIED';
    let paymentVerified = false;
    let deletedDoc = false;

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

      if (url.endsWith('/v1/drives') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                driveId: 'drv_1',
                title: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                description: 'Backend and mobile engineering drive.',
                jobRole: 'Software Engineer',
                location: 'Bengaluru',
                packageLpa: 18,
                minCgpa: 7.5,
                status: 'OPEN',
                participationFeeInr: 5000,
              },
            ],
          }),
        } as Response;
      }

      if (url.endsWith('/v1/drives/drv_1/applications') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                applicationId: 'app_1',
                driveId: 'drv_1',
                driveTitle: 'Acme SDE 2027',
                companyName: 'Acme Corp',
                studentName: 'Asha Sharma',
                studentEmail: 'asha@mit.edu',
                studentBranch: 'CSE',
                studentCgpa: 8.8,
                status: appStatus,
                createdAt: '2027-01-10T10:00:00Z',
              },
            ],
          }),
        } as Response;
      }

      if (url.endsWith('/v1/applications/app_1/status') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          status: 'SHORTLISTED' | 'SELECTED';
        };
        appStatus = body.status;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            application: {
              applicationId: 'app_1',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              studentName: 'Asha Sharma',
              studentEmail: 'asha@mit.edu',
              studentBranch: 'CSE',
              studentCgpa: 8.8,
              status: appStatus,
              createdAt: '2027-01-10T10:00:00Z',
            },
          }),
        } as Response;
      }

      if (
        url.endsWith('/v1/applications/app_1/interviews') &&
        method === 'POST'
      ) {
        appStatus = 'INTERVIEW_SCHEDULED';
        return {
          ok: true,
          status: 201,
          json: async () => ({
            interview: { interviewId: 'int_1' },
            application: {
              applicationId: 'app_1',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              studentName: 'Asha Sharma',
              studentEmail: 'asha@mit.edu',
              studentBranch: 'CSE',
              studentCgpa: 8.8,
              status: appStatus,
              createdAt: '2027-01-10T10:00:00Z',
            },
          }),
        } as Response;
      }

      if (url.endsWith('/v1/applications/app_1/offer') && method === 'POST') {
        appStatus = 'OFFER_ISSUED';
        return {
          ok: true,
          status: 201,
          json: async () => ({
            offer: { offerId: 'off_1' },
            application: {
              applicationId: 'app_1',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              companyName: 'Acme Corp',
              studentName: 'Asha Sharma',
              studentEmail: 'asha@mit.edu',
              studentBranch: 'CSE',
              studentCgpa: 8.8,
              status: appStatus,
              createdAt: '2027-01-10T10:00:00Z',
            },
          }),
        } as Response;
      }

      if (url.endsWith('/v1/payments/orders') && method === 'POST') {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            payment: {
              paymentId: 'pay_new',
              institutionId: 'inst_default',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              recruiterUserId: 'rec_1',
              amountInr: 5000,
              currency: 'INR',
              status: 'PENDING',
              razorpayOrderId: 'order_mobile_1',
              createdAt: '2027-01-12T10:00:00Z',
              updatedAt: '2027-01-12T10:00:00Z',
            },
            razorpayOrder: {
              id: 'order_mobile_1',
              amount: 500000,
              currency: 'INR',
            },
            keyId: 'rzp_test_U9764ILTtgGc27',
          }),
        } as Response;
      }

      if (url.endsWith('/v1/payments/verify') && method === 'POST') {
        paymentVerified = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            payment: {
              paymentId: 'pay_new',
              institutionId: 'inst_default',
              driveId: 'drv_1',
              driveTitle: 'Acme SDE 2027',
              recruiterUserId: 'rec_1',
              amountInr: 5000,
              currency: 'INR',
              status: 'SUCCEEDED',
              razorpayOrderId: 'order_mobile_1',
              razorpayPaymentId: 'pay_rp_mobile_1',
              createdAt: '2027-01-12T10:00:00Z',
              updatedAt: '2027-01-12T10:01:00Z',
            },
          }),
        } as Response;
      }

      if (url.includes('/v1/payments') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: paymentVerified
              ? [
                  {
                    paymentId: 'pay_new',
                    institutionId: 'inst_default',
                    driveId: 'drv_1',
                    driveTitle: 'Acme SDE 2027',
                    recruiterUserId: 'rec_1',
                    amountInr: 5000,
                    currency: 'INR',
                    status: 'SUCCEEDED',
                    razorpayOrderId: 'order_mobile_1',
                    razorpayPaymentId: 'pay_rp_mobile_1',
                    createdAt: '2027-01-12T10:00:00Z',
                    updatedAt: '2027-01-12T10:01:00Z',
                  },
                ]
              : [],
          }),
        } as Response;
      }

      if (url.endsWith('/v1/uploads/me') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: deletedDoc
              ? []
              : [
                  {
                    uploadId: 'upl_1',
                    category: 'offers',
                    fileName: 'offer_asha.pdf',
                    contentType: 'application/pdf',
                    sizeBytes: 2048,
                    status: 'COMPLETED',
                  },
                ],
          }),
        } as Response;
      }

      if (url.endsWith('/v1/uploads/upl_1') && method === 'DELETE') {
        deletedDoc = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({ deleted: true, uploadId: 'upl_1' }),
        } as Response;
      }

      if (url.endsWith('/v1/users/me') && method === 'PATCH') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              userId: 'rec_1',
              institutionId: 'inst_default',
              email: 'priya@acme.com',
              fullName: 'Priya Nair',
              companyName: 'Acme Cloud',
              role: 'RECRUITER',
              accountStatus: 'ACTIVE',
              emailVerified: true,
            },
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

    const view = await render(<RecruiterHomeScreen />);

    await waitFor(() => {
      expect(view.getByText('Welcome back, Priya Nair')).toBeTruthy();
      expect(view.getByText('₹0 verified →')).toBeTruthy();
    });

    // 1. Drives Tab -> View Drive modal
    await fireEvent.press(view.getByText('Drives (1)'));
    await waitFor(() => {
      expect(
        view.getByText('Backend and mobile engineering drive.'),
      ).toBeTruthy();
    });
    await fireEvent.press(view.getByText('View Drive'));
    await waitFor(() => {
      expect(view.getByText('Minimum CGPA: 7.5')).toBeTruthy();
    });
    await fireEvent.press(view.getByLabelText('Close details'));

    // 2. Applicants Tab: Shortlist -> Schedule Round 1 -> Select -> Issue Offer
    await fireEvent.press(view.getByText('Review Applicants'));
    await waitFor(() => {
      expect(view.getByText('Asha Sharma')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('Shortlist'));
    await waitFor(
      () => {
        expect(view.getByText('Schedule Round 1')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    await fireEvent.press(view.getByText('Schedule Round 1'));
    await waitFor(
      () => {
        expect(view.getByText('Select')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    await fireEvent.press(view.getByText('Select'));
    await waitFor(
      () => {
        expect(view.getByText('Issue Offer')).toBeTruthy();
      },
      { timeout: 4000 },
    );
    await fireEvent.press(view.getByText('Issue Offer'));
    await waitFor(
      () => {
        expect(view.getByText('Issued offer to Asha Sharma.')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    // 3. Payments Tab: Pay Now + Verify + Collapsed Instructions
    await fireEvent.press(view.getByText(/Payments/));
    await waitFor(() => {
      expect(view.getByText('Pay Now')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('Test Payment Instructions'));
    expect(view.getByText(/4100 2800 0000 1007/)).toBeTruthy();

    await fireEvent.press(view.getByText('Pay Now'));
    await waitFor(() => {
      expect(view.getByText('Razorpay Test Mode Checkout')).toBeTruthy();
    });
    await fireEvent.changeText(
      view.getByLabelText('Razorpay Payment ID'),
      'pay_rp_mobile_1',
    );
    await fireEvent.changeText(
      view.getByLabelText('Razorpay Signature'),
      'sig_valid_hex',
    );
    await fireEvent.press(view.getByText('Verify Payment'));
    await waitFor(
      () => {
        expect(view.getByText('Payment verified successfully.')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    // 4. Documents Tab: Delete Confirmation
    await fireEvent.press(view.getByText('Documents'));
    await waitFor(() => {
      expect(view.getByText('offer_asha.pdf')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('Delete'));
    await waitFor(() => {
      expect(view.getByText('Confirm Delete')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('Confirm Delete'));
    await waitFor(
      () => {
        expect(view.getByText('Deleted offer_asha.pdf.')).toBeTruthy();
      },
      { timeout: 4000 },
    );

    // 5. Profile Tab: Company Name save
    await fireEvent.press(view.getByText('Profile'));
    await fireEvent.changeText(
      view.getByLabelText('Company Name'),
      'Acme Cloud',
    );
    await fireEvent.press(view.getByText('Save'));
    await waitFor(
      () => {
        expect(view.getByText('Profile saved.')).toBeTruthy();
      },
      { timeout: 4000 },
    );
  }, 20000);
});
