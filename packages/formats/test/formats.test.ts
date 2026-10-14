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

  it('round-trips markdown headings and emphasis', () => {
    const md = '# Title\nHello **world**';
    const doc = readMarkdown(md);
    expect(doc.body[0]).toMatchObject({ styleId: 'Heading1' });
    const out = writeMarkdown(doc);
    expect(out.startsWith('# Title')).toBe(true);
    expect(out).toContain('**world**');
  });

  it('round-trips html paragraphs', () => {
    const doc = readHtml('<html><body><h1>Hi</h1><p>There</p></body></html>');
    expect(documentPlainText(doc)).toContain('Hi');
    expect(writeHtml(doc)).toContain('<h1>');
  });

  it('writes and reads rtf text', () => {
    const doc = documentFromPlainText('Café');
    const rtf = writeRtf(doc);
    expect(rtf.startsWith('{\\rtf1')).toBe(true);
    expect(documentPlainText(readRtf(rtf))).toContain('Caf');
  });

  it('writes and reads odt paragraphs', () => {
    let doc = documentFromPlainText('Hello ODT');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    const bytes = writeOdt(doc);
    const round = readOdt(bytes);
    expect(documentPlainText(round)).toContain('Hello ODT');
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
