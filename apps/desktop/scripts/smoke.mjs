/**
 * Startup smoke test.
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { applicationArguments, applicationExecutable, buildApplication } from './application.mjs';

const profileDirectory = fileURLToPath(new URL('../.cache/smoke-profile', import.meta.url));
const logPath = fileURLToPath(new URL('../.cache/smoke.log', import.meta.url));

function printLog() {
  try {
    const content = readFileSync(logPath, 'utf8').trimEnd();
    if (content !== '') console.log(`--- application log ---\n${content}`);
  } catch {
    console.error('pageforge: the application recorded no startup stage at all');
  }
}

await buildApplication();

mkdirSync(profileDirectory, { recursive: true });
rmSync(logPath, { force: true });

const child = spawn(applicationExecutable(), applicationArguments(['--smoke-test']), {
  stdio: 'inherit',
  env: {
    ...process.env,
    PAGEFORGE_USER_DATA: profileDirectory,
    PAGEFORGE_SMOKE_LOG: logPath,
  },
});

child.on('exit', (code) => {
  printLog();
  if (code === 0) console.log('pageforge: smoke test passed');
  else console.error(`pageforge: smoke test failed with exit code ${String(code)}`);
  process.exit(code ?? 1);
});
