import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsPanel } from '@/features/payments/components/PaymentsPanel';
import {
  FileUploadPanel,
  normalizeUploadFilename,
} from '@/features/uploads/components/FileUploadPanel';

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

  it('normalizes filenames with spaces, parentheses, special characters, and long names while rejecting empty bases', async () => {
    expect(
      normalizeUploadFilename('Ishant Yadav Resume (4).pdf', 'application/pdf'),
    ).toBe('Ishant_Yadav_Resume_4.pdf');
    expect(
      normalizeUploadFilename(
        'Offer@Letter#2027!(Final).PDF',
        'application/pdf',
      ),
    ).toBe('OfferLetter2027Final.pdf');
    expect(normalizeUploadFilename('photo (1).jpeg', 'image/jpeg')).toBe(
      'photo_1.jpeg',
    );
    expect(normalizeUploadFilename('badge.png', 'image/png')).toBe('badge.png');
    expect(normalizeUploadFilename('()@.pdf', 'application/pdf')).toBeNull();

    const longName = `${'a'.repeat(150)} (1).pdf`;
    const normalizedLong = normalizeUploadFilename(longName, 'application/pdf');
    expect(normalizedLong).not.toBeNull();
    expect(normalizedLong!.length).toBeLessThanOrEqual(120);
    expect(normalizedLong!.endsWith('.pdf')).toBe(true);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload: {
              uploadId: 'upl_norm_1',
              institutionId: 'inst_default',
              userId: 'rec_1',
              category: 'offers',
              fileName: 'Ishant_Yadav_Resume_4.pdf',
              contentType: 'application/pdf',
              sizeBytes: 8,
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
              uploadId: 'upl_norm_1',
              institutionId: 'inst_default',
              userId: 'rec_1',
              category: 'offers',
              fileName: 'Ishant_Yadav_Resume_4.pdf',
              contentType: 'application/pdf',
              sizeBytes: 8,
              status: 'COMPLETED',
              createdAt: '2027-01-10T10:00:00Z',
            },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <FileUploadPanel
        category="offers"
        title="Offer Letters (PDF / JPG / PNG <= 5 MB)"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('No files uploaded yet.')).toBeInTheDocument();
    });

    const input = screen.getByLabelText(
      'Offer Letters (PDF / JPG / PNG <= 5 MB)',
    );
    const resumeFile = new File(['%PDF-1.4'], 'Ishant Yadav Resume (4).pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [resumeFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload File' }));

    await waitFor(() => {
      expect(
        screen.getByText('Uploaded Ishant_Yadav_Resume_4.pdf securely.'),
      ).toBeInTheDocument();
    });

    const intentCall = fetchMock.mock.calls[1];
    expect(intentCall?.[0]).toBe('/api/proxy/v1/uploads/intent');
    expect(
      JSON.parse(String((intentCall?.[1] as RequestInit).body)),
    ).toMatchObject({
      category: 'offers',
      fileName: 'Ishant_Yadav_Resume_4.pdf',
    });

    // Rejects filename with only unsupported characters without calling API
    const invalidNameFile = new File(['%PDF-1.4'], '()@.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(input, { target: { files: [invalidNameFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload File' }));
    expect(
      screen.getByText(/Filename is empty or contains only unsupported/i),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(4);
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

  it('allows RECRUITER to initiate Pay Now Checkout (card-first, UPI hidden), auto-verify signature, and handle dismissal', async () => {
    let verifyCalled = false;
    let failCalled = false;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/proxy/v1/payments' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: verifyCalled
                ? [
                    {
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
                  ]
                : [],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/proxy/v1/drives' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  driveId: 'drv_1',
                  title: 'Acme SDE 2027',
                  companyName: 'Acme Corp',
                  participationFeeInr: 5000,
                  status: 'OPEN',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/proxy/v1/payments/orders' && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            driveId: string;
            amountInr?: number;
          };
          expect(body).toEqual({ driveId: 'drv_1', amountInr: 5000 });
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
              keyId: 'rzp_test_U9764ILTtgGc27',
            }),
            { status: 201 },
          );
        }
        if (url === '/api/proxy/v1/payments/verify' && method === 'POST') {
          verifyCalled = true;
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
        if (url === '/api/proxy/v1/payments/fail' && method === 'POST') {
          failCalled = true;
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
                status: 'FAILED',
                razorpayOrderId: 'order_test_99',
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

    const captured: {
      current: {
        amount: number;
        config?: { display?: { hide?: Array<{ method: string }> } };
        handler: (resp: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => void;
      } | null;
    } = { current: null };

    class MockRazorpay {
      constructor(opts: typeof captured.current) {
        captured.current = opts;
      }
      on() {}
      open() {
        captured.current?.handler({
          razorpay_payment_id: 'pay_rp_99',
          razorpay_order_id: 'order_test_99',
          razorpay_signature: 'sig_valid_hex_123456',
        });
      }
    }
    window.Razorpay = MockRazorpay as unknown as typeof window.Razorpay;

    render(<PaymentsPanel role="RECRUITER" />);

    await waitFor(() => {
      expect(screen.getByText(/Acme SDE 2027 — Acme Corp/)).toBeInTheDocument();
    });
    expect(screen.queryByPlaceholderText('HMAC SHA-256 hex')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Pay Now' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Payment verified successfully\./i),
      ).toBeInTheDocument();
    });
    expect(captured.current?.amount).toBe(500000);
    expect(captured.current?.config?.display?.hide).toEqual([
      { method: 'upi' },
    ]);
    expect(verifyCalled).toBe(true);
    expect(failCalled).toBe(false);
    delete window.Razorpay;
  });
});
