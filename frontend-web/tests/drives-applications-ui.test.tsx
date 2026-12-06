import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecruiterDrivesPanel } from '@/features/drives/components/RecruiterDrivesPanel';
import { StudentDrivesPanel } from '@/features/drives/components/StudentDrivesPanel';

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
});
