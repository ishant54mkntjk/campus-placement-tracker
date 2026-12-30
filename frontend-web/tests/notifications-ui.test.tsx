import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';

describe('Web NotificationBell & Real-time Updates UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays unread count, opens list, marks single read, and marks all read', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                notificationId: 'notif_1',
                institutionId: 'inst_mit',
                userId: 'stu_1',
                title: 'Shortlisted',
                message: 'You were shortlisted for Acme SDE.',
                isRead: false,
                createdAt: '2027-01-10T10:00:00Z',
              },
              {
                notificationId: 'notif_2',
                institutionId: 'inst_mit',
                userId: 'stu_1',
                title: 'Interview Scheduled',
                message: 'Round 1 at 10 AM.',
                isRead: false,
                createdAt: '2027-01-10T11:00:00Z',
              },
            ],
            unreadCount: 2,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            notification: {
              notificationId: 'notif_1',
              institutionId: 'inst_mit',
              userId: 'stu_1',
              title: 'Shortlisted',
              message: 'You were shortlisted for Acme SDE.',
              isRead: true,
              createdAt: '2027-01-10T10:00:00Z',
            },
            unreadCount: 1,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ clearedCount: 1, unreadCount: 0 }), {
          status: 200,
        }),
      );

    vi.stubGlobal('fetch', fetchMock);

    render(<NotificationBell />);

    await waitFor(() => {
      expect(screen.getByTestId('notif-unread-badge')).toHaveTextContent('2');
    });

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));
    expect(screen.getByText('Shortlisted')).toBeInTheDocument();

    const markButtons = screen.getAllByRole('button', { name: 'Mark read' });
    fireEvent.click(markButtons[0]!);

    await waitFor(() => {
      expect(screen.getByTestId('notif-unread-badge')).toHaveTextContent('1');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));

    await waitFor(() => {
      expect(
        screen.queryByTestId('notif-unread-badge'),
      ).not.toBeInTheDocument();
    });
  });

  it('authenticates WebSocket via /api/auth/ws-token, appends /dev?token=..., and stops on policy close', async () => {
    const wsInstances: Array<{
      url: string;
      onopen: (() => void) | null;
      onmessage: ((e: { data: string }) => void) | null;
      onerror: (() => void) | null;
      onclose: ((e: { code: number }) => void) | null;
      close: ReturnType<typeof vi.fn>;
      readyState: number;
    }> = [];

    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      url: string;
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      close = vi.fn();
      readyState = 1;

      constructor(url: string) {
        this.url = url;
        wsInstances.push(this);
      }
    }

    vi.stubGlobal('WebSocket', MockWebSocket);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [], unreadCount: 0 }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ token: 'jwt-ws-token' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                notificationId: 'notif_ws',
                institutionId: 'inst_mit',
                userId: 'stu_1',
                title: 'Interview Rescheduled',
                message: 'Round 1 moved.',
                isRead: false,
                createdAt: '2027-01-10T12:00:00Z',
              },
            ],
            unreadCount: 1,
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <NotificationBell wsUrl="wss://6ynfa36kbe.execute-api.ap-south-1.amazonaws.com" />,
    );

    await waitFor(() => {
      expect(wsInstances).toHaveLength(1);
    });
    expect(wsInstances[0]!.url).toBe(
      'wss://6ynfa36kbe.execute-api.ap-south-1.amazonaws.com/dev?token=jwt-ws-token',
    );

    wsInstances[0]!.onmessage?.({
      data: JSON.stringify({ type: 'NOTIFICATION_CREATED' }),
    });

    await waitFor(() => {
      expect(screen.getByTestId('notif-unread-badge')).toHaveTextContent('1');
    });

    // Policy/auth close (1008) must not trigger reconnect loop.
    wsInstances[0]!.onclose?.({ code: 1008 });
    expect(wsInstances).toHaveLength(1);
  });
});
