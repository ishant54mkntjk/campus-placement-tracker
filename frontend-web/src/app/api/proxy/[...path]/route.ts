import { NextResponse } from 'next/server';
import {
  clearAuthCookies,
  forwardJsonToBackend,
  readAuthCookies,
  setAuthCookies,
} from '@/lib/bff/cookies';

const ALLOWED_PROXY_PATH_PATTERN =
  /^\/v1\/(users|drives|applications|interviews|offers|uploads|payments|notifications|dashboard|audit)(\/[A-Za-z0-9_.-]+)*$/;

function buildValidatedBackendPath(
  segments: string[] | undefined,
  search: string,
): string | null {
  if (!segments || segments.length === 0) {
    return null;
  }
  const path = `/${segments.join('/')}`;
  if (path.includes('..') || !ALLOWED_PROXY_PATH_PATTERN.test(path)) {
    return null;
  }
  return `${path}${search}`;
}

async function handleProxy(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
) {
  const { path: segments } = await context.params;
  const reqUrl = new URL(request.url);
  const targetPath = buildValidatedBackendPath(segments, reqUrl.search);

  if (!targetPath) {
    return NextResponse.json(
      { code: 'VALIDATION_ERROR', message: 'Unsupported API proxy path' },
      { status: 400 },
    );
  }

  const { accessToken, refreshToken } = await readAuthCookies();
  if (!accessToken && !refreshToken) {
    return NextResponse.json(
      { code: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401 },
    );
  }

  let body: unknown = undefined;
  if (method !== 'GET' && method !== 'DELETE') {
    const rawText = await request.text();
    if (rawText.trim().length > 0) {
      try {
        body = JSON.parse(rawText);
      } catch {
        return NextResponse.json(
          { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' },
          { status: 400 },
        );
      }
    }
  }

  try {
    if (accessToken) {
      const firstTry = await forwardJsonToBackend(targetPath, {
        method,
        body,
        accessToken,
      });
      if (firstTry.status !== 401 || !refreshToken) {
        return NextResponse.json(firstTry.data, { status: firstTry.status });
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
    const tokensObj = refreshRes.data.tokens as
      { accessToken?: string; expiresIn?: number } | undefined;
    const nextAccess = tokensObj?.accessToken;

    if (refreshRes.status !== 200 || !nextAccess) {
      const unauth = NextResponse.json(
        { code: 'UNAUTHORIZED', message: 'Session expired' },
        { status: 401 },
      );
      clearAuthCookies(unauth);
      return unauth;
    }

    const retryRes = await forwardJsonToBackend(targetPath, {
      method,
      body,
      accessToken: nextAccess,
    });
    const response = NextResponse.json(retryRes.data, {
      status: retryRes.status,
    });
    setAuthCookies(response, {
      accessToken: nextAccess,
      expiresIn: tokensObj?.expiresIn,
    });
    return response;
  } catch {
    return NextResponse.json(
      {
        code: 'UPSTREAM_ERROR',
        message: 'Backend service is temporarily unavailable',
      },
      { status: 502 },
    );
  }
}

export function GET(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return handleProxy(req, ctx, 'GET');
}

export function POST(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return handleProxy(req, ctx, 'POST');
}

export function PUT(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return handleProxy(req, ctx, 'PUT');
}

export function PATCH(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return handleProxy(req, ctx, 'PATCH');
}

export function DELETE(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  return handleProxy(req, ctx, 'DELETE');
}
