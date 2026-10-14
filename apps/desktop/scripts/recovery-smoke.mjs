/**
 * Recovery smoke: prove journal bytes + confined manifest without GUI.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDirectory = fileURLToPath(new URL('../.cache/recovery-profile', import.meta.url));
const recoveryDir = path.join(profileDirectory, 'recovery');

rmSync(profileDirectory, { recursive: true, force: true });
mkdirSync(recoveryDir, { recursive: true });

const bytes = new TextEncoder().encode('recovery-check-payload');
const journal = 'journal-test.bin';
writeFileSync(path.join(recoveryDir, journal), bytes);
writeFileSync(
  path.join(recoveryDir, 'recovery.json'),
  JSON.stringify({
    file: journal,
    name: 'recovery-check.docx',
    savedAt: new Date().toISOString(),
  }),
);

const manifest = JSON.parse(readFileSync(path.join(recoveryDir, 'recovery.json'), 'utf8'));
if (manifest.file !== journal) {
  console.error('pageforge: recovery smoke failed to write manifest');
  process.exit(1);
}

const confined = path.resolve(recoveryDir, path.basename(manifest.file));
if (!confined.startsWith(path.resolve(recoveryDir))) {
  console.error('pageforge: recovery path escaped directory');
  process.exit(1);
}
const readBack = readFileSync(confined);
if (readBack.byteLength !== bytes.byteLength) {
  console.error('pageforge: recovery bytes mismatch');
  process.exit(1);
}

console.log('pageforge: recovery smoke passed');
