import { describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { handler } from '../../../backend/src/functions/health/handler.js';
import { createLogger } from '../../../backend/src/shared/logger/logger.js';

describe('security baseline: log redaction and health endpoint hardening', () => {
  it('redacts tokens, OTPs, cookies, signatures, and credentials from logs', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logger = createLogger('info');

    logger.info('auth attempt', {
      email: 'student@campus.edu',
      otp: '123456',
      accessToken: 'eyJhbGciOi...',
      headers: {
        Authorization: 'Bearer secret-jwt',
        Cookie: 'session=abc',
        'x-razorpay-signature': 'sig_123',
      },
      nested: {
        clientSecret: 'super-secret',
        presignedUrl: 'https://s3.amazonaws.com/bucket/key?X-Amz-Signature=xyz',
      },
    });

    const output = String(spy.mock.calls[0]?.[0]);
    expect(output).toContain('student@campus.edu');
    expect(output).not.toContain('123456');
    expect(output).not.toContain('eyJhbGciOi');
    expect(output).not.toContain('secret-jwt');
    expect(output).not.toContain('session=abc');
    expect(output).not.toContain('sig_123');
    expect(output).not.toContain('super-secret');
    expect(output).not.toContain('X-Amz-Signature=xyz');
    expect(output).toContain('[REDACTED]');
    spy.mockRestore();
  });

  it('sets strict security headers and omits infra identifiers on GET /v1/health', async () => {
    const event = {
      version: '2.0',
      routeKey: 'GET /v1/health',
      rawPath: '/v1/health',
      rawQueryString: '',
      headers: {},
      requestContext: {
        requestId: 'sec-req-1',
      },
      isBase64Encoded: false,
    } as unknown as APIGatewayProxyEventV2;

    const res = await handler(event);
    expect(res.headers?.['Cache-Control']).toBe('no-store');
    expect(res.headers?.['X-Content-Type-Options']).toBe('nosniff');
    expect(res.headers?.['X-Frame-Options']).toBe('DENY');
    expect(res.headers?.['Referrer-Policy']).toBe('no-referrer');

    const rawBody = res.body ?? '';
    expect(rawBody).not.toContain('DYNAMODB');
    expect(rawBody).not.toContain('S3_BUCKET');
    expect(rawBody).not.toContain('COGNITO');
    expect(rawBody).not.toContain('ap-south-1');
  });
});
