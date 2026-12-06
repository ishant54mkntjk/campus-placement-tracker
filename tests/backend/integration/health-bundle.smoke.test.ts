import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import { describe, expect, it } from 'vitest';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..', '..');
const bundlePath = path.join(
  repoRoot,
  'backend',
  'dist',
  'functions',
  'health',
  'index.mjs',
);

interface BuiltHandlerModule {
  handler: (
    event: APIGatewayProxyEventV2,
  ) => Promise<APIGatewayProxyStructuredResultV2>;
}

describe('compiled Lambda bundle smoke test (esbuild -> Node 22 ESM)', () => {
  it('loads dist/functions/health/index.mjs and executes index.handler', async () => {
    expect(fs.existsSync(bundlePath)).toBe(true);

    const built = (await import(
      pathToFileURL(bundlePath).href
    )) as BuiltHandlerModule;
    expect(typeof built.handler).toBe('function');

    const event = {
      version: '2.0',
      routeKey: 'GET /v1/health',
      rawPath: '/v1/health',
      rawQueryString: '',
      headers: {},
      requestContext: {
        requestId: 'smoke-bundle-req-1',
      },
      isBase64Encoded: false,
    } as unknown as APIGatewayProxyEventV2;

    const result = await built.handler(event);
    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body ?? '') as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('campus-placement-tracker-api');
    expect(body.requestId).toBe('smoke-bundle-req-1');
  });
});
