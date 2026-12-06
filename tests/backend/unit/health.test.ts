import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handler } from '../../../backend/src/functions/health/handler.js';

function makeEvent(requestId?: string): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'GET /v1/health',
    rawPath: '/v1/health',
    rawQueryString: '',
    headers: {},
    requestContext: {
      accountId: '000000000000',
      apiId: 'local-api',
      domainName: 'localhost',
      domainPrefix: 'localhost',
      http: {
        method: 'GET',
        path: '/v1/health',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest',
      },
      requestId: requestId ?? '',
      routeKey: 'GET /v1/health',
      stage: 'dev',
      time: '07/Dec/2026:00:00:00 +0000',
      timeEpoch: 1796601600000,
    },
    isBase64Encoded: false,
  };
}

describe('GET /v1/health handler', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 200 with lightweight status and zero infra details', async () => {
    const res = await handler(makeEvent('req-health-123'));
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? '') as Record<string, unknown>;
    expect(body).toMatchObject({
      status: 'ok',
      service: 'campus-placement-tracker-api',
      requestId: 'req-health-123',
    });
    expect(typeof body.timestamp).toBe('string');
    expect(Object.keys(body).sort()).toEqual([
      'requestId',
      'service',
      'status',
      'timestamp',
    ]);
  });

  it('falls back to context awsRequestId or UUID when event requestId is absent', async () => {
    const resFromCtx = await handler(makeEvent(''), {
      awsRequestId: 'ctx-req-456',
    });
    expect(
      (JSON.parse(resFromCtx.body ?? '') as Record<string, unknown>).requestId,
    ).toBe('ctx-req-456');

    const resFromUuid = await handler(makeEvent(''));
    const body = JSON.parse(resFromUuid.body ?? '') as Record<string, unknown>;
    expect(typeof body.requestId).toBe('string');
    expect(String(body.requestId).length).toBeGreaterThan(10);
  });

  it('returns 500 without leaking env error internals if environment is invalid', async () => {
    vi.stubEnv('APP_ENV', 'broken-env');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await handler(makeEvent('req-bad-env'));
    expect(res.statusCode).toBe(500);
    expect(JSON.parse(res.body ?? '')).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      requestId: 'req-bad-env',
    });
    errorSpy.mockRestore();
  });
});
