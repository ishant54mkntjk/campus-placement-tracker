import { NextResponse } from 'next/server';
import {
  clearAuthCookies,
  forwardJsonToBackend,
  readAuthCookies,
  setAuthCookies,
} from '@/lib/bff/cookies';

export async function GET() {
  try {
    const { accessToken, refreshToken } = await readAuthCookies();
    if (!accessToken && !refreshToken) {
      return NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Not authenticated' },
        { status: 401 },
      );
    }

    if (accessToken) {
      const meRes = await forwardJsonToBackend('/v1/auth/me', {
        method: 'GET',
        accessToken,
      });
      if (meRes.status === 200) {
        return NextResponse.json(meRes.data, { status: 200 });
      }
      if (meRes.status !== 401 || !refreshToken) {
        return NextResponse.json(meRes.data, { status: meRes.status });
      }
    }

    if (!refreshToken) {
      return NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Session expired' },
        { status: 401 },
      );
    }

    const refreshRes = await forwardJsonToBackend('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
    });
    const newAccessToken = (
      refreshRes.data.tokens as
        { accessToken?: string; expiresIn?: number } | undefined
    )?.accessToken;
    const expiresIn = (
      refreshRes.data.tokens as { expiresIn?: number } | undefined
    )?.expiresIn;

    if (refreshRes.status !== 200 || !newAccessToken) {
      const unauth = NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Session expired' },
        { status: 401 },
      );
      clearAuthCookies(unauth);
      return unauth;
    }

    const retryMe = await forwardJsonToBackend('/v1/auth/me', {
      method: 'GET',
      accessToken: newAccessToken,
    });
    const finalRes = NextResponse.json(retryMe.data, {
      status: retryMe.status,
    });
    if (retryMe.status === 200) {
      setAuthCookies(finalRes, { accessToken: newAccessToken, expiresIn });
    }
    return finalRes;
  } catch {
    return NextResponse.json(
      { code: 'BFF_ERROR', message: 'Unable to fetch session' },
      { status: 500 },
    );
  }
}
