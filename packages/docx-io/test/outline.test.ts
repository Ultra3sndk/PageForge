import { describe, expect, it } from 'vitest';

import {
  addIndexMark,
  documentFromPlainText,
  insertCaption,
  insertCrossRef,
  insertIndex,
  insertToc,
  setParagraphStyle,
  updateAllFields,
  updateTableOfContents,
} from '@pageforge/model';
import { writeDocument, readDocument } from '../src/index.js';

describe('TOC, index, captions, cross-refs', () => {
  it('auto-updates TOC from headings', () => {
    let doc = documentFromPlainText('Intro');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = {
      ...doc,
      body: [
        ...doc.body,
        { type: 'paragraph', styleId: 'Heading2', runs: [{ text: 'Section A' }] },
        { type: 'paragraph', styleId: 'Normal', runs: [{ text: 'para' }] },
      ],
    };
    doc = insertToc(doc, 0, 3);
    doc = updateTableOfContents(doc);
    const toc = doc.body.find((b) => b.type === 'toc');
    expect(toc?.type).toBe('toc');
    if (toc?.type !== 'toc') return;
    expect(toc.entries?.length).toBeGreaterThanOrEqual(2);
    expect(toc.entries?.some((e) => e.text === 'Intro')).toBe(true);
    expect(toc.field?.dirty).toBe(false);
  });

  it('builds index and caption cross-refs', () => {
    let doc = documentFromPlainText('Alpha term here');
    doc = addIndexMark(doc, { term: 'Alpha', blockIndex: 0 });
    doc = insertIndex(doc, 1);
    doc = insertCaption(doc, 0, 'Figure', 'Schéma');
    const caption = doc.body.find(
      (b) => b.type === 'paragraph' && b.caption?.label === 'Figure',
    );
    expect(caption?.type).toBe('paragraph');
    if (caption?.type !== 'paragraph' || caption.bookmark === undefined) return;
    doc = insertCrossRef(doc, doc.body.length, {
      target: caption.bookmark,
      kind: 'caption',
      display: 'text',
    });
    doc = updateAllFields(doc);
    const xref = doc.body.find((b) => b.type === 'crossRef');
    expect(xref?.type === 'crossRef' && xref.result).toContain('Figure');
  });

  it('exports TOC as OOXML field and preserves paragraph bookmarks on round-trip', () => {
    let doc = documentFromPlainText('Title');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = insertCaption(doc, 1, 'Figure', 'Architecture');
    const caption = doc.body.find((b) => b.type === 'paragraph' && b.caption?.label === 'Figure');
    const bookmark = caption?.type === 'paragraph' ? caption.bookmark : undefined;
    expect(bookmark).toBeDefined();

    doc = insertToc(doc, 0);
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('toc');
    const { document } = readDocument(bytes);
    const hasToc =
      document.body.some((b) => b.type === 'toc') ||
      document.body.some(
        (b) =>
          b.type === 'paragraph' &&
          b.runs.some((r) => /^TOC\b/i.test(r.field?.instruction ?? '')),
      );
    expect(hasToc).toBe(true);
    expect(
      document.body.some(
        (b) =>
          b.type === 'paragraph' &&
          (b.bookmark === bookmark ||
            (b.bookmarks ?? []).includes(bookmark ?? '') ||
            b.runs.some((r) => (r.bookmarkStart ?? []).includes(bookmark ?? ''))),
      ),
    ).toBe(true);
  });
});
