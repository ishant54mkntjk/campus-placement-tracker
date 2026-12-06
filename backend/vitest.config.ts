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
