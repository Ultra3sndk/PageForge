/**
 * Non-regression against fixtures/corpus (audit corpus).
 *
 * Always: import → export → re-import + python-docx readability + PDF + formats.
 * Opt-in Word: PAGEFORGE_VERIFY_WORD=1 (open via LaunchServices, re-save, no repair).
 * Opt-in LibreOffice: PAGEFORGE_VERIFY_LIBREOFFICE=1 (PDF page counts ±2).
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { documentPlainText } from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';
import { writeMarkdown, writeOdt, writeRtf } from '@pageforge/formats';
import { documentToPdf, pdfBookmarkTitles } from '../../../apps/desktop/src/pdf/pdf-lib-export.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'audit-corpus');
const wordApp = '/Applications/Microsoft Word.app';

const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE === '1';
const wordAvailable = existsSync(wordApp);

const files = readdirSync(corpusDir)
  .filter((f) => f.endsWith('.docx') && !f.startsWith('~$'))
  .sort();

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import docx'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

function findSoffice(): string | undefined {
  const candidates = [
    path.join(homedir(), 'Applications/LibreOffice.app/Contents/MacOS/soffice'),
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

function pdfPageCount(pdfPath: string): number {
  const data = readFileSync(pdfPath);
  const text = data.toString('latin1');
  const matches = text.match(/\/Type\s*\/Page[^s]/g);
  return matches?.length ?? 0;
}

/** Close only documents whose names we opened — never killall / close every. */
function closeWordDocumentsByName(names: string[]): void {
  for (const name of names) {
    const script =
      `tell application "Microsoft Word"\n` +
      `  try\n` +
      `    close (every document whose name is ${JSON.stringify(name)}) saving no\n` +
      `  end try\n` +
      `end tell`;
    spawnSync('osascript', ['-e', script], { encoding: 'utf8', timeout: 30_000 });
  }
}

describe('audit corpus round-trip (always)', () => {
  mkdirSync(cache, { recursive: true });

  for (const file of files) {
    it(`${file}: import/export/reimport + python-docx + formats + PDF`, async () => {
      const srcPath = path.join(corpusDir, file);
      const srcBytes = new Uint8Array(readFileSync(srcPath));
      const { document, report } = readDocument(srcBytes);
      expect(document.body.length).toBeGreaterThan(0);
      expect(report.preserved.length).toBeGreaterThan(0);

      const { bytes } = writeDocument(document);
      const outPath = path.join(cache, `pf-${file}`);
      writeFileSync(outPath, bytes);

      const round = readDocument(bytes);
      expect(round.document.body.length).toBeGreaterThan(0);
      expect(documentPlainText(round.document).length).toBeGreaterThan(5);

      const py = spawnSync(
        pythonBin(),
        [
          '-c',
          [
            'from docx import Document',
            `d=Document(${JSON.stringify(outPath)})`,
            'ok=True',
            'for p in d.paragraphs:',
            '  try:',
            '    _=p.style.name if p.style is not None else None',
            '  except Exception:',
            '    ok=False',
            "print('OK' if ok else 'FAIL')",
          ].join('\n'),
        ],
        { encoding: 'utf8' },
      );
      expect(py.status).toBe(0);
      expect(py.stdout).toContain('OK');

      if (document.body.some((b) => b.type === 'table')) {
        const md = writeMarkdown(document);
        const rtf = writeRtf(document);
        const odt = writeOdt(document);
        expect(md.length + rtf.length + odt.byteLength).toBeGreaterThan(50);
      }

      const pdf = await documentToPdf(document);
      const pdfText = new TextDecoder('latin1').decode(pdf);
      expect(pdfText.startsWith('%PDF-1')).toBe(true);
      if (pdfBookmarkTitles(document).length > 0) {
        expect(pdfText).toContain('/Outlines');
        expect(pdfText).not.toContain('/First 0 0 R');
        expect(pdfText).not.toContain('/Next 0 0 R');
      }
    });
  }
});

describe('audit corpus Word (opt-in PAGEFORGE_VERIFY_WORD=1)', () => {
  for (const file of files) {
    it(`${file}: Word opens PF output without repair dialog`, () => {
      if (!runWord || !wordAvailable) {
        expect(true).toBe(true);
        return;
      }
      mkdirSync(cache, { recursive: true });

      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfName = `word-in-${file}`;
      const pfPath = path.join(cache, pfName);
      writeFileSync(pfPath, writeDocument(document).bytes);

      // Opening via LaunchServices; close ONLY this document by exact name.
      const opened = spawnSync('open', ['-a', wordApp, pfPath], { encoding: 'utf8' });
      expect(opened.status).toBe(0);
      spawnSync('sleep', ['4']);

      const nameResult = spawnSync(
        'osascript',
        ['-e', 'tell application "Microsoft Word" to get name of active document'],
        { encoding: 'utf8', timeout: 20_000 },
      );
      expect(nameResult.status, nameResult.stderr || nameResult.stdout).toBe(0);
      const name = nameResult.stdout.trim();
      expect(name.length).toBeGreaterThan(0);
      expect(name.toLowerCase()).toContain('word-in-');
      // A repair failure typically leaves Word on a blank "DocumentN" without our stem.
      expect(name).not.toMatch(/^Document\d+$/i);
      closeWordDocumentsByName([name, pfName]);
    });
  }
});

describe('audit corpus LibreOffice (opt-in PAGEFORGE_VERIFY_LIBREOFFICE=1)', () => {
  for (const file of files) {
    it(`${file}: LO PDF page count orig vs PF (±2)`, () => {
      if (!runLo) {
        expect(true).toBe(true);
        return;
      }
      const soffice = findSoffice();
      if (soffice === undefined) {
        expect(true).toBe(true);
        return;
      }
      mkdirSync(cache, { recursive: true });
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfPath = path.join(cache, `lo-in-${file}`);
      writeFileSync(pfPath, writeDocument(document).bytes);

      const loOrigDir = path.join(cache, 'lo-orig');
      const loPfDir = path.join(cache, 'lo-pf');
      mkdirSync(loOrigDir, { recursive: true });
      mkdirSync(loPfDir, { recursive: true });

      const c1 = spawnSync(
        soffice,
        ['--headless', '--convert-to', 'pdf', '--outdir', loOrigDir, srcPath],
        { encoding: 'utf8', timeout: 180_000 },
      );
      expect(c1.status).toBe(0);
      const c2 = spawnSync(
        soffice,
        ['--headless', '--convert-to', 'pdf', '--outdir', loPfDir, pfPath],
        { encoding: 'utf8', timeout: 180_000 },
      );
      expect(c2.status).toBe(0);

      const base = file.replace(/\.docx$/i, '.pdf');
      const pagesOrig = pdfPageCount(path.join(loOrigDir, base));
      const pagesPf = pdfPageCount(path.join(loPfDir, `lo-in-${base}`));
      expect(pagesOrig).toBeGreaterThan(0);
      expect(pagesPf).toBeGreaterThan(0);
      expect(Math.abs(pagesPf - pagesOrig)).toBeLessThanOrEqual(2);
    });
  }
});
