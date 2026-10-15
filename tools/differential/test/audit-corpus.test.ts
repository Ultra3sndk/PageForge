/**
 * Non-regression against fixtures/corpus (audit corpus).
 *
 * Always: import → export → re-import + python-docx readability + formats.
 * Opt-in Word: PAGEFORGE_VERIFY_WORD=1 (open via LaunchServices, re-save, no repair).
 * LibreOffice PDF (when soffice found): PageForge export pages == LO direct of PF docx.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { collectHeadings, documentPlainText } from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';
import { writeMarkdown, writeOdt, writeRtf } from '@pageforge/formats';

import {
  docxBytesToPdf,
  findSoffice,
  withSofficeLockSync,
  WRITER_PDF_FILTER,
} from '../../../apps/desktop/src/main/libreoffice-pdf.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'audit-corpus');
const wordApp = '/Applications/Microsoft Word.app';

const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE !== '0';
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
    it(`${file}: import/export/reimport + python-docx + formats`, () => {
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

describe('audit corpus LibreOffice PDF (enabled when soffice found)', () => {
  for (const file of files) {
    it(
      `${file}: PageForge PDF page count == LO of PF docx`,
      { timeout: 240_000 },
      async () => {
        const soffice = findSoffice();
        if (!runLo || soffice === undefined) {
          expect(runLo && soffice !== undefined).toBeFalsy();
          return;
        }
        mkdirSync(cache, { recursive: true });
        const srcPath = path.join(corpusDir, file);
        const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
        const { bytes: docxBytes } = writeDocument(document);
        const pfPath = path.join(cache, `lo-in-${file}`);
        writeFileSync(pfPath, docxBytes);

        const appPdf = await docxBytesToPdf(docxBytes);
        const appPdfPath = path.join(cache, `app-${file.replace(/\.docx$/i, '.pdf')}`);
        writeFileSync(appPdfPath, appPdf);

        const loPfDir = path.join(cache, 'lo-pf');
        const profile = path.join(cache, 'lo-profiles', file);
        mkdirSync(loPfDir, { recursive: true });
        mkdirSync(profile, { recursive: true });
        const c2 = withSofficeLockSync(() =>
          spawnSync(
            soffice,
            [
              `-env:UserInstallation=${pathToFileURL(profile).href}`,
              '--headless',
              '--norestore',
              '--nologo',
              '--nofirststartwizard',
              '--convert-to',
              WRITER_PDF_FILTER,
              '--outdir',
              loPfDir,
              pfPath,
            ],
            { encoding: 'utf8', timeout: 180_000 },
          ),
        );
        expect(c2.status).toBe(0);

        const base = `lo-in-${file.replace(/\.docx$/i, '.pdf')}`;
        const pagesApp = pdfPageCount(appPdfPath);
        const pagesLo = pdfPageCount(path.join(loPfDir, base));
        expect(pagesApp).toBeGreaterThan(0);
        expect(pagesApp).toBe(pagesLo);

        if (collectHeadings(document, 9).length > 0) {
          const latin = new TextDecoder('latin1').decode(appPdf);
          expect(latin).toContain('/Outlines');
        }
      },
    );
  }
});
