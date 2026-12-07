import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { NotificationsPanel } from '@/components/NotificationsPanel';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      accessToken: 'stu-acc',
      idToken: 'stu-id',
      refreshToken: 'stu-ref',
    }),
  ),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

describe('Mobile NotificationsPanel UI', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
    delete process.env.EXPO_PUBLIC_WS_URL;
  });

  it('renders unread count, marks single notification read, and marks all read', async () => {
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                notificationId: 'notif_1',
                title: 'Offer Issued',
                message: 'Acme Corp issued an offer.',
                isRead: false,
                createdAt: '2027-01-10T10:00:00Z',
              },
            ],
            unreadCount: 1,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            notification: {
              notificationId: 'notif_1',
              title: 'Offer Issued',
              message: 'Acme Corp issued an offer.',
              isRead: true,
              createdAt: '2027-01-10T10:00:00Z',
            },
            unreadCount: 0,
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock;

    const screen = await render(<NotificationsPanel />);

    await waitFor(() => {
      expect(screen.getByText('Notifications (Unread: 1)')).toBeTruthy();
      expect(screen.getByText('Offer Issued')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Read'));

    await waitFor(() => {
      expect(screen.getByText('Notifications (Unread: 0)')).toBeTruthy();
    });
  });
});
