import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginOtpForm } from '@/features/auth/components/LoginOtpForm';
import { RegisterForm } from '@/features/auth/components/RegisterForm';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe('Web Auth UI components', () => {
  beforeEach(() => {
    pushMock.mockReset();
    vi.restoreAllMocks();
  });

  it('validates and submits RegisterForm without offering TPO_ADMIN self-signup', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 201,
        json: async () => ({
          email: 'asha@campus.edu',
          message: 'Verification OTP sent to your email.',
        }),
      })),
    );

    render(<RegisterForm />);

    const roleSelect = screen.getByLabelText('Role') as HTMLSelectElement;
    const optionValues = Array.from(roleSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(['STUDENT', 'RECRUITER']);

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'asha@campus.edu' },
    });
    fireEvent.change(screen.getByLabelText('Full Name'), {
      target: { value: 'Asha Sharma' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Register with Email OTP' }),
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        '/verify-otp?email=asha%40campus.edu',
      );
    });
  });

  it('completes two-step Email OTP login flow and redirects to role dashboard', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          challengeName: 'EMAIL_OTP',
          session: 'sess-1234567890',
          message: 'Login OTP sent to your email.',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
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
      });
    vi.stubGlobal('fetch', fetchMock);

    render(<LoginOtpForm />);

    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'asha@campus.edu' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Email OTP' }));

    await waitFor(() => {
      expect(
        screen.getByLabelText('One-Time Password (OTP)'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Resend Login OTP' }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('One-Time Password (OTP)'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Sign In' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/student');
    });
  });

  it('offers one-click Resend Verification Code & Verify Email recovery when an existing unverified user tries to sign in', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({
          code: 'FORBIDDEN',
          message: 'Please confirm your email verification code first',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          message:
            'If an unconfirmed account exists, a new verification code has been sent.',
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    render(<LoginOtpForm />);

    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'unverified@campus.edu' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Email OTP' }));

    await waitFor(() => {
      expect(
        screen.getByText('Please confirm your email verification code first'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', {
          name: 'Resend Verification Code & Verify Email',
        }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Resend Verification Code & Verify Email',
      }),
    );

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        '/verify-otp?email=unverified%40campus.edu',
      );
    });
  });
});
