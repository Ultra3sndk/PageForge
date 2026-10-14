import { describe, expect, it } from 'vitest';

import { documentFromPlainText, documentPlainText, setParagraphStyle } from '@pageforge/model';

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
});
