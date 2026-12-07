import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditActivityPanel } from '@/features/audit/components/AuditActivityPanel';

describe('TPO AuditActivityPanel UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads and renders institution audit activity entries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                auditId: 'aud_1',
                institutionId: 'inst_mit',
                targetEntityType: 'DRIVE',
                targetEntityId: 'drv_1',
                actorId: 'tpo_1',
                action: 'DRIVE_CREATED',
                requestId: 'req_1',
                summary: 'Created placement drive Acme SDE',
                createdAt: '2027-01-10T10:00:00Z',
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    render(<AuditActivityPanel />);

    await waitFor(() => {
      expect(screen.getByText(/DRIVE_CREATED/)).toBeInTheDocument();
      expect(
        screen.getByText(/Created placement drive Acme SDE/),
      ).toBeInTheDocument();
    });
  });
});
