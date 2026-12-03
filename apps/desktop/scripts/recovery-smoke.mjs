/**
 * Recovery smoke: exercises the REAL `src/main/recovery.ts` module against an
 * isolated profile directory (atomic write, journal pruning, path confinement, clear).
 */

import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build as esbuild } from 'esbuild';

const appDirectory = fileURLToPath(new URL('..', import.meta.url));
const profileDirectory = path.join(appDirectory, '.cache/recovery-profile');
const recoveryDir = path.join(profileDirectory, 'recovery');
const bundlePath = path.join(profileDirectory, 'recovery-bundle.mjs');

rmSync(profileDirectory, { recursive: true, force: true });
mkdirSync(recoveryDir, { recursive: true });

await esbuild({
  entryPoints: [path.join(appDirectory, 'src/main/recovery.ts')],
  outfile: bundlePath,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'silent',
});

const recovery = await import(pathToFileURL(bundlePath).href);

// 1. Confinement checks
if (recovery.isRecoveryFileName('../etc/passwd') !== false) {
  console.error('pageforge: recovery smoke failed confinement check');
  process.exit(1);
}
if (recovery.confinedRecoveryPath(recoveryDir, '../escape.bin') !== undefined) {
  console.error('pageforge: recovery smoke allowed path escape');
  process.exit(1);
}

// 2. Multiple writes must prune old journal files (no unbounded disk leak)
const bytes1 = new TextEncoder().encode('recovery-payload-v1');
const bytes2 = new TextEncoder().encode('recovery-payload-v2-longer');
await recovery.writeRecovery(recoveryDir, { name: 'doc.docx', bytes: bytes1 });
await recovery.writeRecovery(recoveryDir, { name: 'doc.docx', bytes: bytes2 });

const binsAfterTwoWrites = readdirSync(recoveryDir).filter((f) => f.endsWith('.bin'));
if (binsAfterTwoWrites.length !== 1) {
  console.error(`pageforge: expected 1 journal file after prune, found ${String(binsAfterTwoWrites.length)}`);
  process.exit(1);
}

// 3. Read back latest payload
const recovered = await recovery.readRecovery(recoveryDir);
if (recovered === null || new TextDecoder().decode(recovered.bytes) !== 'recovery-payload-v2-longer') {
  console.error('pageforge: recovery read-back mismatch');
  process.exit(1);
}

// 4. Clear removes manifest and all journal bins
await recovery.clearRecovery(recoveryDir);
const remaining = readdirSync(recoveryDir);
if (remaining.length !== 0) {
  console.error(`pageforge: clearRecovery left files: ${remaining.join(', ')}`);
  process.exit(1);
}

rmSync(profileDirectory, { recursive: true, force: true });
console.log('pageforge: recovery smoke passed');
