import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import LoginScreen from '../app/(auth)/login';
import RegisterScreen from '../app/(auth)/register';
import {
  clearMobileSessionTokens,
  loadMobileSessionTokens,
  saveMobileSessionTokens,
} from '@/services/secure-session';

const mockReplace = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, val: string) => {
      store.set(key, val);
    }),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  Link: ({ children }: { children: unknown }) => children,
}));

describe('Mobile SecureStore session and Auth screens', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    mockPush.mockReset();
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.com';
  });

  it('persists and clears tokens exclusively via Expo SecureStore', async () => {
    await saveMobileSessionTokens({
      accessToken: 'acc-1',
      idToken: 'id-1',
      refreshToken: 'ref-1',
    });
    expect(SecureStore.setItemAsync).toHaveBeenCalled();

    const loaded = await loadMobileSessionTokens();
    expect(loaded).toEqual({
      accessToken: 'acc-1',
      idToken: 'id-1',
      refreshToken: 'ref-1',
    });

    await clearMobileSessionTokens();
    expect(await loadMobileSessionTokens()).toBeNull();
  });

  it('completes Email OTP login flow and navigates to student route', async () => {
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          challengeName: 'EMAIL_OTP',
          session: 'sess-mobile-123456',
          message: 'OTP sent',
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          tokens: {
            accessToken: 'mob-acc',
            idToken: 'mob-id',
            refreshToken: 'mob-ref',
          },
          user: {
            userId: 'usr_1',
            institutionId: 'inst_default',
            email: 'asha@campus.edu',
            fullName: 'Asha',
            role: 'STUDENT',
            accountStatus: 'ACTIVE',
            emailVerified: true,
          },
        }),
      } as Response);
    global.fetch = fetchMock;

    const ui = await render(<LoginScreen />);
    await fireEvent.changeText(
      ui.getByLabelText('Email Address'),
      'asha@campus.edu',
    );
    await fireEvent.press(ui.getByText('Send Email OTP'));

    await waitFor(() => {
      expect(ui.getByLabelText('OTP Code')).toBeTruthy();
    });

    await fireEvent.changeText(ui.getByLabelText('OTP Code'), '123456');
    await fireEvent.press(ui.getByText('Verify & Sign In'));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(student)');
    });
  });

  it('renders RegisterScreen with Student and Recruiter options only (no TPO_ADMIN)', async () => {
    const ui = await render(<RegisterScreen />);
    expect(ui.getByText('Student')).toBeTruthy();
    expect(ui.getByText('Recruiter')).toBeTruthy();
    expect(ui.queryByText('TPO_ADMIN')).toBeNull();
  });

  it('offers Resend Verification Code & Verify Email recovery on LoginScreen for unverified users', async () => {
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({
          code: 'FORBIDDEN',
          message: 'Please confirm your email verification code first',
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          message:
            'If an unconfirmed account exists, a new verification code has been sent.',
        }),
      } as Response);
    global.fetch = fetchMock;

    const ui = await render(<LoginScreen />);
    await fireEvent.changeText(
      ui.getByLabelText('Email Address'),
      'unverified@campus.edu',
    );
    await fireEvent.press(ui.getByText('Send Email OTP'));

    await waitFor(() => {
      expect(
        ui.getByText('Resend Verification Code & Verify Email'),
      ).toBeTruthy();
    });

    await fireEvent.press(
      ui.getByText('Resend Verification Code & Verify Email'),
    );

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(auth)/verify-otp',
        params: { email: 'unverified@campus.edu' },
      });
    });
  });
});
