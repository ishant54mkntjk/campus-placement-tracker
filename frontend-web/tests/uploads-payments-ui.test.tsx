import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsPanel } from '@/features/payments/components/PaymentsPanel';
import {
  computePaymentSummary,
  getCompanyInitials,
  shortenReference,
} from '@/features/payments/utils';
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

  it('downloads a completed PDF via presigned URL with filename and retries expired URLs', async () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:https://app.test/pdf-1');
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const completedItem = {
      uploadId: 'upl_dl_1',
      institutionId: 'inst_default',
      userId: 'rec_1',
      category: 'offers',
      fileName: 'offer_letter.pdf',
      contentType: 'application/pdf',
      sizeBytes: 2048,
      status: 'COMPLETED',
      createdAt: '2027-01-10T10:00:00Z',
    };

    const fetchMock = vi
      .fn()
      // Initial list
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [completedItem] }), {
          status: 200,
        }),
      )
      // First download intent -> returns expired URL
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uploadId: 'upl_dl_1',
            fileName: 'offer_letter.pdf',
            contentType: 'application/pdf',
            downloadUrl: 'https://s3.example.com/expired-url',
            expiresInSeconds: 300,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      // S3 returns 403 for expired presigned URL
      .mockResolvedValueOnce(new Response('Expired', { status: 403 }))
      // Retry: fresh presigned URL
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uploadId: 'upl_dl_1',
            fileName: 'offer_letter.pdf',
            contentType: 'application/pdf',
            downloadUrl: 'https://s3.example.com/fresh-url',
            expiresInSeconds: 300,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      // S3 returns actual PDF bytes
      .mockResolvedValueOnce(
        new Response(
          new Blob(['%PDF-1.4\n%test'], { type: 'application/pdf' }),
          {
            status: 200,
            headers: { 'content-type': 'application/pdf' },
          },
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
      expect(screen.getByText('offer_letter.pdf')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));

    await waitFor(() => {
      expect(
        screen.getByText('Downloaded offer_letter.pdf.'),
      ).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      '/api/proxy/v1/uploads/upl_dl_1/download',
    );
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'https://s3.example.com/expired-url',
    );
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      '/api/proxy/v1/uploads/upl_dl_1/download',
    );
    expect(fetchMock.mock.calls[4]?.[0]).toBe(
      'https://s3.example.com/fresh-url',
    );
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('shows clear errors for invalid download response, unauthorized access, and S3 download failure', async () => {
    const completedItem = {
      uploadId: 'upl_dl_err',
      institutionId: 'inst_default',
      userId: 'rec_1',
      category: 'offers',
      fileName: 'offer_err.pdf',
      contentType: 'application/pdf',
      sizeBytes: 2048,
      status: 'COMPLETED',
      createdAt: '2027-01-10T10:00:00Z',
    };

    const fetchMock = vi
      .fn()
      // Initial list
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [completedItem] }), {
          status: 200,
        }),
      )
      // 1. Invalid response (missing downloadUrl)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ uploadId: 'upl_dl_err', fileName: 'offer_err.pdf' }),
          { status: 200 },
        ),
      )
      // 2. Unauthorized access (403)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'FORBIDDEN',
            message: 'Recruiter is not assigned to this drive',
          }),
          { status: 403 },
        ),
      )
      // 3. S3 download failure (500)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uploadId: 'upl_dl_err',
            fileName: 'offer_err.pdf',
            contentType: 'application/pdf',
            downloadUrl: 'https://s3.example.com/failing-url',
            expiresInSeconds: 300,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <FileUploadPanel
        category="offers"
        title="Offer Letters (PDF / JPG / PNG <= 5 MB)"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('offer_err.pdf')).toBeInTheDocument();
    });

    // 1. Invalid response
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Download URL is missing from the server response.',
      );
    });

    // 2. Unauthorized access
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Recruiter is not assigned to this drive',
      );
    });

    // 3. S3 failure
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Unable to download file (HTTP 500).',
      );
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
      expect(screen.getByText('Acme SDE 2027')).toBeInTheDocument();
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });
    expect(screen.queryByPlaceholderText('HMAC SHA-256 hex')).toBeNull();
    expect(
      screen.getByRole('button', { name: /Test Payment Instructions/i }),
    ).toHaveAttribute('aria-expanded', 'false');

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

  it('computes payment summary accurately excluding refunded payments from total paid', () => {
    const summary = computePaymentSummary([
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
        status: 'SUCCESSFUL',
        razorpayOrderId: 'order_2',
        createdAt: '2027-01-11T10:00:00Z',
        updatedAt: '2027-01-11T10:01:00Z',
      },
      {
        paymentId: 'p3',
        institutionId: 'inst_1',
        driveId: 'd3',
        recruiterUserId: 'r1',
        amountInr: 5000,
        currency: 'INR',
        status: 'REFUNDED',
        razorpayOrderId: 'order_3',
        createdAt: '2027-01-12T10:00:00Z',
        updatedAt: '2027-01-12T10:05:00Z',
      },
      {
        paymentId: 'p4',
        institutionId: 'inst_1',
        driveId: 'd4',
        recruiterUserId: 'r1',
        amountInr: 5000,
        currency: 'INR',
        status: 'PENDING',
        razorpayOrderId: 'order_4',
        createdAt: '2027-01-13T10:00:00Z',
        updatedAt: '2027-01-13T10:00:00Z',
      },
      {
        paymentId: 'p5',
        institutionId: 'inst_1',
        driveId: 'd5',
        recruiterUserId: 'r1',
        amountInr: 5000,
        currency: 'INR',
        status: 'FAILED',
        razorpayOrderId: 'order_5',
        createdAt: '2027-01-14T10:00:00Z',
        updatedAt: '2027-01-14T10:01:00Z',
      },
    ]);

    expect(summary).toEqual({
      totalPaidInr: 10000,
      refundedInr: 5000,
      succeededCount: 2,
      pendingCount: 1,
      failedCount: 1,
      refundedCount: 1,
      totalCount: 5,
    });
    expect(getCompanyInitials('Acme Technologies')).toBe('AT');
    expect(shortenReference('order_1234567890abcdef')).toBe('order_12…abcdef');
  });

  it('renders status-specific drive actions, filters transactions, opens details drawer, and confirms pending cancel', async () => {
    let cancelledPending = false;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/proxy/v1/drives' && method === 'GET') {
          return new Response(
            JSON.stringify({
              items: [
                {
                  driveId: 'drv_unpaid',
                  title: 'Alpha Backend',
                  companyName: 'Alpha Systems',
                  participationFeeInr: 5000,
                  status: 'OPEN',
                },
                {
                  driveId: 'drv_failed',
                  title: 'Beta Frontend',
                  companyName: 'Beta Labs',
                  participationFeeInr: 5000,
                  status: 'OPEN',
                },
                {
                  driveId: 'drv_pending',
                  title: 'Gamma Cloud',
                  companyName: 'Gamma Inc',
                  participationFeeInr: 5000,
                  status: 'OPEN',
                },
                {
                  driveId: 'drv_paid',
                  title: 'Delta Data',
                  companyName: 'Delta AI',
                  participationFeeInr: 5000,
                  status: 'OPEN',
                },
                {
                  driveId: 'drv_refunded',
                  title: 'Epsilon Core',
                  companyName: 'Epsilon Tech',
                  participationFeeInr: 5000,
                  status: 'CANCELLED',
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
                  paymentId: 'pay_failed',
                  institutionId: 'inst_default',
                  driveId: 'drv_failed',
                  driveTitle: 'Beta Frontend',
                  recruiterUserId: 'rec_1',
                  amountInr: 5000,
                  currency: 'INR',
                  status: 'FAILED',
                  razorpayOrderId: 'order_failed_1234567890',
                  failureReason: 'Card declined by issuer',
                  createdAt: '2027-01-10T10:00:00Z',
                  updatedAt: '2027-01-10T10:01:00Z',
                },
                {
                  paymentId: 'pay_pending',
                  institutionId: 'inst_default',
                  driveId: 'drv_pending',
                  driveTitle: 'Gamma Cloud',
                  recruiterUserId: 'rec_1',
                  amountInr: 5000,
                  currency: 'INR',
                  status: cancelledPending ? 'FAILED' : 'PENDING',
                  razorpayOrderId: 'order_pending_1234567890',
                  createdAt: '2027-01-11T10:00:00Z',
                  updatedAt: '2027-01-11T10:00:00Z',
                },
                {
                  paymentId: 'pay_paid',
                  institutionId: 'inst_default',
                  driveId: 'drv_paid',
                  driveTitle: 'Delta Data',
                  recruiterUserId: 'rec_1',
                  amountInr: 5000,
                  currency: 'INR',
                  status: 'SUCCEEDED',
                  razorpayOrderId: 'order_paid_1234567890',
                  razorpayPaymentId: 'pay_rp_paid_1234567890',
                  createdAt: '2027-01-12T10:00:00Z',
                  updatedAt: '2027-01-12T10:02:00Z',
                },
                {
                  paymentId: 'pay_refunded',
                  institutionId: 'inst_default',
                  driveId: 'drv_refunded',
                  driveTitle: 'Epsilon Core',
                  recruiterUserId: 'rec_1',
                  amountInr: 5000,
                  currency: 'INR',
                  status: 'REFUNDED',
                  razorpayOrderId: 'order_ref_1234567890',
                  razorpayPaymentId: 'pay_rp_ref_1234567890',
                  refundId: 'rfnd_test_998877',
                  refundReason: 'Drive cancelled by TPO',
                  createdAt: '2027-01-13T10:00:00Z',
                  updatedAt: '2027-01-13T10:05:00Z',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/proxy/v1/payments/fail' && method === 'POST') {
          cancelledPending = true;
          return new Response(
            JSON.stringify({
              payment: {
                paymentId: 'pay_pending',
                institutionId: 'inst_default',
                driveId: 'drv_pending',
                driveTitle: 'Gamma Cloud',
                recruiterUserId: 'rec_1',
                amountInr: 5000,
                currency: 'INR',
                status: 'FAILED',
                razorpayOrderId: 'order_pending_1234567890',
                failureReason: 'Cancelled abandoned pending checkout',
                createdAt: '2027-01-11T10:00:00Z',
                updatedAt: '2027-01-11T10:05:00Z',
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
      expect(screen.getByText('Alpha Backend')).toBeInTheDocument();
    });

    // Status-specific drive actions
    expect(screen.getByRole('button', { name: 'Pay Now' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Retry Payment' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Cancel Pending Order' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Payment Verified')).toBeInTheDocument();
    expect(screen.getByText('Refund Completed')).toBeInTheDocument();

    // Collapsed instructions expand on click
    const instrBtn = screen.getByRole('button', {
      name: /Test Payment Instructions/i,
    });
    expect(instrBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(instrBtn);
    expect(instrBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/4100 2800 0000 1007/)).toBeInTheDocument();

    // Filter transactions by search & status
    fireEvent.change(screen.getByLabelText('Search transactions'), {
      target: { value: 'order_ref_1234567890' },
    });
    expect(
      screen.getAllByRole('button', { name: 'View Details' }),
    ).toHaveLength(1);

    // Open transaction details drawer
    fireEvent.click(screen.getByRole('button', { name: 'View Details' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('order_ref_1234567890')).toBeInTheDocument();
    expect(screen.getByText('rfnd_test_998877')).toBeInTheDocument();
    expect(screen.getByText('Drive cancelled by TPO')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Close transaction details' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    // Clear filters
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(
      screen.getAllByRole('button', { name: 'View Details' }),
    ).toHaveLength(4);

    // Cancel pending order confirmation dialog
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel Pending Order' }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() => {
      expect(
        screen.getByText(/Pending order order_pending_1234567890 cancelled/i),
      ).toBeInTheDocument();
    });
  });
});
