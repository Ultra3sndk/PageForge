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

import { documentToPrintHtml } from '../src/renderer/document-html.js';
import { documentToPdf, pdfBookmarkTitles } from '../src/pdf/pdf-lib-export.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import pypdf'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

describe('PDF export with bookmarks and links', () => {
  it('emits PDF header, Unicode text, bookmarks and URI link annotations', async () => {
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
    const pdfPath = path.join(cache, 'accents.pdf');
    writeFileSync(pdfPath, bytes);

    const pyScript =
      'from pypdf import PdfReader\n' +
      `r=PdfReader(${JSON.stringify(pdfPath)})\n` +
      'assert len(r.pages)>=2, len(r.pages)\n' +
      'text="".join((p.extract_text() or "") for p in r.pages)\n' +
      'assert any(x in text for x in ("Révisions","Revisions","café","cafe","été","ete")), text[:200]\n' +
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
    // Accents must appear as real Unicode in the HTML body, not entities-only placeholders
    expect(html).toMatch(/Révisions/);
    expect(html.indexOf('Révisions')).toBeGreaterThan(html.indexOf('<body'));
  });

  it('print HTML renders chart SVG and equation MathML', () => {
    const doc: DocumentModel = {
      ...documentFromPlainText('x'),
      body: [
        {
          type: 'equation',
          linear: 'a/b',
          omml: '<m:oMath/>',
        },
        {
          type: 'chart',
          chartType: 'bar',
          title: 'Graphique 1',
          categories: ['A', 'B'],
          series: [{ name: 'S', values: [3, 5] }],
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
    };
    const html = documentToPrintHtml(doc);
    expect(html).toContain('<math');
    expect(html).toContain('<mfrac');
    expect(html).toContain('<svg');
    expect(html).toContain('Graphique 1');
    expect(html).toContain('pf-page-break');
  });
});
