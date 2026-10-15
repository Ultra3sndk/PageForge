/**
 * Equality regression vs fixtures/corpus (full audit corpus).
 * Asserts OOXML counters AND paragraph text / run properties — not mere presence.
 * PDF: PageForge (docx → LibreOffice) vs LibreOffice direct on the same PF docx.
 * No assertions keyed on fixture file names.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { readDocument, validateDocxSchema, writeDocument } from '@pageforge/docx-io';
import {
  collectHeadings,
  documentPlainText,
  type DocumentModel,
  type HeaderFooter,
  type Paragraph,
} from '@pageforge/model';

import {
  docxBytesToPdf,
  findSoffice,
  withSofficeLockSync,
  WRITER_PDF_FILTER,
} from '../../../apps/desktop/src/main/libreoffice-pdf.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'corpus-equality');
const statsPy = path.join(root, 'tools/differential/src/ooxml_stats.py');
const wordApp = '/Applications/Microsoft Word.app';

const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';
/** LibreOffice runs by default when soffice is installed; set =0 to skip. */
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE !== '0';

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

function extractPdfInfo(pdfPath: string): {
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

function headerFooterPlain(hf: HeaderFooter | undefined): string {
  if (hf === undefined) return '';
  return hf.blocks
    .filter((b): b is Paragraph => b.type === 'paragraph')
    .flatMap((p) => p.runs.map((r) => r.text))
    .join('');
}

function sectionHeaderFooterTexts(doc: DocumentModel): string[] {
  const out: string[] = [];
  for (const section of doc.sections) {
    for (const hf of [
      section.header,
      section.footer,
      section.headerFirst,
      section.footerFirst,
      section.headerEven,
      section.footerEven,
    ]) {
      const t = headerFooterPlain(hf).trim();
      if (t.length > 0) out.push(t);
    }
  }
  return out;
}

function hasPageNumberFields(doc: DocumentModel): boolean {
  const scan = (hf: HeaderFooter | undefined): boolean => {
    if (hf === undefined) return false;
    for (const block of hf.blocks) {
      if (block.type !== 'paragraph') continue;
      for (const run of block.runs) {
        const instr = run.field?.instruction?.trim().toUpperCase() ?? '';
        if (instr === 'PAGE' || instr === 'NUMPAGES' || instr.startsWith('PAGE ') || instr.startsWith('NUMPAGES ')) {
          return true;
        }
        if (run.rawXml !== undefined && /(?:PAGE|NUMPAGES)/i.test(run.rawXml)) return true;
      }
    }
    return false;
  };
  return doc.sections.some(
    (s) =>
      scan(s.header) ||
      scan(s.footer) ||
      scan(s.headerFirst) ||
      scan(s.footerFirst) ||
      scan(s.headerEven) ||
      scan(s.footerEven),
  );
}

function hasEquations(doc: DocumentModel): boolean {
  return doc.body.some(
    (b) =>
      b.type === 'equation' ||
      (b.type === 'paragraph' &&
        b.runs.some((r) => r.rawXml !== undefined && /m:oMath|oMathPara/i.test(r.rawXml))),
  );
}

function footnoteTexts(doc: DocumentModel): string[] {
  return doc.footnotes.flatMap((n) =>
    n.blocks
      .filter((b): b is Paragraph => b.type === 'paragraph')
      .map((p) => p.runs.map((r) => r.text).join('').trim())
      .filter((t) => t.length > 0),
  );
}

/** Direct LibreOffice conversion of a docx path (same filter as the app). */
function convertDocxWithSoffice(docxPath: string, outDir: string, profileDir: string): string {
  mkdirSync(outDir, { recursive: true });
  mkdirSync(profileDir, { recursive: true });
  const soffice = findSoffice();
  if (soffice === undefined) throw new Error('soffice missing');
  const result = withSofficeLockSync(() =>
    spawnSync(
      soffice,
      [
        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
        '--headless',
        '--norestore',
        '--nologo',
        '--nofirststartwizard',
        '--convert-to',
        WRITER_PDF_FILTER,
        '--outdir',
        outDir,
        docxPath,
      ],
      { encoding: 'utf8', timeout: 180_000 },
    ),
  );
  if (result.status !== 0) {
    throw new Error(`soffice failed: ${result.stderr || result.stdout}`);
  }
  const base = path.basename(docxPath).replace(/\.docx$/i, '.pdf');
  const pdfPath = path.join(outDir, base);
  if (!existsSync(pdfPath)) throw new Error(`PDF missing: ${pdfPath}`);
  return pdfPath;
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

      const schema = validateDocxSchema(bytes);
      expect(schema.ok, schema.issues.map((i) => i.message).join('; ')).toBe(true);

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

describe('corpus PageForge PDF via LibreOffice', () => {
  for (const file of files) {
    it(
      `${file}: pages match LO of PF docx; content-driven checks`,
      { timeout: 240_000 },
      async () => {
        const soffice = findSoffice();
        if (!runLo || soffice === undefined) {
          expect(runLo && soffice !== undefined).toBeFalsy();
          return;
        }

        const srcPath = path.join(corpusDir, file);
        const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
        const { bytes: docxBytes } = writeDocument(document);

        const work = path.join(cache, 'pf-pdf', file.replace(/\.docx$/i, ''));
        rmSync(work, { recursive: true, force: true });
        mkdirSync(work, { recursive: true });
        const pfDocxPath = path.join(work, 'pf.docx');
        writeFileSync(pfDocxPath, docxBytes);

        // App path: same module as Electron main.
        const appPdfBytes = await docxBytesToPdf(docxBytes);
        const appPdfPath = path.join(work, 'app.pdf');
        writeFileSync(appPdfPath, appPdfBytes);

        // Direct LibreOffice of the same PF docx (reference).
        const directPdfPath = convertDocxWithSoffice(
          pfDocxPath,
          path.join(work, 'lo-direct'),
          path.join(work, 'lo-profile'),
        );

        const appPages = pdfPageCount(appPdfPath);
        const directPages = pdfPageCount(directPdfPath);
        expect(appPages).toBeGreaterThan(0);
        expect(appPages).toBe(directPages);

        const info = extractPdfInfo(appPdfPath);
        const directInfo = extractPdfInfo(directPdfPath);
        expect(info.pages).toBe(appPages);

        // Accents: app PDF must preserve every accent that LibreOffice itself
        // extracts from the same PF docx (field-refresh losses are LO-side).
        const plain = documentPlainText(document);
        const accents = ['é', 'è', 'à', 'ù', 'ô', 'É', 'ç'].filter((ch) => plain.includes(ch));
        for (const ch of accents) {
          if (directInfo.text.includes(ch)) {
            expect(info.text, `accent ${ch} present in LO-direct but missing in app PDF`).toContain(
              ch,
            );
          }
        }
        // Stable body runs (no field / rawXml) must still round-trip accents.
        const stable = document.body
          .filter((b): b is Paragraph => b.type === 'paragraph')
          .flatMap((p) =>
            p.runs
              .filter((r) => r.field === undefined && r.rawXml === undefined)
              .map((r) => r.text),
          )
          .join('');
        const stableAccents = accents.filter((ch) => stable.includes(ch));
        if (stableAccents.length > 0) {
          expect(
            stableAccents.some((ch) => info.text.includes(ch)),
            `stable accents lost; need=${stableAccents.join('')} sample=${info.text.slice(0, 160)}`,
          ).toBe(true);
        }

        const headings = collectHeadings(document, 9);
        if (headings.length > 0) {
          expect(info.outlines).toBeGreaterThan(0);
          const latin = new TextDecoder('latin1').decode(appPdfBytes);
          expect(latin).toContain('/Outlines');
        }

        if (hasPageNumberFields(document)) {
          expect(info.text).toMatch(/Page\s*\d+/i);
          const pairs = [...info.text.matchAll(/Page\s*(\d+)\s*sur\s*(\d+)/gi)];
          for (const m of pairs) {
            const n = Number(m[1]);
            const mTotal = Number(m[2]);
            expect(n).toBeGreaterThan(0);
            expect(mTotal).toBe(info.pages);
            expect(n).toBeLessThanOrEqual(mTotal);
          }
        }

        const hfTexts = sectionHeaderFooterTexts(document);
        for (const hf of hfTexts) {
          // Use a stable token (≥4 letters/digits) from each HF when present.
          const token = hf.replace(/\s+/g, ' ').trim().slice(0, 24);
          const probe = token.split(/\s+/).find((w) => /[A-Za-zÀ-ÿ]{3,}/.test(w));
          if (probe !== undefined) {
            expect(
              info.text.includes(probe) || info.text.toLowerCase().includes(probe.toLowerCase()),
              `header/footer token missing in PDF: ${probe}`,
            ).toBe(true);
          }
        }

        if (document.sections.some((s) => s.pageSetup.orientation === 'landscape')) {
          expect(info.landscapePages).toBeGreaterThan(0);
        }

        if (hasEquations(document)) {
          // OMML rendered by LO — expect math-ish glyphs or residual formula text.
          expect(info.text.length).toBeGreaterThan(10);
          expect(
            /[=∫∑√×÷]|E\s*=\s*mc|dx|matrix|formule/i.test(info.text) ||
              info.text.includes('²') ||
              info.text.includes('x2'),
          ).toBe(true);
        }

        const notes = footnoteTexts(document);
        for (const note of notes) {
          const probe = note.split(/\s+/).find((w) => /[A-Za-zÀ-ÿ]{4,}/.test(w));
          if (probe !== undefined) {
            expect(
              info.text.includes(probe) || info.text.toLowerCase().includes(probe.toLowerCase()),
              `footnote token missing: ${probe}`,
            ).toBe(true);
          }
        }
      },
    );
  }
});

const openCheckScript = path.join(root, 'tools/word/open-check.applescript');

/**
 * Open a PF docx in Word with a hard 40s cap.
 * On hang: `pkill -9 -x "Microsoft Word"` is allowed (audit 7), then continue.
 * Never closes documents Word had open before the test started.
 */
function openCheckWithTimeout(
  docxPath: string,
  expectedName: string,
  timeoutMs = 40_000,
): { ok: boolean; detail: string } {
  const check = spawnSync('osascript', [openCheckScript, docxPath], {
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  if (check.error && (check.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
    spawnSync('pkill', ['-9', '-x', 'Microsoft Word'], { encoding: 'utf8' });
    return { ok: false, detail: `TIMEOUT ${String(timeoutMs)}ms (Word frozen; pkill issued)` };
  }
  const out = (check.stdout || '').trim();
  if (check.status === 0 && out.startsWith('ok|')) {
    return { ok: true, detail: out };
  }
  closeWordDocumentsByName([expectedName]);
  return { ok: false, detail: out || check.stderr || `exit ${String(check.status)}` };
}

describe('corpus Word open (PAGEFORGE_VERIFY_WORD=1)', () => {
  it('Word opens every PF round-trip without repair dialog (40s cap)', { timeout: 600_000 }, () => {
    if (!runWord || !existsSync(wordApp)) {
      expect(runWord ? existsSync(wordApp) : true).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const openedNames: string[] = [];
    const failures: string[] = [];

    const probe = spawnSync(
      'osascript',
      [
        '-e',
        'tell application "Microsoft Word" to try\n' +
          'return name of every document as text\n' +
          'on error errMsg\n' +
          'return "ERR:" & errMsg\n' +
          'end try',
      ],
      { encoding: 'utf8', timeout: 30_000 },
    );
    const preexisting = (probe.stdout || '').trim();
    if (preexisting.startsWith('ERR:')) {
      expect(
        false,
        `Word not responding (probable modal from another document): ${preexisting}. ` +
          'This test never closes documents it did not open.',
      ).toBe(true);
      return;
    }

    try {
      for (const file of files) {
        const srcPath = path.join(corpusDir, file);
        const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
        const pfName = `pf-eq-${file}`;
        const pfPath = path.join(cache, pfName);
        const { bytes } = writeDocument(document);
        const schema = validateDocxSchema(bytes);
        if (!schema.ok) {
          failures.push(`${pfName}: schema ${schema.issues.map((i) => i.message).join('; ')}`);
          continue;
        }
        writeFileSync(pfPath, bytes);
        openedNames.push(pfName);

        const result = openCheckWithTimeout(pfPath, pfName, 40_000);
        if (!result.ok) {
          failures.push(`${pfName}: ${result.detail}`);
          if (
            result.detail.includes('refuse to touch it') ||
            result.detail.includes('probable modal')
          ) {
            break;
          }
        }
      }
    } finally {
      closeWordDocumentsByName(openedNames);
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
