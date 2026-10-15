/**
 * Equality regression vs fixtures/corpus (full audit corpus).
 * Asserts OOXML counters AND paragraph text / run properties — not mere presence.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { readDocument, writeDocument } from '@pageforge/docx-io';
import { documentToPdf } from '../../../apps/desktop/src/pdf/pdf-lib-export.js';
import {
  buildPrintJob,
  documentToPrintHtml,
} from '../../../apps/desktop/src/renderer/document-html.js';
import {
  electronAvailable,
  printJobToPdfBytes,
} from '../../../apps/desktop/test/print-pdf-helper.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'corpus-equality');
const statsPy = path.join(root, 'tools/differential/src/ooxml_stats.py');
const wordApp = '/Applications/Microsoft Word.app';

const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';
/** LibreOffice runs by default when soffice is installed; set =0 to skip. */
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE !== '0';
/** Real printToPDF path runs by default when Electron is available; set =0 to skip. */
const runPrintPdf = process.env.PAGEFORGE_VERIFY_PRINT_PDF !== '0';

const EQUALITY_KEYS = [
  'paras',
  'text',
  'styles_used',
  'tables',
  'cells',
  'sections',
  'bold',
  'strike',
  'dstrike',
  'hl',
  'shd',
  'numPr',
  'gridSpan',
  'vMerge',
  'nested_tbl',
  'drawing',
  'wsp',
  'txbx',
  'ins',
  'dele',
  'cref',
  'fnref',
  'enref',
  'omath',
  'hyper',
  'bookmark',
  'cols',
  'pgBorders',
  'landscape',
  'rprch',
  'pgnum',
  'hdrref',
  'sup',
  'caps',
  'tabs',
  'pagebr',
  'ffdata',
  'fld',
  'merge',
  'sdtchk',
  'comments',
  'footnotes',
  'media',
] as const;

const files = readdirSync(corpusDir)
  .filter((f) => f.endsWith('.docx') && !f.startsWith('~$'))
  .sort();

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import docx'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

