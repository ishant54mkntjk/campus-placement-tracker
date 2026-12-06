// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GET as proxyGet,
  PATCH as proxyPatch,
} from '@/app/api/proxy/[...path]/route';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/bff/cookies';

const cookieStoreMock = {
  get: vi.fn(),
};

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => cookieStoreMock),
}));

describe('Web BFF /api/proxy/[...path] security & refresh', () => {
  beforeEach(() => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.com');
    cookieStoreMock.get.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('blocks path traversal and non-allowlisted backend routes with 400', async () => {
    cookieStoreMock.get.mockReturnValue({ value: 'acc-1' });

    const badRes1 = await proxyGet(
      new Request('http://localhost:3000/api/proxy/v1/auth/me'),
      { params: Promise.resolve({ path: ['v1', 'auth', 'me'] }) },
    );
    expect(badRes1.status).toBe(400);

    const badRes2 = await proxyGet(
      new Request('http://localhost:3000/api/proxy/v1/users/..'),
      { params: Promise.resolve({ path: ['v1', 'users', '..'] }) },
    );
    expect(badRes2.status).toBe(400);
  });

  it('rejects unauthenticated requests with 401 and forwards Bearer + refreshes on 401', async () => {
    cookieStoreMock.get.mockReturnValue(undefined);
    const unauth = await proxyGet(
      new Request('http://localhost:3000/api/proxy/v1/users'),
      { params: Promise.resolve({ path: ['v1', 'users'] }) },
    );
    expect(unauth.status).toBe(401);

    cookieStoreMock.get.mockImplementation((name: string) => {
      if (name === ACCESS_COOKIE) return { value: 'expired-acc' };
      if (name === REFRESH_COOKIE) return { value: 'valid-refresh' };
      return undefined;
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 401,
        json: async () => ({ code: 'UNAUTHORIZED' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: async () => ({
          tokens: { accessToken: 'fresh-acc', expiresIn: 3600 },
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: async () => ({ user: { userId: 'usr_1', fullName: 'Asha' } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const okRes = await proxyPatch(
      new Request('http://localhost:3000/api/proxy/v1/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: 'Asha' }),
      }),
      { params: Promise.resolve({ path: ['v1', 'users', 'me'] }) },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.cookies.get(ACCESS_COOKIE)?.value).toBe('fresh-acc');
  });
});
