import { NextResponse } from 'next/server';
import {
  clearAuthCookies,
  forwardJsonToBackend,
  readAuthCookies,
  setAuthCookies,
} from '@/lib/bff/cookies';

const EXPIRY_BUFFER_MS = 30_000;

function isJwtExpiredOrMalformed(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return true;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as { exp?: unknown };
    if (typeof payload.exp !== 'number') {
      return false;
    }
    return payload.exp * 1000 <= Date.now() + EXPIRY_BUFFER_MS;
  } catch {
    return true;
  }
}

export async function GET() {
  const { accessToken, refreshToken } = await readAuthCookies();

  if (accessToken && !isJwtExpiredOrMalformed(accessToken)) {
    return NextResponse.json(
      { token: accessToken },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (!refreshToken) {
    return NextResponse.json(
      { code: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const refreshRes = await forwardJsonToBackend('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
    });
    const tokensObj = refreshRes.data.tokens as
      { accessToken?: string; expiresIn?: number } | undefined;
    const nextAccess = tokensObj?.accessToken;

    if (refreshRes.status !== 200 || !nextAccess) {
      const unauth = NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Session expired' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
      clearAuthCookies(unauth);
      return unauth;
    }

    const response = NextResponse.json(
      { token: nextAccess },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
    setAuthCookies(response, {
      accessToken: nextAccess,
      expiresIn: tokensObj?.expiresIn,
    });
    return response;
  } catch {
    return NextResponse.json(
      {
        code: 'UPSTREAM_ERROR',
        message: 'Unable to refresh session for realtime connection',
      },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
