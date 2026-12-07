import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import TpoHomeScreen from '../app/(tpo)/index';
import { RoleGate } from '@/components/RoleGate';
import { useAuthStore } from '@/stores/auth-store';

const mockReplace = jest.fn();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () =>
    JSON.stringify({
      accessToken: 'tpo-acc',
      idToken: 'tpo-id',
      refreshToken: 'tpo-ref',
    }),
  ),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

describe('Mobile RoleGate and TPO Recruiter Approval UI', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
  });

  it('redirects mismatched STUDENT away from TPO_ADMIN RoleGate', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      user: {
        userId: 'usr_stu_1',
        institutionId: 'inst_default',
        email: 'asha@campus.edu',
        fullName: 'Asha',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    await render(
      <RoleGate allowedRoles={['TPO_ADMIN']}>
        <Text>Secret Admin Panel</Text>
      </RoleGate>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(student)');
    });
  });

  it('loads pending recruiters and approves on TpoHomeScreen', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      user: {
        userId: 'usr_tpo_1',
        institutionId: 'inst_default',
        email: 'tpo@campus.edu',
        fullName: 'TPO Officer',
        role: 'TPO_ADMIN',
        accountStatus: 'ACTIVE',
        emailVerified: true,
      },
    });

    const fetchMock = jest.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes('/v1/notifications')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [], unreadCount: 0 }),
        } as Response;
      }
      if (url.includes('/v1/drives')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [] }),
        } as Response;
      }
      if (init?.method === 'PATCH' && url.includes('/status')) {
        return {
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
        } as Response;
      }
      return {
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
      } as Response;
    });
    global.fetch = fetchMock;

    const ui = await render(<TpoHomeScreen />);

    await waitFor(() => {
      expect(ui.getByText('Priya HR')).toBeTruthy();
    });

    await fireEvent.press(ui.getByText('Approve'));

    await waitFor(() => {
      expect(ui.queryByText('Approve')).toBeNull();
    });
  });
});
