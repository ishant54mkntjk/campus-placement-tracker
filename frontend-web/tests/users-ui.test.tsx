import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserManagementPanel } from '@/features/users/components/UserManagementPanel';

describe('TPO UserManagementPanel UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists institution users and approves a pending recruiter', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            {
              userId: 'usr_rec_1',
              institutionId: 'inst_default',
              email: 'hr@acme.com',
              fullName: 'Priya HR',
              role: 'RECRUITER',
              accountStatus: 'PENDING_APPROVAL',
              emailVerified: true,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          user: {
            userId: 'usr_rec_1',
            institutionId: 'inst_default',
            email: 'hr@acme.com',
            fullName: 'Priya HR',
            role: 'RECRUITER',
            accountStatus: 'ACTIVE',
            emailVerified: true,
          },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    render(<UserManagementPanel currentAdminId="usr_tpo_1" />);

    await waitFor(() => {
      expect(screen.getByText('Priya HR')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve / Enable' }));

    await waitFor(() => {
      expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/proxy/v1/users/usr_rec_1/status',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
});
