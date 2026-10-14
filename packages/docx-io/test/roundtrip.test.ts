import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  documentPlainText,
  formatParagraphRuns,
  setParagraphAlign,
  setParagraphStyle,
  type DocumentModel,
} from '@pageforge/model';

import { isLossless, readDocument, writeDocument } from '../src/index.js';

describe('docx round-trip', () => {
  it('preserves plain paragraphs', () => {
    const source = documentFromPlainText('Hello\nWorld', 'Demo');
    const { bytes, report: writeReport } = writeDocument(source);
    expect(writeReport.preserved).toContain('paragraphs');
    const { document, report: readReport } = readDocument(bytes);
    expect(documentPlainText(document)).toBe('Hello\nWorld');
    expect(document.meta.title).toBe('Demo');
    expect(readReport.preserved).toContain('paragraphs');
  });

  it('preserves bold, style and alignment', () => {
    let source: DocumentModel = documentFromPlainText('Title');
    source = setParagraphStyle(source, 0, 'Heading1');
    source = setParagraphAlign(source, 0, 'center');
    source = formatParagraphRuns(source, 0, { bold: true, italic: true, underline: true });
    const { bytes } = writeDocument(source);
    const { document } = readDocument(bytes);
    const block = document.body[0];
    expect(block?.type).toBe('paragraph');
    if (block?.type !== 'paragraph') return;
    expect(block.styleId).toBe('Heading1');
    expect(block.align).toBe('center');
    expect(block.runs[0]?.bold).toBe(true);
    expect(block.runs[0]?.italic).toBe(true);
    expect(block.runs[0]?.underline).toBe(true);
  });

  it('marks macros as dropped and does not claim lossless when images degrade', () => {
    const source = documentFromPlainText('x');
    source.body.push({ type: 'image', mediaId: 'm1', alt: 'pic' });
    const { report } = writeDocument(source);
    expect(report.dropped).toContain('macros');
    expect(report.degraded).toContain('images');
    expect(isLossless(report)).toBe(false);
  });
});
