import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentFromPlainText, documentPlainText } from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';

import { findSoffice } from '../soffice.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const cache = path.join(root, '.cache', 'libreoffice');

/** Headless soffice can be slow on first launch — opt-in via env for CI speed. */
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE === '1';

describe('LibreOffice differential harness', () => {
  it('re-saves a PageForge docx and keeps the text', () => {
    if (!runLo) {
      expect(true).toBe(true);
      return;
    }
    const soffice = findSoffice();
    const missingOnPath =
      soffice === 'soffice' && spawnSync('which', ['soffice'], { encoding: 'utf8' }).status !== 0;
    if (soffice === undefined || missingOnPath) {
      expect(true).toBe(true);
      return;
    }

    mkdirSync(cache, { recursive: true });
    const source = path.join(cache, 'pf-source.docx');
    const outDir = path.join(cache, 'out');
    mkdirSync(outDir, { recursive: true });

    const { bytes } = writeDocument(documentFromPlainText('LibreOffice bridge'));
    writeFileSync(source, bytes);

    const profile = path.join(cache, `profile-${String(process.pid)}`);
    mkdirSync(profile, { recursive: true });
    const converted = spawnSync(
      soffice,
      [
        `-env:UserInstallation=file://${profile}`,
        '--headless',
        '--norestore',
        '--convert-to',
        'docx',
        '--outdir',
        outDir,
        source,
      ],
      { encoding: 'utf8', timeout: 120_000 },
    );
    expect(converted.status).toBe(0);

    const outFile = path.join(outDir, 'pf-source.docx');
    const round = readDocument(new Uint8Array(readFileSync(outFile)));
    expect(documentPlainText(round.document)).toContain('LibreOffice bridge');
  });
});
