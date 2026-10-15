import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  setParagraphStyle,
  type DocumentModel,
} from '@pageforge/model';

import {
  buildPrintJob,
  documentToPrintHtml,
} from '../src/renderer/document-html.js';
import { documentToPdf, pdfBookmarkTitles } from '../src/pdf/pdf-lib-export.js';
import { electronAvailable, printJobToPdfBytes } from './print-pdf-helper.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import pypdf'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

describe('PDF export with bookmarks and links', () => {
  it('emits PDF header, Unicode text, bookmarks and URI link annotations (pdf-lib)', async () => {
    let doc: DocumentModel = documentFromPlainText('Révisions — café');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = {
      ...doc,
      body: [
        ...doc.body,
        {
          type: 'paragraph',
          styleId: 'Normal',
          runs: [{ text: 'See ' }, { text: 'site', link: 'https://example.com' }],
        },
        { type: 'pageBreak' },
        {
          type: 'paragraph',
          styleId: 'Normal',
          runs: [{ text: 'Page deux avec accents: été' }],
        },
      ],
    };
    expect(pdfBookmarkTitles(doc)).toContain('Révisions — café');
    const bytes = await documentToPdf(doc, { bookmarks: true, links: true });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1')).toBe(true);
    expect(text).toContain('/Outlines');
    expect(text).toContain('/Type /Annot');
    expect(text).toContain('https://example.com');
    expect(text).toContain('%%EOF');
    expect(text).not.toContain('/Next 0 0 R');

    const cache = path.join(root, '.cache', 'pdf-test');
    mkdirSync(cache, { recursive: true });
    const pdfPath = path.join(cache, 'accents-pdflib.pdf');
    writeFileSync(pdfPath, bytes);

    const pyScript =
      'from pypdf import PdfReader\n' +
      `r=PdfReader(${JSON.stringify(pdfPath)})\n` +
      'assert len(r.pages)>=2, len(r.pages)\n' +
      'text="".join((p.extract_text() or "") for p in r.pages)\n' +
      'assert "Révisions" in text or "Revisions" in text, text[:300]\n' +
      'assert "café" in text or "cafe" in text, text[:300]\n' +
      'assert "été" in text or "ete" in text, text[:300]\n' +
      'assert len(r.outline)>=1\n' +
      'print("OK", len(r.pages), len(r.outline))\n';
    const py = spawnSync(pythonBin(), ['-c', pyScript], { encoding: 'utf8' });
    expect(py.status, py.stderr || py.stdout).toBe(0);
    expect(py.stdout).toContain('OK');
  });

  it('print HTML preserves French accents for Chromium printToPDF', () => {
    const doc = documentFromPlainText('Révisions — café naïve');
    const html = documentToPrintHtml(doc);
    expect(html).toContain('Révisions');
    expect(html).toContain('café');
    expect(html).toContain('naïve');
    expect(html).toContain('charset="utf-8"');
    expect(html).toMatch(/Révisions/);
    expect(html.indexOf('Révisions')).toBeGreaterThan(html.indexOf('<body'));
  });

  it('print HTML uses h1-h6, MathML, headers and footnotes', () => {
    const doc: DocumentModel = {
      ...documentFromPlainText('Titre'),
      styles: [
        { id: 'Heading1', name: 'Heading 1', kind: 'paragraph', outlineLevel: 1 },
        { id: 'Normal', name: 'Normal', kind: 'paragraph' },
      ],
      body: [
        {
          type: 'paragraph',
          styleId: 'Heading1',
          runs: [{ text: 'Chapitre un' }],
        },
        {
          type: 'equation',
          linear: 'a/b',
          omml: '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>',
        },
        {
          type: 'paragraph',
          styleId: 'Normal',
          runs: [
            { text: 'Voir note' },
            { text: '', noteRef: { kind: 'footnote', id: 'fn1' } },
          ],
        },
        {
          type: 'paragraph',
          styleId: 'Normal',
          runs: [
            { text: 'Avant ' },
            { text: '', break: 'page' },
            { text: 'Après' },
          ],
        },
      ],
      footnotes: [
        {
          id: 'fn1',
          blocks: [{ type: 'paragraph', runs: [{ text: 'Source : rapport interne 2026.' }] }],
        },
      ],
      sections: [
        {
          pageSetup: {
            widthTwips: 11906,
            heightTwips: 16838,
            orientation: 'portrait',
            margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
          header: { blocks: [{ type: 'paragraph', runs: [{ text: 'En-tête impair' }] }] },
          footer: {
            blocks: [
              {
                type: 'paragraph',
                runs: [
                  { text: 'Page ', field: { instruction: 'PAGE', result: '1' } },
                  { text: ' sur ', field: { instruction: 'NUMPAGES', result: '1' } },
                ],
              },
            ],
          },
        },
      ],
    };
    const html = documentToPrintHtml(doc);
    expect(html).toContain('<h1');
    expect(html).toContain('Chapitre un');
    expect(html).toContain('<math');
    expect(html).toContain('<mfrac');
    expect(html).toContain('Source : rapport interne 2026.');
    expect(html).toContain('pf-page-break');
    const job = buildPrintJob(doc);
    expect(job.displayHeaderFooter).toBe(true);
    expect(job.headerTemplate).toContain('En-tête');
    expect(job.footerTemplate).toContain('pageNumber');
    expect(job.footerTemplate).toContain('totalPages');
    expect(job.footerTemplate).toContain('Page ');
    expect(job.footerTemplate).toContain('sur ');
    // No stale digits and no duplicated Chromium counters.
    expect(job.footerTemplate).not.toMatch(/Page\s+\d/);
    expect((job.footerTemplate.match(/class="pageNumber"/g) ?? []).length).toBe(1);
    expect((job.footerTemplate.match(/class="totalPages"/g) ?? []).length).toBe(1);
  });

  it(
    'printToPDF path: accents, bookmarks, headers, footnotes',
    { timeout: 120_000 },
    () => {
      if (!electronAvailable()) {
        expect(electronAvailable()).toBe(true);
        return;
      }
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
            footer: { blocks: [{ type: 'paragraph', runs: [{ text: 'Pied' }] }] },
          },
        ],
      };
      const job = buildPrintJob(doc);
      const bytes = printJobToPdfBytes(job, 'unit-accents');
      const cache = path.join(root, '.cache', 'pdf-test');
      mkdirSync(cache, { recursive: true });
      const pdfPath = path.join(cache, 'print-accents.pdf');
      writeFileSync(pdfPath, bytes);

      const latin = new TextDecoder('latin1').decode(bytes);
      expect(latin.startsWith('%PDF-1')).toBe(true);
      expect(latin).toContain('/Outlines');

      const pyScript =
        'from pypdf import PdfReader\n' +
        `r=PdfReader(${JSON.stringify(pdfPath)})\n` +
        'assert len(r.pages)>=2, len(r.pages)\n' +
        'text="".join((p.extract_text() or "") for p in r.pages)\n' +
        'assert "Révisions" in text, repr(text[:400])\n' +
        'assert "café" in text, repr(text[:400])\n' +
        'assert "été" in text, repr(text[:400])\n' +
        'assert "naïve" in text or "naive" in text, repr(text[:400])\n' +
        'assert "En-tête" in text or "impair" in text, repr(text[:400])\n' +
        'assert "Source" in text, repr(text[:400])\n' +
        'assert "No Reference" not in text, repr(text[:400])\n' +
        'assert len(r.outline)>=1, r.outline\n' +
        'title=r.outline[0].title if hasattr(r.outline[0],"title") else r.outline[0][0]\n' +
        'assert "Révisions" in title or "Revisions" in title or "café" in title or "cafe" in title, title\n' +
        'assert not str(title).startswith("/"), title\n' +
        'print("OK", len(r.pages), len(r.outline), text[:80])\n';
      const py = spawnSync(pythonBin(), ['-c', pyScript], { encoding: 'utf8' });
      expect(py.status, py.stderr || py.stdout).toBe(0);
      expect(py.stdout).toContain('OK');
    },
  );

  it('print HTML omml is single MathML (no double flat text) with nary/matrix', () => {
    const doc: DocumentModel = {
      ...documentFromPlainText('x'),
      body: [
        {
          type: 'equation',
          linear: 'sum',
          omml:
            '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
            '<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr>' +
            '<m:sub><m:r><m:t>i=1</m:t></m:r></m:sub>' +
            '<m:sup><m:r><m:t>n</m:t></m:r></m:sup>' +
            '<m:e><m:r><m:t>i</m:t></m:r></m:e></m:nary></m:oMath>',
        },
        {
          type: 'paragraph',
          runs: [
            {
              text: 'i=1ni',
              rawXml:
                '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
                '<m:nary><m:naryPr><m:chr m:val="∫"/></m:naryPr>' +
                '<m:sub><m:r><m:t>0</m:t></m:r></m:sub>' +
                '<m:sup><m:r><m:t>1</m:t></m:r></m:sup>' +
                '<m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary></m:oMath>',
            },
          ],
        },
      ],
    };
    const html = documentToPrintHtml(doc);
    expect(html).toContain('<munderover');
    expect(html).toContain('∑');
    expect(html).toContain('∫');
    // Flat run text must not be emitted alongside MathML.
    expect(html).not.toContain('>i=1ni<');
  });

  it(
    'printToPDF path: landscape MediaBox when section is landscape',
    { timeout: 120_000 },
    () => {
      if (!electronAvailable()) {
        expect(electronAvailable()).toBe(true);
        return;
      }
      const doc: DocumentModel = {
        ...documentFromPlainText('Paysage'),
        body: [
          {
            type: 'paragraph',
            styleId: 'Normal',
            runs: [{ text: 'Section paysage' }],
            sectionEndIndex: 0,
          },
          {
            type: 'paragraph',
            styleId: 'Normal',
            runs: [{ text: 'Encore paysage' }],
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
      const job = buildPrintJob(doc);
      const bytes = printJobToPdfBytes(job, 'unit-landscape');
      const cache = path.join(root, '.cache', 'pdf-test');
      mkdirSync(cache, { recursive: true });
      const pdfPath = path.join(cache, 'print-landscape.pdf');
      writeFileSync(pdfPath, bytes);

      const pyScript =
        'from pypdf import PdfReader\n' +
        `r=PdfReader(${JSON.stringify(pdfPath)})\n` +
        'assert len(r.pages)>=1\n' +
        'box=r.pages[0].mediabox\n' +
        'w,h=float(box.width),float(box.height)\n' +
        'assert w>h, (w,h)\n' +
        'print("OK", w, h)\n';
      const py = spawnSync(pythonBin(), ['-c', pyScript], { encoding: 'utf8' });
      expect(py.status, py.stderr || py.stdout).toBe(0);
      expect(py.stdout).toContain('OK');
    },
  );
});
