/**
 * Differential corpus exercised against PageForge I/O, and optionally against
 * Microsoft Word (AppleScript) and LibreOffice when env flags are set.
 */

import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  documentPlainText,
  ensureHeaderFooter,
  insertImage,
  insertToc,
  setParagraphStyle,
  TINY_PNG_BASE64,
  updateTableOfContents,
} from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const cache = path.join(root, '.cache', 'differential');
const wordApp = '/Applications/Microsoft Word.app';
const openScript = path.join(root, 'tools/word/open-roundtrip.applescript');

const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE === '1';
const wordAvailable = existsSync(wordApp);

function buildCorpusDoc() {
  let doc = documentFromPlainText('Titre corpus');
  doc = setParagraphStyle(doc, 0, 'Heading1');
  doc = {
    ...doc,
    body: [
      ...doc.body,
      { type: 'paragraph', styleId: 'Normal', runs: [{ text: 'Corps avec image et TdM.' }] },
    ],
  };
  doc = insertToc(doc, 0);
  doc = updateTableOfContents(doc);
  doc = insertImage(doc, { at: doc.body.length, dataBase64: TINY_PNG_BASE64, alt: 'dot' });
  doc = ensureHeaderFooter(doc);
  return doc;
}

describe('Differential corpus (PageForge always; Word/LO opt-in)', () => {
  it('round-trips the rich corpus through PageForge', () => {
    const doc = buildCorpusDoc();
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('images');
    expect(report.preserved).toContain('toc');
    const round = readDocument(bytes);
    expect(documentPlainText(round.document)).toContain('Titre corpus');
    expect(round.document.body.some((b) => b.type === 'image' || b.type === 'toc')).toBe(true);
  });

  it('opens corpus in Microsoft Word when opted in', () => {
    if (!runWord || !wordAvailable) {
      expect(true).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const input = path.join(cache, 'corpus-pageforge.docx');
    const output = path.join(cache, 'corpus-word.docx');
    const { bytes } = writeDocument(buildCorpusDoc());
    writeFileSync(input, bytes);
    const result = spawnSync('osascript', [openScript, input, output], {
      encoding: 'utf8',
      timeout: 180_000,
    });
    expect(result.status).toBe(0);
    expect(existsSync(output)).toBe(true);
    const round = readDocument(new Uint8Array(readFileSync(output)));
    expect(documentPlainText(round.document)).toContain('Titre');
  });

  it('converts corpus with LibreOffice when opted in', async () => {
    if (!runLo) {
      expect(true).toBe(true);
      return;
    }
    const { findSoffice } = await import('../libreoffice/soffice.mjs');
    const soffice = findSoffice();
    if (soffice === undefined) {
      expect(true).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const input = path.join(cache, 'corpus-lo.docx');
    writeFileSync(input, writeDocument(buildCorpusDoc()).bytes);
    const outdir = path.join(cache, 'lo-out');
    mkdirSync(outdir, { recursive: true });
    const result = spawnSync(
      soffice,
      ['--headless', '--convert-to', 'txt:Text', '--outdir', outdir, input],
      { encoding: 'utf8', timeout: 120_000 },
    );
    expect(result.status).toBe(0);
  });
});
