import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsPanel } from '@/features/payments/components/PaymentsPanel';
import { FileUploadPanel } from '@/features/uploads/components/FileUploadPanel';

describe('Phase 7 Web Uploads and Payments UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unsupported file types without requesting a pre-signed upload URL', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <FileUploadPanel
        category="resumes"
        title="Resume Uploads (PDF / JPG / PNG <= 5 MB)"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('No files uploaded yet.')).toBeInTheDocument();
    });

    const input = screen.getByLabelText(
      'Resume Uploads (PDF / JPG / PNG <= 5 MB)',
    );
    const badFile = new File(['bad'], 'malware.exe', {
      type: 'application/x-msdownload',
    });
    fireEvent.change(input, { target: { files: [badFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload File' }));

    expect(
      screen.getByText('Only PDF, JPG/JPEG, and PNG files are allowed.'),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('completes pre-signed S3 upload flow for a valid PDF', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload: {
              uploadId: 'upl_1',
              institutionId: 'inst_mit',
              userId: 'stu_1',
              category: 'resumes',
              fileName: 'resume.pdf',
              contentType: 'application/pdf',
              sizeBytes: 1024,
              status: 'PENDING',
              createdAt: '2027-01-10T10:00:00Z',
            },
            presignedPutUrl: 'https://s3.example.com/presigned-put',
            expiresInSeconds: 300,
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload: {
              uploadId: 'upl_1',
              institutionId: 'inst_mit',
              userId: 'stu_1',
              category: 'resumes',
              fileName: 'resume.pdf',
              contentType: 'application/pdf',
              sizeBytes: 1024,
              status: 'COMPLETED',
              createdAt: '2027-01-10T10:00:00Z',
              completedAt: '2027-01-10T10:00:02Z',
            },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <FileUploadPanel
        category="resumes"
        title="Resume Uploads (PDF / JPG / PNG <= 5 MB)"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('No files uploaded yet.')).toBeInTheDocument();
    });

    const input = screen.getByLabelText(
      'Resume Uploads (PDF / JPG / PNG <= 5 MB)',
    );
    const pdf = new File(['%PDF-1.4'], 'resume.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [pdf] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload File' }));

    await waitFor(() => {
      expect(screen.getByText('resume.pdf')).toBeInTheDocument();
      expect(
        screen.getByText('Uploaded resume.pdf securely.'),
      ).toBeInTheDocument();
    });
  });

  it('allows TPO_ADMIN to refund a successful recruiter payment', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                paymentId: 'pay_1',
                institutionId: 'inst_mit',
                driveId: 'drv_1',
                recruiterUserId: 'rec_1',
                amountInr: 5000,
                currency: 'INR',
                status: 'SUCCESSFUL',
                razorpayOrderId: 'order_test_1',
                createdAt: '2027-01-10T10:00:00Z',
                updatedAt: '2027-01-10T10:01:00Z',
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            payment: {
              paymentId: 'pay_1',
              institutionId: 'inst_mit',
              driveId: 'drv_1',
              recruiterUserId: 'rec_1',
              amountInr: 5000,
              currency: 'INR',
              status: 'REFUNDED',
              razorpayOrderId: 'order_test_1',
              refundReason: 'Drive cancelled by TPO',
              createdAt: '2027-01-10T10:00:00Z',
              updatedAt: '2027-01-10T10:02:00Z',
            },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<PaymentsPanel role="TPO_ADMIN" />);

    await waitFor(() => {
      expect(screen.getByText(/SUCCESSFUL/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getAllByDisplayValue('Drive cancelled by TPO').length,
    ).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Refund' }));

    await waitFor(() => {
      expect(screen.getAllByText('REFUNDED').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('allows RECRUITER to initiate Pay Now order and verify payment', async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/proxy/v1/payments' && method === 'GET') {
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }
        if (url === '/api/proxy/v1/drives' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  driveId: 'drv_1',
                  title: 'Acme SDE 2027',
                  companyName: 'Acme Corp',
                  status: 'OPEN',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/proxy/v1/payments/orders' && method === 'POST') {
          return new Response(
            JSON.stringify({
              payment: {
                paymentId: 'pay_new_1',
                institutionId: 'inst_default',
                driveId: 'drv_1',
                driveTitle: 'Acme SDE 2027',
                recruiterUserId: 'rec_1',
                amountInr: 5000,
                currency: 'INR',
                status: 'PENDING',
                razorpayOrderId: 'order_test_99',
                createdAt: '2027-01-10T10:00:00Z',
                updatedAt: '2027-01-10T10:00:00Z',
              },
              razorpayOrder: {
                id: 'order_test_99',
                amount: 500000,
                currency: 'INR',
              },
              keyId: 'rzp_test_key',
            }),
            { status: 201 },
          );
        }
        if (url === '/api/proxy/v1/payments/verify' && method === 'POST') {
          return new Response(
            JSON.stringify({
              payment: {
                paymentId: 'pay_new_1',
                institutionId: 'inst_default',
                driveId: 'drv_1',
                driveTitle: 'Acme SDE 2027',
                recruiterUserId: 'rec_1',
                amountInr: 5000,
                currency: 'INR',
                status: 'SUCCEEDED',
                razorpayOrderId: 'order_test_99',
                razorpayPaymentId: 'pay_rp_99',
                createdAt: '2027-01-10T10:00:00Z',
                updatedAt: '2027-01-10T10:01:00Z',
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

    render(<PaymentsPanel role="RECRUITER" />);

    await waitFor(() => {
      expect(screen.getByText(/Acme SDE 2027 — Acme Corp/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pay Now' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Created Razorpay Test Order order_test_99/i),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('pay_...'), {
      target: { value: 'pay_rp_99' },
    });
    fireEvent.change(screen.getByPlaceholderText('HMAC SHA-256 hex'), {
      target: { value: '0123456789abcdef0123456789abcdef' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify Payment' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Payment verified successfully\./i),
      ).toBeInTheDocument();
    });
  });
});
