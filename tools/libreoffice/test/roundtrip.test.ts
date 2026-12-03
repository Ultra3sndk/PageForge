import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentFromPlainText, documentPlainText } from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';

import {
  findSoffice,
  withSofficeLockSync,
} from '../../../apps/desktop/src/main/libreoffice-pdf.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const cache = path.join(root, '.cache', 'libreoffice');

/** Headless soffice docx re-save — opt-in via PAGEFORGE_VERIFY_LIBREOFFICE=1. */
const sofficeBin = (() => {
  if (process.env.PAGEFORGE_VERIFY_LIBREOFFICE !== '1') return undefined;
  try {
    return findSoffice();
  } catch {
    return undefined;
  }
})();

describe('LibreOffice differential harness', () => {
  it.skipIf(sofficeBin === undefined)('re-saves a PageForge docx and keeps the text', () => {
    const soffice = sofficeBin!;
    mkdirSync(cache, { recursive: true });
    const source = path.join(cache, 'pf-source.docx');
    const outDir = path.join(cache, 'out');
    const profile = path.join(cache, `profile-${String(process.pid)}`);
    mkdirSync(outDir, { recursive: true });
    mkdirSync(profile, { recursive: true });

    const { bytes } = writeDocument(documentFromPlainText('LibreOffice bridge'));
    writeFileSync(source, bytes);

    try {
      const converted = withSofficeLockSync(() =>
        spawnSync(
          soffice,
          [
            `-env:UserInstallation=${pathToFileURL(profile).href}`,
            '--headless',
            '--norestore',
            '--nologo',
            '--nofirststartwizard',
            '--convert-to',
            'docx',
            '--outdir',
            outDir,
            source,
          ],
          { encoding: 'utf8', timeout: 120_000 },
        ),
      );
      expect(converted.status).toBe(0);

      const outFile = path.join(outDir, 'pf-source.docx');
      const round = readDocument(new Uint8Array(readFileSync(outFile)));
      expect(documentPlainText(round.document)).toContain('LibreOffice bridge');
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  });
});
