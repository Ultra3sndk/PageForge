/**
 * Shared helpers for smoke / package scripts.
 */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import electronPath from 'electron';

const appDirectory = fileURLToPath(new URL('..', import.meta.url));

export function buildApplication() {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./build.mjs', import.meta.url))], {
    cwd: appDirectory,
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

export function applicationExecutable() {
  return process.env.PAGEFORGE_SMOKE_APP ?? electronPath;
}

export function applicationArguments(extra) {
  if (process.env.PAGEFORGE_SMOKE_APP !== undefined) return extra;
  return [appDirectory, ...extra];
}
