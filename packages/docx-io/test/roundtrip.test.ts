import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  documentPlainText,
  formatParagraphRuns,
  insertImage,
  setParagraphAlign,
  setParagraphStyle,
  TINY_PNG_BASE64,
  type DocumentModel,
} from '@pageforge/model';

import {
  EncryptedDocumentError,
  isLossless,
  isOleCompoundFile,
  readDocument,
  writeDocument,
} from '../src/index.js';
import { unzip, zip } from '../src/zip.js';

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

  it('is lossless for plain macro-free documents and reports missing media as degraded', () => {
    const plain = documentFromPlainText('x');
    const plainOut = writeDocument(plain);
    expect(plainOut.report.dropped).not.toContain('macros');
    expect(isLossless(plainOut.report)).toBe(true);

    const broken = documentFromPlainText('x');
    broken.body.push({ type: 'image', mediaId: 'missing-media', alt: 'pic' });
    const withValidToo = insertImage(broken, {
      at: 2,
      dataBase64: TINY_PNG_BASE64,
      alt: 'ok',
    });
    const { report } = writeDocument(withValidToo);
    // Monotonicity: a later preserved image must NOT erase the earlier degraded image.
    expect(report.degraded).toContain('images');
    expect(report.preserved).not.toContain('images');
    expect(isLossless(report)).toBe(false);
  });

  it('marks macros as dropped only when the package actually contains VBA macros', () => {
    const { bytes } = writeDocument(documentFromPlainText('Macro host'));
    const entries = unzip(bytes);
    entries['word/vbaProject.bin'] = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]);
    const macroDocx = zip(entries);

    const { report } = readDocument(macroDocx);
    expect(report.dropped).toContain('macros');
    expect(isLossless(report)).toBe(false);
  });

  it('rejects malformed word/document.xml instead of silently returning an empty document', () => {
    const { bytes } = writeDocument(documentFromPlainText('Valid'));
    const entries = unzip(bytes);
    entries['word/document.xml'] = new TextEncoder().encode('<w:document><w:body><w:p></w:document>');
    const corrupt = zip(entries);

    expect(() => readDocument(corrupt)).toThrow();
  });

  it('detects password-protected / encrypted OLE .docx files with EncryptedDocumentError', () => {
    const oleMagic = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    expect(isOleCompoundFile(oleMagic)).toBe(true);
    expect(() => readDocument(oleMagic)).toThrow(EncryptedDocumentError);
  });

  it('round-trips paragraph custom tab stops (w:tabs / w:tab) cleanly in OOXML', () => {
    const source: DocumentModel = {
      ...documentFromPlainText('Article\t12,00 EUR'),
      body: [
        {
          type: 'paragraph',
          styleId: 'Normal',
          tabs: [
            { posTwips: 2880, align: 'left' },
            { posTwips: 8640, align: 'right', leader: 'dot' },
          ],
          runs: [{ text: 'Article' }, { text: '', tab: true }, { text: '12,00 EUR' }],
        },
      ],
    };
    const { bytes } = writeDocument(source);
    const { document } = readDocument(bytes);
    const p = document.body[0];
    expect(p?.type).toBe('paragraph');
    if (p?.type !== 'paragraph') return;
    expect(p.tabs).toEqual([
      { posTwips: 2880, align: 'left', leader: undefined },
      { posTwips: 8640, align: 'right', leader: 'dot' },
    ]);
  });

  it('round-trips explicit table border styles (outer / none) via w:tblBorders', () => {
    const source: DocumentModel = {
      ...documentFromPlainText('Tableaux'),
      body: [
        {
          type: 'table',
          borderStyle: 'outer',
          rows: [{ cells: [{ blocks: [{ type: 'paragraph', runs: [{ text: 'Cadre' }] }] }] }],
        },
        {
          type: 'table',
          borderStyle: 'none',
          rows: [{ cells: [{ blocks: [{ type: 'paragraph', runs: [{ text: 'Sans bord' }] }] }] }],
        },
      ],
    };
    const { bytes } = writeDocument(source);
    const { document } = readDocument(bytes);
    const t0 = document.body[0];
    const t1 = document.body[1];
    expect(t0?.type === 'table' && t0.borderStyle).toBe('outer');
    expect(t1?.type === 'table' && t1.borderStyle).toBe('none');
  });

  it('round-trips Palier 4 paragraph borders/shading, table row flags (tblHeader/cantSplit), and custom table borders', () => {
    const source: DocumentModel = {
      ...documentFromPlainText('Palier 4'),
      body: [
        {
          type: 'paragraph',
          styleId: 'Normal',
          keepNext: true,
          keepLines: true,
          border: 'left-accent',
          shading: 'EFF6FF',
          spacing: { before: 240, after: 120 },
          runs: [{ text: 'Encadré pro' }],
        },
        {
          type: 'table',
          borderStyle: 'horizontal',
          borderColor: '1D4ED8',
          borderSizePt: 0.75,
          borderKind: 'dashed',
          rows: [
            {
              isHeader: true,
              cantSplit: true,
              cells: [
                { blocks: [{ type: 'paragraph', runs: [{ text: 'Col 1' }] }], shading: '1E3A8A' },
                { blocks: [{ type: 'paragraph', runs: [{ text: 'Col 2' }] }], shading: '1E3A8A' },
              ],
            },
            {
              cells: [
                { blocks: [{ type: 'paragraph', runs: [{ text: 'A' }] }], vMerge: 'restart' },
                { blocks: [{ type: 'paragraph', runs: [{ text: '10' }] }] },
              ],
            },
            {
              cells: [
                { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }], vMerge: 'continue' },
                { blocks: [{ type: 'paragraph', runs: [{ text: '20' }] }] },
              ],
            },
          ],
        },
      ],
    };
    const { bytes } = writeDocument(source);
    const { document } = readDocument(bytes);
    const p = document.body[0];
    expect(p?.type).toBe('paragraph');
    if (p?.type === 'paragraph') {
      expect(p.keepNext).toBe(true);
      expect(p.keepLines).toBe(true);
      expect(p.border).toBe('left-accent');
      expect(p.shading).toBe('EFF6FF');
      expect(p.spacing?.before).toBe(240);
      expect(p.spacing?.after).toBe(120);
    }
    const tbl = document.body[1];
    expect(tbl?.type).toBe('table');
    if (tbl?.type === 'table') {
      expect(tbl.borderStyle).toBe('horizontal');
      expect(tbl.borderColor).toBe('1D4ED8');
      expect(tbl.borderSizePt).toBe(0.75);
      expect(tbl.borderKind).toBe('dashed');
      expect(tbl.rows[0]?.isHeader).toBe(true);
      expect(tbl.rows[0]?.cantSplit).toBe(true);
      expect(tbl.rows[1]?.cells[0]?.vMerge).toBe('restart');
      expect(tbl.rows[2]?.cells[0]?.vMerge).toBe('continue');
    }
  });
});
