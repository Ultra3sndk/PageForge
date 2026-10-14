/**
 * Production build: clear dist, bundle main, bundle preload, vite renderer.
 */

import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build as esbuild } from 'esbuild';

const appDirectory = fileURLToPath(new URL('..', import.meta.url));

function runTool(relativeEntry, args) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(`../${relativeEntry}`, import.meta.url)), ...args], {
    cwd: appDirectory,
    stdio: 'inherit',
    shell: false,
  });
  if (result.status !== 0) {
    console.error(`pageforge: ${relativeEntry} failed with exit code ${String(result.status)}`);
    process.exit(result.status ?? 1);
  }
}

rmSync(fileURLToPath(new URL('../dist', import.meta.url)), { recursive: true, force: true });

// Typecheck main (esbuild produces the runtime bundle).
runTool('node_modules/typescript/bin/tsc', ['-p', 'tsconfig.main.json']);

await esbuild({
  entryPoints: [fileURLToPath(new URL('../src/main/main.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('../dist/main/main.js', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: [
    'electron',
    'dictionary-fr',
    'dictionary-en',
    'dictionary-de',
    'nspell',
  ],
  sourcemap: true,
  logLevel: 'info',
  banner: {
    js: "import { createRequire as __pageforgeCreateRequire } from 'node:module'; const require = __pageforgeCreateRequire(import.meta.url);",
  },
});

await esbuild({
  entryPoints: [fileURLToPath(new URL('../src/preload/preload.cts', import.meta.url))],
  outfile: fileURLToPath(new URL('../dist/preload/preload.cjs', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
});

runTool('node_modules/vite/bin/vite.js', ['build']);

console.log('pageforge: build ok');