function loadStats(filePath: string): Record<string, number | string> {
  const r = spawnSync(pythonBin(), [statsPy, filePath], { encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`stats failed for ${filePath}: ${r.stderr || r.stdout}`);
  }
  return JSON.parse(r.stdout.trim()) as Record<string, number | string>;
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

/** Close only documents whose names we opened — never `close every document`. */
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

function paragraphTexts(filePath: string): string[] {
  const py =
    'from docx import Document\n' +
    `d=Document(${JSON.stringify(filePath)})\n` +
    'print("\\n".join(p.text.replace("\\n"," ") for p in d.paragraphs))\n';
  const r = spawnSync(pythonBin(), ['-c', py], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  return r.stdout.replace(/\n$/, '').split('\n');
}

describe('corpus equality (python-docx + OOXML counts)', () => {
  mkdirSync(cache, { recursive: true });

  for (const file of files) {
    it(`${file}: counters equal after round-trip`, () => {
      const srcPath = path.join(corpusDir, file);
      const orig = loadStats(srcPath);
      expect(orig.open).toBe('ok');

      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const { bytes } = writeDocument(document);
      const outPath = path.join(cache, file);
      writeFileSync(outPath, bytes);

      const pf = loadStats(outPath);
      expect(pf.open).toBe('ok');

      const diffs: string[] = [];
      for (const key of EQUALITY_KEYS) {
        if (orig[key] !== pf[key]) {
          diffs.push(`${key}: ${String(orig[key])}→${String(pf[key])}`);
        }
      }
      expect(diffs, diffs.join('; ')).toEqual([]);
    });

    it(`${file}: paragraph texts equal`, () => {
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const outPath = path.join(cache, `text-${file}`);
      writeFileSync(outPath, writeDocument(document).bytes);
      const a = paragraphTexts(srcPath);
      const b = paragraphTexts(outPath);
      expect(b).toEqual(a);
    });
  }
});

describe('corpus PDF Unicode + pagination', () => {
  for (const file of files) {
    it(`${file}: print HTML keeps accents; pdf-lib has header and no /Next 0 0 R`, async () => {
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const html = documentToPrintHtml(document);
      expect(html).toContain('charset="utf-8"');
      // Accent / non-ASCII probes when present in the model
      const plain = document.body
        .flatMap((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text) : []))
        .join('');
      for (const ch of ['é', 'è', 'à', 'ù', 'ô', 'É', 'ç']) {
        if (plain.includes(ch)) {
          expect(html).toContain(ch);
        }
      }

      const pdf = await documentToPdf(document, { bookmarks: true, links: true });
      const latin = new TextDecoder('latin1').decode(pdf);
      expect(latin.startsWith('%PDF-1')).toBe(true);
      expect(latin).not.toContain('/Next 0 0 R');
      expect(latin).toContain('%%EOF');
    });
  }
});

function extractPdfText(pdfPath: string): {
  pages: number;
  text: string;
  outlines: number;
  landscapePages: number;
  outlineTitles: string[];
} {
  const py =
    'from pypdf import PdfReader\n' +
    'import json\n' +
    `r=PdfReader(${JSON.stringify(pdfPath)})\n` +
    'text="".join((p.extract_text() or "") for p in r.pages)\n' +
    'land=sum(1 for p in r.pages if float(p.mediabox.width)>float(p.mediabox.height))\n' +
    'titles=[]\n' +
    'def walk(items):\n' +
    '  for it in items or []:\n' +
    '    if isinstance(it, list):\n' +
    '      walk(it)\n' +
    '    else:\n' +
    '      title=getattr(it,"title",None)\n' +
    '      if title is None and isinstance(it, dict):\n' +
    '        title=it.get("/Title")\n' +
    '      titles.append(str(title if title is not None else it))\n' +
    'walk(r.outline or [])\n' +
    'print(json.dumps({"pages":len(r.pages),"text":text,"outlines":len(titles),"titles":titles,"landscape":land},ensure_ascii=False))\n';
  const r = spawnSync(pythonBin(), ['-c', py], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  const data = JSON.parse(r.stdout.trim()) as {
    pages: number;
    text: string;
    outlines: number;
    landscape: number;
    titles: string[];
  };
  return {
    pages: data.pages,
    text: data.text,
    outlines: data.outlines,
    landscapePages: data.landscape,
    outlineTitles: data.titles ?? [],
  };
}

describe('corpus printToPDF (real app path)', () => {
  for (const file of files) {
    it(
      `${file}: Chromium printToPDF produces PDF with outlines when headings exist`,
      { timeout: 180_000 },
      () => {
        if (!runPrintPdf || !electronAvailable()) {
          expect(runPrintPdf && electronAvailable()).toBeFalsy();
          return;
        }
        const srcPath = path.join(corpusDir, file);
        const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
        const job = buildPrintJob(document);
        expect(job.html).toContain('charset="utf-8"');
        if (/<h[1-6]\b/i.test(job.html)) {
          expect(job.outline.length).toBeGreaterThan(0);
        }
        const bytes = printJobToPdfBytes(job, `corpus-${file}`);
        const outDir = path.join(cache, 'apppdf');
        mkdirSync(outDir, { recursive: true });
        const pdfPath = path.join(outDir, file.replace(/\.docx$/i, '.pdf'));
        writeFileSync(pdfPath, bytes);
        const latin = new TextDecoder('latin1').decode(bytes);
        expect(latin.startsWith('%PDF-1')).toBe(true);
        expect(latin).toContain('%%EOF');

        const info = extractPdfText(pdfPath);
        expect(info.pages).toBeGreaterThan(0);

        if (file.startsWith('04-')) {
          expect(info.text).toMatch(/En-tête|En-tete|impair|COUVERTURE|PAIR/i);
        }
        if (file.startsWith('05-')) {
          expect(info.text).toMatch(/Source/);
          expect(info.text).not.toMatch(/No Reference/);
        }
        if (file.startsWith('08-')) {
          expect(info.landscapePages).toBeGreaterThan(0);
        }
        if (file.startsWith('18-')) {
          expect(info.text).toMatch(/Rapport technique/i);
        }
        if (file.startsWith('09-')) {
          expect(job.html).toMatch(/<math/);
        }
        if (file.startsWith('20-')) {
          expect(job.html).toMatch(/<math/);
          expect(job.html).toMatch(/<munderover/);
          expect(job.html).toMatch(/<mfrac|<mtable/);
        }
        if (file.startsWith('19-')) {
          expect(info.text).toMatch(/HF-IMPAIR-S1|HF-COUVERTURE|HF-PAYSAGE|HF-FIN/i);
          expect(info.landscapePages).toBeGreaterThan(0);
        }
        if (file.startsWith('20-')) {
          expect(job.outline.length).toBeGreaterThanOrEqual(10);
          expect(info.outlines).toBeGreaterThanOrEqual(10);
          // Hierarchy: at least one non-root level in the job outline.
          expect(job.outline.some((o) => o.level > 1)).toBe(true);
          // Titles must not be slash-prefixed or mojibake.
          for (const t of info.outlineTitles) {
            expect(t.startsWith('/')).toBe(false);
            expect(t).not.toMatch(/D[\u00e9?]tail|D[\x90-\xff]tail/);
          }
        }
        if (job.outline.length > 0) {
          expect(info.outlines).toBeGreaterThan(0);
          expect(latin).toContain('/Outlines');
        }

        // Page count vs LibreOffice (when a LO PDF for this file is cached).
        // Chromium print metrics can drift by ±1 vs LO on multi-section / math-heavy
        // docs; LO↔PF docx page equality is asserted separately (strict).
        const loPdf = path.join(cache, 'lo-orig', file.replace(/\.docx$/i, '.pdf'));
        if (existsSync(loPdf)) {
          const loPages = pdfPageCount(loPdf);
          const delta = Math.abs(info.pages - loPages);
          if (file.startsWith('18-')) {
            // Long corpus: Chromium vs LO can drift by a few pages.
            expect(delta, `${file}: app=${info.pages} lo=${loPages}`).toBeLessThanOrEqual(4);
          } else {
            expect(delta, `${file}: app=${info.pages} lo=${loPages}`).toBeLessThanOrEqual(1);
          }
        }
      },
    );
  }
});

describe('corpus Word open (PAGEFORGE_VERIFY_WORD=1)', () => {
  it('Word opens every PF round-trip without repair dialog', { timeout: 300_000 }, () => {
    if (!runWord || !existsSync(wordApp)) {
      expect(runWord ? existsSync(wordApp) : true).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const openedNames: string[] = [];
    const failures: string[] = [];

    for (const file of files) {
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfName = `pf-eq-${file}`;
      const pfPath = path.join(cache, pfName);
      writeFileSync(pfPath, writeDocument(document).bytes);

      const opened = spawnSync('open', ['-a', wordApp, pfPath], { encoding: 'utf8' });
      if (opened.status !== 0) {
        failures.push(`${pfName}: open failed`);
        continue;
      }
      openedNames.push(pfName);
      spawnSync('sleep', ['3']);
      const nameResult = spawnSync(
        'osascript',
        ['-e', 'tell application "Microsoft Word" to get name of active document'],
        { encoding: 'utf8', timeout: 20_000 },
      );
      const name = (nameResult.stdout || '').trim();
      if (nameResult.status !== 0 || name.length === 0 || /^Document\d+$/i.test(name)) {
        failures.push(`${pfName}: name=${JSON.stringify(name)} err=${nameResult.stderr}`);
      }
      // Close only what we opened (by exact file name), never every document.
      closeWordDocumentsByName([pfName]);
      spawnSync('sleep', ['1']);
    }
    closeWordDocumentsByName(openedNames);
    expect(failures, failures.join('\n')).toEqual([]);
  });
});

describe('corpus LibreOffice pages (enabled when soffice found)', () => {
  for (const file of files) {
    it(`${file}: LO page counts equal orig vs PF`, { timeout: 180_000 }, () => {
      const soffice = findSoffice();
      if (!runLo || soffice === undefined) {
        expect(runLo && soffice !== undefined).toBeFalsy();
        return;
      }
      mkdirSync(cache, { recursive: true });
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfPath = path.join(cache, `lo-${file}`);
      writeFileSync(pfPath, writeDocument(document).bytes);

      const loOrigDir = path.join(cache, 'lo-orig');
      const loPfDir = path.join(cache, 'lo-pf');
      mkdirSync(loOrigDir, { recursive: true });
      mkdirSync(loPfDir, { recursive: true });

      expect(
        spawnSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', loOrigDir, srcPath], {
          encoding: 'utf8',
          timeout: 180_000,
        }).status,
      ).toBe(0);
      expect(
        spawnSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', loPfDir, pfPath], {
          encoding: 'utf8',
          timeout: 180_000,
        }).status,
      ).toBe(0);

      const base = file.replace(/\.docx$/i, '.pdf');
      const pagesOrig = pdfPageCount(path.join(loOrigDir, base));
      const pagesPf = pdfPageCount(path.join(loPfDir, `lo-${base}`));
      expect(pagesOrig).toBeGreaterThan(0);
      expect(pagesPf).toBe(pagesOrig);
    });
  }
});
