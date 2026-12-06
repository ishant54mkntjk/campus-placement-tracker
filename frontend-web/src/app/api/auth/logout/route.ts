import { NextResponse } from 'next/server';
import {
  clearAuthCookies,
  forwardJsonToBackend,
  readAuthCookies,
} from '@/lib/bff/cookies';

export async function POST() {
  try {
    const { accessToken, refreshToken } = await readAuthCookies();
    if (accessToken) {
      await forwardJsonToBackend('/v1/auth/logout', {
        method: 'POST',
        accessToken,
        body: refreshToken ? { refreshToken } : {},
      });
    }

    const response = NextResponse.json(
      { message: 'Signed out successfully.' },
      { status: 200 },
    );
    clearAuthCookies(response);
    return response;
  } catch {
    const response = NextResponse.json(
      { message: 'Signed out locally.' },
      { status: 200 },
    );
    clearAuthCookies(response);
    return response;
  }
}
