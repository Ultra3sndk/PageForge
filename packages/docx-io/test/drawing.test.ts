import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  insertImage,
  insertShape,
  insertTextBox,
  setDrawingWrap,
  TINY_PNG_BASE64,
} from '@pageforge/model';

import { isLossless, readDocument, writeDocument } from '../src/index.js';
import { unzip, readText } from '../src/zip.js';

describe('DrawingML images, shapes, text boxes', () => {
  it('round-trips a PNG image with binary media', () => {
    let doc = documentFromPlainText('Before');
    doc = insertImage(doc, {
      at: 1,
      dataBase64: TINY_PNG_BASE64,
      alt: 'dot',
      widthPx: 64,
      heightPx: 64,
      wrap: 'inline',
    });
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('images');
    expect(report.degraded).not.toContain('images');

    const entries = unzip(bytes);
    expect(Object.keys(entries).some((p) => p.startsWith('word/media/'))).toBe(true);
    const documentXml = readText(entries, 'word/document.xml') ?? '';
    expect(documentXml).toContain('w:drawing');
    expect(documentXml).toContain('a:blip');

    const { document, report: readReport } = readDocument(bytes);
    expect(readReport.preserved).toContain('images');
    const image = document.body.find((b) => b.type === 'image');
    expect(image?.type).toBe('image');
    if (image?.type !== 'image') return;
    expect(image.alt).toBe('dot');
    expect(image.geometry?.wrap).toBe('inline');
    expect(document.media.some((m) => m.dataBase64.length > 0)).toBe(true);
  });

  it('preserves square wrap on floating shapes', () => {
    let doc = documentFromPlainText('Shape host');
    doc = insertShape(doc, { at: 1, shapeType: 'ellipse', wrap: 'square', fill: 'FF0000' });
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('images');
    const { document } = readDocument(bytes);
    const shape = document.body.find((b) => b.type === 'shape');
    expect(shape?.type).toBe('shape');
    if (shape?.type !== 'shape') return;
    expect(shape.shapeType).toBe('ellipse');
    expect(shape.geometry.wrap).toBe('square');
  });

  it('round-trips a text box with wrap and inner text', () => {
    let doc = documentFromPlainText('Host');
    doc = insertTextBox(doc, { at: 1, text: 'Hello box', wrap: 'tight' });
    doc = setDrawingWrap(doc, 1, 'topAndBottom');
    const { bytes } = writeDocument(doc);
    const entries = unzip(bytes);
    const documentXml = readText(entries, 'word/document.xml') ?? '';
    expect(documentXml).toContain('txBox="1"');
    expect(documentXml).toContain('wrapTopAndBottom');

    const { document } = readDocument(bytes);
    const box = document.body.find((b) => b.type === 'textBox');
    expect(box?.type).toBe('textBox');
    if (box?.type !== 'textBox') return;
    expect(box.geometry.wrap).toBe('topAndBottom');
    const text = box.blocks
      .filter((b) => b.type === 'paragraph')
      .map((p) => (p.type === 'paragraph' ? p.runs.map((r) => r.text).join('') : ''))
      .join('');
    expect(text).toContain('Hello box');
  });

  it('is lossless for plain text without falsely marking macros as dropped', () => {
    const source = documentFromPlainText('x');
    const { report } = writeDocument(source);
    expect(report.dropped).not.toContain('macros');
    expect(isLossless(report)).toBe(true);
  });

  it('emits wrapPolygon for tight wrap and preserves floating fill/stroke/position', () => {
    let doc = documentFromPlainText('Anchor');
    doc = insertShape(doc, {
      at: 1,
      shapeType: 'roundRect',
      wrap: 'tight',
      fill: '112233',
      stroke: '445566',
    });
    const { bytes } = writeDocument(doc);
    const entries = unzip(bytes);
    const docXml = readText(entries, 'word/document.xml') ?? '';
    expect(docXml).toContain('<wp:wrapTight');
    expect(docXml).toContain('<wp:wrapPolygon');

    const { document } = readDocument(bytes);
    const shape = document.body.find((b) => b.type === 'shape');
    expect(shape?.type).toBe('shape');
    if (shape?.type !== 'shape') return;
    expect(shape.geometry.wrap).toBe('tight');
    expect(shape.fill).toBe('112233');
    expect(shape.stroke).toBe('445566');
  });
});
