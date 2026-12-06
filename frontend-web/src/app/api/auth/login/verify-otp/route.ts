import { NextResponse } from 'next/server';
import { forwardJsonToBackend, setAuthCookies } from '@/lib/bff/cookies';

interface VerifyOtpBackendResponse {
  tokens?: {
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
  };
  user?: Record<string, unknown>;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const { status, data } = await forwardJsonToBackend(
      '/v1/auth/login/verify-otp',
      {
        method: 'POST',
        body,
      },
    );

    if (status !== 200) {
      return NextResponse.json(data, { status });
    }

    const parsed = data as unknown as VerifyOtpBackendResponse;
    if (!parsed.tokens?.accessToken) {
      return NextResponse.json(
        { code: 'BFF_ERROR', message: 'Missing token payload from backend' },
        { status: 502 },
      );
    }

    // Never expose raw Cognito JWTs to browser JS; store them in HttpOnly cookies only.
    const response = NextResponse.json({ user: parsed.user }, { status: 200 });
    setAuthCookies(response, {
      accessToken: parsed.tokens.accessToken,
      refreshToken: parsed.tokens.refreshToken,
      expiresIn: parsed.tokens.expiresIn,
    });
    return response;
  } catch {
    return NextResponse.json(
      { code: 'BFF_ERROR', message: 'Unable to verify login OTP' },
      { status: 500 },
    );
  }
}
