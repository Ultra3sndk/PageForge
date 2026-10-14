import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentFromPlainText, documentPlainText } from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const cache = path.join(root, '.cache', 'word');
const wordApp = '/Applications/Microsoft Word.app';
const openScript = path.join(root, 'tools/word/open-roundtrip.applescript');
const writeScript = path.join(root, 'tools/word/word-write.applescript');

const wordAvailable = existsSync(wordApp);
/** GUI Word harness — opt-in so `pnpm test` never blocks on a dialog. */
const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';

describe('Microsoft Word differential harness', () => {
  it('opens a PageForge docx and re-saves it', () => {
    if (!runWord || !wordAvailable) {
      expect(wordAvailable || !runWord).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const input = path.join(cache, 'from-pageforge.docx');
    const output = path.join(cache, 'from-word.docx');
    const { bytes } = writeDocument(documentFromPlainText('Word bridge from PageForge'));
    writeFileSync(input, bytes);

    const result = spawnSync('osascript', [openScript, input, output], {
      encoding: 'utf8',
      timeout: 180_000,
    });
    expect(result.status).toBe(0);
    expect(existsSync(output)).toBe(true);
    const round = readDocument(new Uint8Array(readFileSync(output)));
    expect(documentPlainText(round.document)).toContain('Word bridge from PageForge');
  });

  it('reads a docx written by Word', () => {
    if (!runWord || !wordAvailable) {
      expect(wordAvailable || !runWord).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const output = path.join(cache, 'word-origin.docx');
    const result = spawnSync('osascript', [writeScript, output, 'Hello from Word'], {
      encoding: 'utf8',
      timeout: 180_000,
    });
    expect(result.status).toBe(0);
    expect(existsSync(output)).toBe(true);
    const round = readDocument(new Uint8Array(readFileSync(output)));
    expect(documentPlainText(round.document)).toContain('Hello from Word');
  });
});
