import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditActivityPanel } from '@/features/audit/components/AuditActivityPanel';

describe('TPO AuditActivityPanel UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders enterprise audit table, supports filtering & refresh, and opens read-only details drawer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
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
            {
              auditId: 'aud_2',
              institutionId: 'inst_mit',
              targetEntityType: 'PAYMENT',
              targetEntityId: 'pay_9',
              actorId: 'tpo_1',
              action: 'PAYMENT_REFUNDED',
              requestId: 'req_2',
              summary: 'Refunded drive payment pay_9',
              createdAt: '2027-01-10T11:00:00Z',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<AuditActivityPanel />);

    expect(
      screen.getByText(
        /Monitor and review important activities across your institution\./i,
      ),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/DRIVE_CREATED/)).toBeInTheDocument();
      expect(
        screen.getByText(/Created placement drive Acme SDE/),
      ).toBeInTheDocument();
      expect(screen.getByText('2 events loaded')).toBeInTheDocument();
    });

    // Filter by Event Action
    fireEvent.change(screen.getByLabelText('Filter by Event Action'), {
      target: { value: 'PAYMENT_REFUNDED' },
    });
    expect(screen.getByText('1 event loaded')).toBeInTheDocument();
    expect(
      screen.queryByText(/Created placement drive Acme SDE/),
    ).not.toBeInTheDocument();

    // Clear Filters restores all loaded records
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('2 events loaded')).toBeInTheDocument();

    // Open Event Details Drawer
    const detailButtons = screen.getAllByRole('button', {
      name: 'View Details',
    });
    fireEvent.click(detailButtons[0]!);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('Audit Event Details')).toBeInTheDocument();
    expect(screen.getByText('aud_1')).toBeInTheDocument();
    expect(screen.getByText('2027-01-10T10:00:00Z')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Refresh triggers another fetch
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
