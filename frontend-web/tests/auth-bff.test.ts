// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as logoutRoute } from '@/app/api/auth/logout/route';
import { POST as verifyOtpRoute } from '@/app/api/auth/login/verify-otp/route';
import { GET as meRoute } from '@/app/api/auth/me/route';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/bff/cookies';

const cookieStoreMock = {
  get: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => cookieStoreMock),
}));

describe('Web BFF Auth Route Handlers (HttpOnly cookie session)', () => {
  beforeEach(() => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.com');
    cookieStoreMock.get.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('stores tokens in HttpOnly SameSite=Lax cookies and never returns tokens in body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 200,
        json: async () => ({
          tokens: {
            accessToken: 'jwt-access-secret',
            refreshToken: 'jwt-refresh-secret',
            expiresIn: 3600,
          },
          user: {
            userId: 'usr_1',
            email: 'asha@campus.edu',
            role: 'STUDENT',
          },
        }),
      })),
    );

    const req = new Request('http://localhost:3000/api/auth/login/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        email: 'asha@campus.edu',
        session: 'sess-1234567890',
        otpCode: '123456',
      }),
    });

    const res = await verifyOtpRoute(req);
    expect(res.status).toBe(200);

    const json = (await res.json()) as Record<string, unknown>;
    expect(json.user).toEqual({
      userId: 'usr_1',
      email: 'asha@campus.edu',
      role: 'STUDENT',
    });
    expect(json.tokens).toBeUndefined();

    const accessCookie = res.cookies.get(ACCESS_COOKIE);
    const refreshCookie = res.cookies.get(REFRESH_COOKIE);
    expect(accessCookie?.value).toBe('jwt-access-secret');
    expect(accessCookie?.httpOnly).toBe(true);
    expect(accessCookie?.sameSite).toBe('lax');
    expect(refreshCookie?.value).toBe('jwt-refresh-secret');
    expect(refreshCookie?.httpOnly).toBe(true);
  });

  it('rejects /api/auth/me with 401 when cookies are absent and forwards Bearer when present', async () => {
    cookieStoreMock.get.mockReturnValue(undefined);
    const unauthRes = await meRoute();
    expect(unauthRes.status).toBe(401);

    cookieStoreMock.get.mockImplementation((name: string) =>
      name === ACCESS_COOKIE ? { value: 'cookie-access-jwt' } : undefined,
    );
    const fetchSpy = vi.fn(async () => ({
      status: 200,
      json: async () => ({ user: { userId: 'usr_1', role: 'STUDENT' } }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    const okRes = await meRoute();
    expect(okRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.example.com/v1/auth/me',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer cookie-access-jwt',
        }),
      }),
    );
  });

  it('clears HttpOnly cookies on /api/auth/logout', async () => {
    cookieStoreMock.get.mockImplementation((name: string) =>
      name === ACCESS_COOKIE ? { value: 'cookie-access-jwt' } : undefined,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 200,
        json: async () => ({ message: 'Signed out' }),
      })),
    );

    const res = await logoutRoute();
    expect(res.status).toBe(200);
    expect(res.cookies.get(ACCESS_COOKIE)?.value).toBe('');
    expect(res.cookies.get(ACCESS_COOKIE)?.maxAge).toBe(0);
    expect(res.cookies.get(REFRESH_COOKIE)?.value).toBe('');
    expect(res.cookies.get(REFRESH_COOKIE)?.maxAge).toBe(0);
  });
});
