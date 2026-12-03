import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  createEmptyDocument,
  documentFromPlainText,
  documentPlainText,
  setParagraphStyle,
  type DocumentModel,
} from '@pageforge/model';

import {
  readHtml,
  readMarkdown,
  readOdt,
  readRtf,
  readTxt,
  writeHtml,
  writeMarkdown,
  writeOdt,
  writeRtf,
  writeTxt,
} from '../src/index.js';

describe('formats', () => {
  it('round-trips plain text', () => {
    const doc = documentFromPlainText('a\nb');
    expect(writeTxt(doc)).toBe('a\nb');
    expect(documentPlainText(readTxt('a\nb'))).toBe('a\nb');
  });

  it('round-trips markdown headings, emphasis, links, snake_case, and GFM tables', () => {
    const md = [
      '# Title',
      'Hello ***bold italic*** and my_snake_case and [**Docs**](https://example.org)',
      '',
      '| Alpha | Beta |',
      '| --- | --- |',
      '| Gamma | Delta |',
    ].join('\n');
    const doc = readMarkdown(md);
    expect(doc.body[0]).toMatchObject({ styleId: 'Heading1' });
    const p1 = doc.body[1];
    expect(p1?.type).toBe('paragraph');
    if (p1?.type === 'paragraph') {
      expect(p1.runs.some((r) => r.bold === true && r.italic === true && r.text === 'bold italic')).toBe(true);
      expect(p1.runs.some((r) => r.text.includes('my_snake_case') && r.italic !== true)).toBe(true);
      expect(p1.runs.some((r) => r.link === 'https://example.org' && r.bold === true)).toBe(true);
    }
    const tbl = doc.body.find((b) => b.type === 'table');
    expect(tbl?.type).toBe('table');
    if (tbl?.type === 'table') {
      expect(tbl.rows).toHaveLength(2);
      expect(tbl.rows[1]?.cells[1]?.blocks[0]?.type).toBe('paragraph');
    }
    const out = writeMarkdown(doc);
    expect(out.startsWith('# Title')).toBe(true);
    expect(out).toContain('***bold italic***');
    expect(out).toContain('| Alpha | Beta |');
  });

  it('round-trips html paragraphs, grouped lists, formatted links, and sanitizes XSS', () => {
    const html =
      '<html><body><h1>Hi</h1>' +
      '<p onclick=\'alert(1)\'><a href="javascript:alert(1)">Bad</a> ' +
      '<a href="https://example.org"><strong>Good</strong></a> &apos;ok&#33;</p>' +
      '<ul><li>One</li><li>Two</li></ul></body></html>';
    const doc = readHtml(html);
    expect(documentPlainText(doc)).toContain('Hi');
    expect(documentPlainText(doc)).toContain("'ok!");
    const p1 = doc.body[1];
    expect(p1?.type).toBe('paragraph');
    if (p1?.type === 'paragraph') {
      // javascript: href must be stripped; https: href with bold preserved.
      expect(p1.runs.some((r) => r.link?.startsWith('javascript:'))).toBe(false);
      expect(p1.runs.some((r) => r.link === 'https://example.org' && r.bold === true)).toBe(true);
    }
    const out = writeHtml(doc);
    expect(out).toContain('<h1>');
    expect(out).toContain('<ul><li>One</li><li>Two</li></ul>');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('onclick');
  });

  it('writes and reads rtf text accurately without font-table leakage', () => {
    const doc = documentFromPlainText('Café € 🚀\nLigne 2');
    const rtf = writeRtf(doc);
    expect(rtf.startsWith('{\\rtf1')).toBe(true);
    const round = readRtf(rtf);
    expect(documentPlainText(round)).toBe('Café € 🚀\nLigne 2');
    expect(documentPlainText(round)).not.toContain('Calibri');

    // Also verify external RTF with \pard, Windows-1252 hex \'80 (€), and \uc1 fallback skipping.
    const extRtf = "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard\\uc1 Caf\\u233? \\'80\\par Suite}";
    expect(documentPlainText(readRtf(extRtf))).toBe('Café €\nSuite');

    // Verify 2x2 table round-trip in RTF (\trowd / \intbl / \cell / \row).
    const rtfTableDoc = documentWith2x2Table();
    const rtfTableRound = readRtf(writeRtf(rtfTableDoc));
    const tbl = rtfTableRound.body.find((b) => b.type === 'table');
    expect(tbl?.type).toBe('table');
    if (tbl?.type === 'table') {
      expect(tbl.rows).toHaveLength(2);
      expect(tbl.rows[0]?.cells).toHaveLength(2);
      expect(documentPlainText(rtfTableRound)).toContain('Alpha');
      expect(documentPlainText(rtfTableRound)).toContain('Beta');
      expect(documentPlainText(rtfTableRound)).toContain('Gamma');
      expect(documentPlainText(rtfTableRound)).toContain('Delta');
    }
  });

  it('writes and reads odt paragraphs and tables round-trip', () => {
    let doc = documentFromPlainText('Hello ODT');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    const bytes = writeOdt(doc);
    const round = readOdt(bytes);
    expect(documentPlainText(round)).toBe('Hello ODT');
    expect(round.body[0]?.type === 'paragraph' && round.body[0].styleId).toBe('Heading1');

    const tblDoc = documentWith2x2Table();
    const tblRound = readOdt(writeOdt(tblDoc));
    const tbl = tblRound.body.find((b) => b.type === 'table');
    expect(tbl?.type).toBe('table');
    if (tbl?.type === 'table') {
      expect(tbl.rows).toHaveLength(2);
      expect(documentPlainText(tblRound)).toContain('Alpha');
      expect(documentPlainText(tblRound)).toContain('Delta');
    }
  });

  it('exports 2x2 table cell text in odt, rtf, markdown, and html', () => {
    const doc = documentWith2x2Table();

    const odtXml = strFromU8(unzipSync(writeOdt(doc))['content.xml'] ?? new Uint8Array());
    expect(odtXml).toContain('<table:table');
    expect(odtXml).toContain('<table:table-row');
    expect(odtXml).toContain('<table:table-cell');
    for (const label of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
      expect(odtXml).toContain(label);
    }

    const rtf = writeRtf(doc);
    expect(rtf).toContain('\\trowd');
    expect(rtf).toContain('\\cellx');
    expect(rtf).toContain('\\intbl');
    expect(rtf).toContain('\\cell');
    expect(rtf).toContain('\\row');
    for (const label of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
      expect(rtf).toContain(label);
    }

    const md = writeMarkdown(doc);
    expect(md).toContain('| Alpha | Beta |');
    expect(md).toContain('Gamma');
    expect(md).toContain('Delta');

    const html = writeHtml(doc);
    expect(html).toContain('<table>');
    expect(html).toContain('<tr>');
    expect(html).toContain('<td>');
    for (const label of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
      expect(html).toContain(label);
    }
  });
});

function documentWith2x2Table(): DocumentModel {
  const doc = createEmptyDocument('Table export');
  return {
    ...doc,
    body: [
      {
        type: 'table',
        rows: [
          {
            cells: [
              { blocks: [{ type: 'paragraph', runs: [{ text: 'Alpha' }] }] },
              { blocks: [{ type: 'paragraph', runs: [{ text: 'Beta' }] }] },
            ],
          },
          {
            cells: [
              { blocks: [{ type: 'paragraph', runs: [{ text: 'Gamma' }] }] },
              {
                blocks: [
                  { type: 'paragraph', runs: [{ text: 'Line one' }] },
                  { type: 'paragraph', runs: [{ text: 'Delta' }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}
