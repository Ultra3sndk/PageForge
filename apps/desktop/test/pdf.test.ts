import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { readDocument, writeDocument } from '@pageforge/docx-io';
import {
  collectHeadings,
  documentFromPlainText,
  setParagraphStyle,
  setWatermark,
  type DocumentModel,
} from '@pageforge/model';

import {
  clearOrphanSofficeLock,
  docxBytesToPdf,
  findSoffice,
  LibreOfficeMissingError,
  LIBREOFFICE_DOWNLOAD_URL,
  readSofficeLockPid,
  SOFFICE_LOCK_PATH,
} from '../src/main/libreoffice-pdf.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');

const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE !== '0';

function documentXmlFromDocx(filePath: string): string {
  const r = spawnSync('unzip', ['-p', filePath, 'word/document.xml'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(r.stderr || `unzip failed for ${filePath}`);
  return r.stdout;
}

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import pypdf'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

function extractPdf(pdfPath: string): {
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

function sofficeIsAvailable(): boolean {
  try {
    return findSoffice() !== undefined;
  } catch {
    return false;
  }
}

const loEnabled = runLo && sofficeIsAvailable();

/** Prefer pdftotext (poppler); fall back to pypdf so the suite stays green. */
function pdfPlainText(pdfPath: string): string {
  const viaCli = spawnSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
  if (viaCli.status === 0 && typeof viaCli.stdout === 'string') {
    return viaCli.stdout;
  }
  const py =
    'from pypdf import PdfReader\n' +
    `r=PdfReader(${JSON.stringify(pdfPath)})\n` +
    'print("".join((p.extract_text() or "") for p in r.pages))\n';
  const r = spawnSync(pythonBin(), ['-c', py], { encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(
      `pdftotext unavailable (${viaCli.stderr || viaCli.error?.message || 'missing'}) ` +
        `and pypdf failed: ${r.stderr || r.stdout}`,
    );
  }
  return r.stdout;
}

/** Corpus docs with mixed REF (text + field + text) — selected by OOXML, not by name. */
function corpusWithMixedRef(): string[] {
  const out: string[] = [];
  for (const name of readdirSync(corpusDir).filter((n) => n.endsWith('.docx'))) {
    let xml: string;
    try {
      xml = documentXmlFromDocx(path.join(corpusDir, name));
    } catch {
      continue;
    }
    if (!/\bREF\s+_/.test(xml)) continue;
    if (
      /<w:t[^>]*>[^<]+<\/w:t><\/w:r><w:r[^>]*>\s*<w:fldChar[^>]*w:fldCharType="begin"/.test(xml) &&
      /w:fldCharType="end"\/>\s*<\/w:r><w:r[^>]*>\s*<w:t/.test(xml)
    ) {
      out.push(name);
    }
  }
  return out;
}

describe('LibreOffice PDF export', () => {
  it('findSoffice / missing error expose download URL', () => {
    expect(LIBREOFFICE_DOWNLOAD_URL).toContain('libreoffice.org');
    const err = new LibreOfficeMissingError();
    expect(err.code).toBe('LIBREOFFICE_MISSING');
    expect(err.downloadUrl).toBe(LIBREOFFICE_DOWNLOAD_URL);
  });

  it('PAGEFORGE_SOFFICE invalide échoue clairement (pas de repli silencieux)', () => {
    const prev = process.env.PAGEFORGE_SOFFICE;
    process.env.PAGEFORGE_SOFFICE = '/nonexistent/pageforge-soffice-test';
    try {
      expect(() => findSoffice()).toThrow(LibreOfficeMissingError);
      try {
        findSoffice();
      } catch (e) {
        expect(e).toBeInstanceOf(LibreOfficeMissingError);
        expect((e as Error).message).toMatch(/PAGEFORGE_SOFFICE/);
        expect((e as Error).message).toMatch(/invalide/);
      }
    } finally {
      if (prev === undefined) delete process.env.PAGEFORGE_SOFFICE;
      else process.env.PAGEFORGE_SOFFICE = prev;
    }
  });

  it('supprime un verrou soffice orphelin (PID mort) et protège un PID vivant', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pageforge-lock-test-'));
    const lockPath = path.join(dir, 'pageforge-soffice.lock');
    try {
      writeFileSync(lockPath, '999999999\n'); // unlikely live PID
      expect(clearOrphanSofficeLock(lockPath)).toBe(true);
      expect(() => readFileSync(lockPath)).toThrow();
      // Recreate orphan then clear again
      writeFileSync(lockPath, '999999999\n');
      expect(clearOrphanSofficeLock(lockPath)).toBe(true);

      // Live PID must not be cleared
      writeFileSync(lockPath, `${String(process.pid)}\n`);
      expect(readSofficeLockPid(lockPath)).toBe(process.pid);
      expect(clearOrphanSofficeLock(lockPath)).toBe(false);
      expect(readSofficeLockPid(lockPath)).toBe(process.pid);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      clearOrphanSofficeLock(SOFFICE_LOCK_PATH);
    }
  });

  it.skipIf(!loEnabled)(
    'PDF LibreOffice (pdftotext): corpus REF mixtes sans « Error »',
    { timeout: 300_000 },
    async () => {
      const files = corpusWithMixedRef();
      expect(files.length).toBeGreaterThanOrEqual(2);
      const workDir = mkdtempSync(path.join(tmpdir(), 'pageforge-pdftest-'));
      try {
        for (const name of files) {
          const src = new Uint8Array(readFileSync(path.join(corpusDir, name)));
          const { document } = readDocument(src);
          const { bytes: docx } = writeDocument(document);
          const pdf = await docxBytesToPdf(docx);
          const pdfPath = path.join(workDir, `ref-mixed-${name}.pdf`);
          writeFileSync(pdfPath, pdf);
          const text = pdfPlainText(pdfPath);
          expect(text, name).not.toMatch(/Error/i);
          // Model-driven assertion (Rule 9): verify the REF field's expected target text appears.
          const refRun = document.body
            .flatMap((b) => (b.type === 'paragraph' ? b.runs : []))
            .find((r) => /^REF\b/i.test(r.field?.instruction ?? ''));
          const expectedToken = (refRun?.text ?? refRun?.field?.result ?? '')
            .trim()
            .split(/\s+/)
            .find((w) => w.length >= 4);
          if (expectedToken !== undefined) {
            expect(text, name).toContain(expectedToken);
          }
        }
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(!loEnabled)(
    'docx → PDF: accents, bookmarks, headers, footnotes, page fields',
    { timeout: 180_000 },
    async () => {
      const doc: DocumentModel = {
        ...documentFromPlainText('x'),
        styles: [
          { id: 'Heading1', name: 'Heading 1', kind: 'paragraph', outlineLevel: 1 },
          { id: 'Normal', name: 'Normal', kind: 'paragraph' },
        ],
        body: [
          {
            type: 'paragraph',
            styleId: 'Heading1',
            runs: [{ text: 'Révisions — café' }],
          },
          {
            type: 'paragraph',
            styleId: 'Normal',
            runs: [
              { text: 'été naïve' },
              { text: '', noteRef: { kind: 'footnote', id: 'fn1' } },
            ],
          },
          { type: 'pageBreak' },
          {
            type: 'paragraph',
            styleId: 'Normal',
            runs: [{ text: 'Page deux' }],
          },
        ],
        footnotes: [
          {
            id: 'fn1',
            blocks: [
              { type: 'paragraph', runs: [{ text: 'Source : rapport interne 2026.' }] },
            ],
          },
        ],
        sections: [
          {
            pageSetup: {
              widthTwips: 12240,
              heightTwips: 15840,
              orientation: 'portrait',
              margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
            },
            header: { blocks: [{ type: 'paragraph', runs: [{ text: 'En-tête impair' }] }] },
            footer: {
              blocks: [
                {
                  type: 'paragraph',
                  runs: [
                    { text: 'Page ' },
                    { text: '1', field: { instruction: 'PAGE', result: '1' } },
                    { text: ' sur ' },
                    { text: '2', field: { instruction: 'NUMPAGES', result: '2' } },
                  ],
                },
              ],
            },
          },
        ],
      };
      expect(collectHeadings(doc).length).toBeGreaterThan(0);
      const bytes = await docxBytesToPdf(writeDocument(doc).bytes);
      const workDir = mkdtempSync(path.join(tmpdir(), 'pageforge-pdftest-'));
      try {
        const pdfPath = path.join(workDir, 'lo-accents.pdf');
        writeFileSync(pdfPath, bytes);

        const latin = new TextDecoder('latin1').decode(bytes);
        expect(latin.startsWith('%PDF-1')).toBe(true);

        const info = extractPdf(pdfPath);
        expect(info.pages).toBeGreaterThanOrEqual(2);
        expect(info.text).toContain('Révisions');
        expect(info.text).toContain('café');
        expect(info.text).toContain('été');
        expect(info.text).toMatch(/naïve|naive/);
        expect(info.text).toMatch(/En-tête|impair/);
        expect(info.text).toContain('Source');
        expect(info.text).toMatch(/Page\s*\d+/i);
        expect(
          /sur\s*\d+/i.test(info.text) || /Page\s*\d{2,}/i.test(info.text),
        ).toBe(true);
        expect(info.outlines).toBeGreaterThan(0);
        expect(info.outlineTitles.some((t) => /Révisions|café/i.test(t))).toBe(true);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(!loEnabled)(
    'docx → PDF: landscape MediaBox when section is landscape',
    { timeout: 180_000 },
    async () => {
      const doc: DocumentModel = {
        ...documentFromPlainText('Paysage'),
        body: [
          {
            type: 'paragraph',
            styleId: 'Normal',
            runs: [{ text: 'Section paysage' }],
          },
        ],
        sections: [
          {
            pageSetup: {
              widthTwips: 15840,
              heightTwips: 12240,
              orientation: 'landscape',
              margins: { top: 720, right: 720, bottom: 720, left: 720 },
            },
          },
        ],
      };
      const bytes = await docxBytesToPdf(writeDocument(doc).bytes);
      const workDir = mkdtempSync(path.join(tmpdir(), 'pageforge-pdftest-'));
      try {
        const pdfPath = path.join(workDir, 'lo-landscape.pdf');
        writeFileSync(pdfPath, bytes);
        const info = extractPdf(pdfPath);
        expect(info.landscapePages).toBeGreaterThan(0);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(!loEnabled)(
    'repeated exports succeed and clean up temporary directories',
    { timeout: 180_000 },
    async () => {
      const beforeTempDirs = new Set(
        readdirSync(tmpdir()).filter((n) => n.startsWith('pageforge-pdf-')),
      );
      let doc = documentFromPlainText('Export répété café');
      doc = setParagraphStyle(doc, 0, 'Heading1');
      const { bytes: docx } = writeDocument(doc);
      const a = await docxBytesToPdf(docx);
      const b = await docxBytesToPdf(docx);
      expect(a.byteLength).toBeGreaterThan(100);
      expect(b.byteLength).toBeGreaterThan(100);
      expect(new TextDecoder('latin1').decode(a).startsWith('%PDF-1')).toBe(true);
      expect(new TextDecoder('latin1').decode(b).startsWith('%PDF-1')).toBe(true);

      const leaked = readdirSync(tmpdir()).filter(
        (n) => n.startsWith('pageforge-pdf-') && !beforeTempDirs.has(n),
      );
      expect(leaked).toEqual([]);
    },
  );

  it.skipIf(!loEnabled)(
    'docx → PDF: renders VML WordArt text watermark visibly via LibreOffice',
    { timeout: 180_000 },
    async () => {
      const plain = documentFromPlainText('Document interne important');
      const withWm = setWatermark(plain, 0, {
        kind: 'text',
        text: 'CONFIDENTIEL',
        color: 'C0C0C0',
        rotationDeg: -45,
        opacity: 0.35,
      });
      const plainPdf = await docxBytesToPdf(writeDocument(plain).bytes);
      const wmPdf = await docxBytesToPdf(writeDocument(withWm).bytes);
      // LibreOffice renders VML WordArt as a transparent vector Form XObject (non-selectable paths).
      expect(wmPdf.byteLength).toBeGreaterThan(plainPdf.byteLength + 1000);
      const workDir = mkdtempSync(path.join(tmpdir(), 'pageforge-pdftest-'));
      try {
        const pdfPath = path.join(workDir, 'lo-watermark.pdf');
        writeFileSync(pdfPath, wmPdf);
        const text = pdfPlainText(pdfPath);
        expect(text).toContain('Document interne important');
        const streamRes = spawnSync(
          pythonBin(),
          [
            '-c',
            'import sys; from pypdf import PdfReader; ' +
              'r = PdfReader(sys.argv[1]); ' +
              'data = r.pages[0].get_contents().get_data().decode("latin1", "ignore"); ' +
              'print(data)',
            pdfPath,
          ],
          { encoding: 'utf8' },
        );
        expect(streamRes.status).toBe(0);
        const streamInfo = streamRes.stdout;
        // Verify transparency ExtGState + Form XObject drawing the #C0C0C0 (0.7529) WordArt.
        expect(streamInfo).toMatch(/0\.75\d+ 0\.75\d+ 0\.75\d+ rg/);
        expect(streamInfo).toMatch(/\/\S+ gs \/\S+ Do/);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
  );
});
