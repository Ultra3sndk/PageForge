#!/usr/bin/env node
/**
 * PageForge lint entry: ESLint (TypeScript) + packaging/CSP sanity checks.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`lint: ${message}`);
  process.exit(1);
}

// --- Packaging / CSP sanity ---
const builderConfigPath = path.join(root, 'apps/desktop/electron-builder.config.mjs');
if (!existsSync(builderConfigPath)) fail('missing electron-builder.config.mjs');
const builderConfigText = readFileSync(builderConfigPath, 'utf8');
if (builderConfigText.includes("'!node_modules/**/*'") || builderConfigText.includes('"!node_modules/**/*"')) {
  fail('electron-builder.config.mjs must not exclude node_modules (needed for nspell/dictionaries)');
}

const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const script of ['dev', 'build', 'test', 'typecheck', 'lint']) {
  if (typeof packageJson.scripts?.[script] !== 'string') {
    fail(`package.json missing script: ${script}`);
  }
}

const rendererHtmlPath = path.join(root, 'apps/desktop/src/renderer/index.html');
if (!existsSync(rendererHtmlPath)) fail('missing apps/desktop/src/renderer/index.html');
const html = readFileSync(rendererHtmlPath, 'utf8');
if (!html.includes('Content-Security-Policy')) {
  fail('renderer/index.html missing Content-Security-Policy meta tag');
}
if (!html.includes("default-src 'self'") || !html.includes("script-src 'self'")) {
  fail("renderer/index.html CSP must enforce default-src 'self' and script-src 'self'");
}
if (html.includes('unsafe-eval')) {
  fail('renderer/index.html CSP must not allow unsafe-eval');
}
if (html.includes('fonts.googleapis.com') || html.includes('fonts.gstatic.com')) {
  fail('renderer/index.html must use local resources/fonts instead of external Google Fonts CDN');
}

// --- Real ESLint TypeScript ---
const eslintJs = path.join(root, 'node_modules/eslint/bin/eslint.js');
if (!existsSync(eslintJs)) fail('eslint not installed — run pnpm install');

const result = spawnSync(
  process.execPath,
  [
    eslintJs,
    'packages',
    'apps',
    'tools',
    'scripts',
    '--max-warnings=0',
    '--no-error-on-unmatched-pattern',
  ],
  { cwd: root, encoding: 'utf8', stdio: 'inherit' },
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log('lint: ok (eslint + packaging + CSP checks)');
