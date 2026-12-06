import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { parsePublicWebEnv, parseServerWebEnv } from '@/lib/env';

export const ACCESS_COOKIE = 'cpt_access';
export const REFRESH_COOKIE = 'cpt_refresh';

export function buildCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export function getBackendApiBaseUrl(): string {
  const serverEnv = parseServerWebEnv();
  const publicEnv = parsePublicWebEnv();
  const base = serverEnv.API_BASE_URL ?? publicEnv.NEXT_PUBLIC_API_BASE_URL;
  if (!base) {
    throw new Error(
      'API_BASE_URL or NEXT_PUBLIC_API_BASE_URL is not configured',
    );
  }
  return base.replace(/\/+$/, '');
}

export async function forwardJsonToBackend(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    accessToken?: string;
  },
): Promise<{ status: number; data: Record<string, unknown> }> {
  const url = `${getBackendApiBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  const response = await fetch(url, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = { message: 'Unexpected non-JSON backend response' };
  }

  return { status: response.status, data };
}

export function setAuthCookies(
  res: NextResponse,
  tokens: {
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
  },
): void {
  const accessTtl = tokens.expiresIn ?? 3600;
  res.cookies.set(
    ACCESS_COOKIE,
    tokens.accessToken,
    buildCookieOptions(accessTtl),
  );
  if (tokens.refreshToken) {
    res.cookies.set(
      REFRESH_COOKIE,
      tokens.refreshToken,
      buildCookieOptions(30 * 24 * 60 * 60),
    );
  }
}

export function clearAuthCookies(res: NextResponse): void {
  res.cookies.set(ACCESS_COOKIE, '', buildCookieOptions(0));
  res.cookies.set(REFRESH_COOKIE, '', buildCookieOptions(0));
}

export async function readAuthCookies(): Promise<{
  accessToken?: string;
  refreshToken?: string;
}> {
  const store = await cookies();
  return {
    accessToken: store.get(ACCESS_COOKIE)?.value,
    refreshToken: store.get(REFRESH_COOKIE)?.value,
  };
}
