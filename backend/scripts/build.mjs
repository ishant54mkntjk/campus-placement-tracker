import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(scriptsDir, '..');
const functionsDir = path.join(backendDir, 'src', 'functions');
const distFunctionsDir = path.join(backendDir, 'dist', 'functions');

async function discoverHandlers() {
  const entries = await fs.readdir(functionsDir, { withFileTypes: true });
  const handlers = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const handlerPath = path.join(functionsDir, entry.name, 'handler.ts');
    try {
      await fs.access(handlerPath);
      handlers.push({ name: entry.name, entryPoint: handlerPath });
    } catch {
      // Directory is a scaffold placeholder with no handler.ts yet.
    }
  }

  return handlers;
}

async function main() {
  const handlers = await discoverHandlers();
  if (handlers.length === 0) {
    throw new Error(
      'No Lambda handler.ts files found under backend/src/functions/',
    );
  }

  await fs.rm(distFunctionsDir, { recursive: true, force: true });

  for (const fn of handlers) {
    const outDir = path.join(distFunctionsDir, fn.name);
    await fs.mkdir(outDir, { recursive: true });
    const outfile = path.join(outDir, 'index.mjs');

    await build({
      entryPoints: [fn.entryPoint],
      outfile,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'esm',
      banner: {
        js: "import { createRequire as __cptCreateRequire } from 'node:module'; const require = __cptCreateRequire(import.meta.url);",
      },
      sourcemap: true,
      minify: true,
      external: ['@aws-sdk/*'],
      logLevel: 'info',
    });

    console.log(`Built Lambda bundle: dist/functions/${fn.name}/index.mjs`);
  }
}

main().catch((err) => {
  console.error('Backend build failed:', err);
  process.exit(1);
});
