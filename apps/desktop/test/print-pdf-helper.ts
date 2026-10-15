/**
 * Invokes the real Chromium printToPDF path used by the desktop app.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { PrintJob } from '../src/renderer/document-html.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const desktopRoot = fileURLToPath(new URL('..', import.meta.url));
const cli = path.join(desktopRoot, 'scripts/print-pdf-cli.mjs');

function resolveElectron(): string | undefined {
  try {
    const require = createRequire(path.join(desktopRoot, 'package.json'));
    const electronPath = require('electron') as unknown;
    if (typeof electronPath === 'string' && existsSync(electronPath)) return electronPath;
  } catch {
    /* fall through */
  }
  const candidates = [
    path.join(desktopRoot, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    path.join(root, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    path.join(desktopRoot, 'node_modules/.bin/electron'),
    path.join(root, 'node_modules/.bin/electron'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

export function electronAvailable(): boolean {
  return resolveElectron() !== undefined;
}

/** Returns PDF bytes from the same printToPDF options as pdf-print.ts. */
export function printJobToPdfBytes(job: PrintJob, cacheName: string): Uint8Array {
  const electron = resolveElectron();
  if (electron === undefined) {
    throw new Error('Electron binary not found for printToPDF test');
  }
  const cache = path.join(root, '.cache', 'pdf-print', cacheName);
  mkdirSync(cache, { recursive: true });
  const jobPath = path.join(cache, 'job.json');
  const outPath = path.join(cache, 'out.pdf');
  writeFileSync(
    jobPath,
    JSON.stringify({
      html: job.html,
      headerTemplate: job.headerTemplate,
      footerTemplate: job.footerTemplate,
      displayHeaderFooter: job.displayHeaderFooter,
      outline: job.outline,
      pageWidthMicrons: job.pageWidthMicrons,
      pageHeightMicrons: job.pageHeightMicrons,
      // Real app path: per-section jobs (HF first/even + page sizes).
      sections: job.sections,
    }),
  );
  const result = spawnSync(electron, [cli, jobPath, outPath], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env },
  });
  if (result.status !== 0) {
    throw new Error(
      `printToPDF failed: status=${String(result.status)} stderr=${result.stderr || ''} stdout=${result.stdout || ''}`,
    );
  }
  if (!existsSync(outPath)) {
    throw new Error('printToPDF produced no output file');
  }
  return new Uint8Array(readFileSync(outPath));
}
