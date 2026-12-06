import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const backendDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: backendDir,
  cacheDir: path.join(backendDir, 'node_modules', '.vite'),
  resolve: {
    alias: {
      zod: path.join(backendDir, 'node_modules/zod'),
      'aws-sdk-client-mock': path.join(
        backendDir,
        'node_modules/aws-sdk-client-mock',
      ),
      '@aws-sdk/client-dynamodb': path.join(
        backendDir,
        'node_modules/@aws-sdk/client-dynamodb',
      ),
      '@aws-sdk/lib-dynamodb': path.join(
        backendDir,
        'node_modules/@aws-sdk/lib-dynamodb',
      ),
      '@aws-sdk/client-s3': path.join(
        backendDir,
        'node_modules/@aws-sdk/client-s3',
      ),
      '@aws-sdk/s3-request-presigner': path.join(
        backendDir,
        'node_modules/@aws-sdk/s3-request-presigner',
      ),
      '@aws-sdk/client-cognito-identity-provider': path.join(
        backendDir,
        'node_modules/@aws-sdk/client-cognito-identity-provider',
      ),
      'aws-jwt-verify': path.join(backendDir, 'node_modules/aws-jwt-verify'),
    },
  },
  test: {
    environment: 'node',
    include: ['../tests/backend/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      reportsDirectory: path.join(backendDir, 'coverage'),
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
    },
  },
});
