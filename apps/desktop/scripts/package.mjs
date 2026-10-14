/**
 * electron-builder wrapper for win / mac / linux.
 */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const appDirectory = fileURLToPath(new URL('..', import.meta.url));
const target = process.argv[2];
if (target !== 'win' && target !== 'mac' && target !== 'linux') {
  console.error('usage: package.mjs win|mac|linux');
  process.exit(1);
}

const build = spawnSync(process.execPath, [fileURLToPath(new URL('./build.mjs', import.meta.url))], {
  cwd: appDirectory,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);

const args = ['--config', 'electron-builder.config.mjs'];
if (target === 'win') args.push('--win');
if (target === 'mac') args.push('--mac');
if (target === 'linux') args.push('--linux');

const result = spawnSync(
  process.execPath,
  [fileURLToPath(new URL('../node_modules/electron-builder/cli.js', import.meta.url)), ...args],
  { cwd: appDirectory, stdio: 'inherit' },
);
process.exit(result.status ?? 1);
