import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const backendDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(backendDir, '..');

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: {
      zod: path.join(backendDir, 'node_modules/zod'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/backend/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      reportsDirectory: path.join(backendDir, 'coverage'),
      include: ['backend/src/**/*.ts'],
      exclude: ['backend/src/**/*.d.ts'],
    },
  },
});
