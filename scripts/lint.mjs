/**
 * Local lint gate (no ESLint in this repo).
 *
 * Cheap checks that typecheck does not cover: packaging targets remain unsigned,
 * CSP production placeholder is intact, and the LibreOffice / Word harness
 * entrypoints exist. Run via `pnpm lint`.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const problems = [];

/**
 * @param {boolean} ok Condition that must hold.
 * @param {string} message Failure message.
 */
function check(ok, message) {
  if (!ok) problems.push(message);
}

const builder = readFileSync(path.join(root, 'apps/desktop/electron-builder.config.mjs'), 'utf8');
check(builder.includes('forceCodeSigning: false'), 'electron-builder must keep forceCodeSigning: false');
check(builder.includes('notarize: false'), 'electron-builder must keep notarize: false');
check(/target:\s*'nsis'/.test(builder) || builder.includes("target: 'nsis'"), 'Windows NSIS target missing');
check(builder.includes("target: 'dmg'") || /target:\s*'dmg'/.test(builder), 'macOS dmg target missing');
check(builder.includes("target: 'AppImage'") || /target:\s*'AppImage'/.test(builder), 'Linux AppImage target missing');
check(builder.includes("target: 'deb'") || /target:\s*'deb'/.test(builder), 'Linux deb target missing');
check(builder.includes("target: 'portable'") || /target:\s*'portable'/.test(builder), 'Windows portable target missing');

const html = readFileSync(path.join(root, 'apps/desktop/src/renderer/index.html'), 'utf8');
check(html.includes('__PAGEFORGE_CSP_CONNECT__'), 'CSP connect-src placeholder missing from index.html');
check(
  !/connect-src[^"]*localhost/.test(html.replace('__PAGEFORGE_CSP_CONNECT__', '')),
  'prod HTML must not hard-code localhost in CSP',
);

check(existsSync(path.join(root, 'tools/libreoffice/README.md')), 'LibreOffice harness README missing');
check(existsSync(path.join(root, 'tools/word/README.md')), 'Word harness README missing');
check(existsSync(path.join(root, 'tools/docx-verify/README.md')), 'docx-verify README missing');
check(existsSync(path.join(root, 'apps/desktop/scripts/package.mjs')), 'package.mjs missing');
check(existsSync(path.join(root, 'docs/ROADMAP.md')), 'docs/ROADMAP.md missing');
check(existsSync(path.join(root, 'docs/ARCHITECTURE.md')), 'docs/ARCHITECTURE.md missing');
check(existsSync(path.join(root, 'docs/COMPATIBILITY.md')), 'docs/COMPATIBILITY.md missing');
check(existsSync(path.join(root, 'docs/utilisateur/README.md')), 'docs/utilisateur/README.md missing');
check(existsSync(path.join(root, 'docs/developpeur/README.md')), 'docs/developpeur/README.md missing');
check(existsSync(path.join(root, 'packages/spell/src/index.ts')), 'packages/spell missing');
check(existsSync(path.join(root, 'tools/differential/corpus.test.ts')), 'differential corpus missing');

const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const script of ['package:win', 'package:mac', 'package:linux', 'typecheck', 'test', 'dev']) {
  check(typeof pkg.scripts?.[script] === 'string', `root script "${script}" missing`);
}

if (problems.length > 0) {
  console.error('pageforge lint failed:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log('pageforge lint ok');
