import { describe, expect, it } from 'vitest';

import {
  addComment,
  addFootnote,
  addRevision,
  createEmptyDocument,
  createHistory,
  documentFromPlainText,
  documentPlainText,
  ensureHeaderFooter,
  findInDocument,
  formatParagraphRuns,
  pushHistory,
  replaceAllInDocument,
  setParagraphAlign,
  setParagraphStyle,
  undo,
} from '../src/index.js';

describe('DocumentModel', () => {
  it('starts with one empty paragraph and built-in styles', () => {
    const doc = createEmptyDocument('Demo');
    expect(doc.meta.title).toBe('Demo');
    expect(doc.body).toHaveLength(1);
    expect(doc.body[0]?.type).toBe('paragraph');
    expect(doc.styles.some((s) => s.id === 'Heading1')).toBe(true);
    expect(doc.sections[0]?.pageSetup.orientation).toBe('portrait');
  });

  it('round-trips plain text lines', () => {
    const doc = documentFromPlainText('Hello\nWorld');
    expect(documentPlainText(doc)).toBe('Hello\nWorld');
  });

  it('applies style, align and run formatting', () => {
    let doc = documentFromPlainText('Title');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = setParagraphAlign(doc, 0, 'center');
    doc = formatParagraphRuns(doc, 0, { bold: true, color: 'C41E3A' });
    const block = doc.body[0];
    expect(block?.type).toBe('paragraph');
    if (block?.type !== 'paragraph') return;
    expect(block.styleId).toBe('Heading1');
    expect(block.align).toBe('center');
    expect(block.runs[0]?.bold).toBe(true);
    expect(block.runs[0]?.color).toBe('C41E3A');
  });

  it('finds and replaces text', () => {
    const doc = documentFromPlainText('foo bar foo');
    expect(findInDocument(doc, 'foo')).toHaveLength(2);
    const result = replaceAllInDocument(doc, 'foo', 'baz');
    expect(result.count).toBe(2);
    expect(documentPlainText(result.document)).toBe('baz bar baz');
  });

  it('undoes an edit via history', () => {
    const initial = documentFromPlainText('a');
    let history = createHistory(initial);
    history = pushHistory(history, documentFromPlainText('b'));
    expect(documentPlainText(history.present)).toBe('b');
    history = undo(history);
    expect(documentPlainText(history.present)).toBe('a');
  });

  it('adds footnotes, comments, revisions and header/footer', () => {
    let doc = documentFromPlainText('Body');
    const fn = addFootnote(doc, 'A note');
    doc = fn.document;
    expect(doc.footnotes[0]?.id).toBe(fn.id);
    expect(doc.endnotes).toEqual([]);
    const cm = addComment(doc, { author: 'Ada', text: 'Look', startBlock: 0, endBlock: 0 });
    doc = cm.document;
    expect(doc.comments).toHaveLength(1);
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 0, text: 'x' });
    expect(doc.trackChanges).toBe(true);
    doc = ensureHeaderFooter(doc);
    expect(doc.sections[0]?.header).toBeDefined();
    expect(doc.sections[0]?.footer).toBeDefined();
  });
});

describe('Drawing helpers', () => {
  it('inserts image, shape and text box', async () => {
    const { insertImage, insertShape, insertTextBox, setDrawingWrap } = await import(
      '../src/drawing.js'
    );
    let doc = documentFromPlainText('Host');
    doc = insertImage(doc, { at: 1, alt: 'a' });
    doc = insertShape(doc, { at: 2, shapeType: 'rect' });
    doc = insertTextBox(doc, { at: 3, text: 'box' });
    doc = setDrawingWrap(doc, 1, 'square');
    expect(doc.body.filter((b) => b.type === 'image')).toHaveLength(1);
    expect(doc.body.filter((b) => b.type === 'shape')).toHaveLength(1);
    expect(doc.body.filter((b) => b.type === 'textBox')).toHaveLength(1);
    const img = doc.body.find((b) => b.type === 'image');
    expect(img?.type === 'image' && img.geometry?.wrap).toBe('square');
  });
});
