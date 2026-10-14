/**
 * Development launcher: compile main, Vite server, Electron.
 */

import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import electronPath from 'electron';
import { createServer } from 'vite';
import { build as esbuild } from 'esbuild';

const appDirectory = fileURLToPath(new URL('..', import.meta.url));

const compiled = spawnSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.main.json'], {
  cwd: appDirectory,
  stdio: 'inherit',
  shell: true,
});
if (compiled.status !== 0) process.exit(compiled.status ?? 1);

await esbuild({
  entryPoints: [fileURLToPath(new URL('../src/preload/preload.cts', import.meta.url))],
  outfile: fileURLToPath(new URL('../dist/preload/preload.cjs', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'silent',
});

const server = await createServer({ configFile: `${appDirectory}/vite.config.ts` });
await server.listen();

const url = server.resolvedUrls?.local[0];
if (url === undefined) {
  await server.close();
  throw new Error('The development server did not report a local address');
}
console.log(`pageforge: renderer served at ${url}`);

const child = spawn(electronPath, [appDirectory, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, PAGEFORGE_RENDERER_URL: url },
});

async function shutdown() {
  await server.close();
  process.exit(0);
}

child.on('exit', () => void shutdown());
process.on('SIGINT', () => {
  child.kill();
  void shutdown();
});
