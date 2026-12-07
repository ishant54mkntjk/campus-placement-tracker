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

    await waitFor(() => {
      expect(screen.getByText(/REFUNDED/)).toBeInTheDocument();
    });
  });
});
