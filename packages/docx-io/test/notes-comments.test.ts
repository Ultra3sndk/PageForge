import { describe, expect, it } from 'vitest';

import {
  addComment,
  addEndnote,
  addFootnote,
  deleteComment,
  documentFromPlainText,
  resolveComment,
} from '@pageforge/model';
import { writeDocument, readDocument } from '../src/index.js';

describe('Footnotes, endnotes and comments', () => {
  it('round-trips footnotes and endnotes in OOXML', () => {
    let doc = documentFromPlainText('See note');
    const fn = addFootnote(doc, 'Foot detail');
    doc = fn.document;
    const en = addEndnote(doc, 'End detail');
    doc = en.document;
    // Anchor refs on the paragraph
    const block = doc.body[0];
    if (block?.type === 'paragraph') {
      doc = {
        ...doc,
        body: [
          {
            ...block,
            runs: [
              ...block.runs,
              { text: '', noteRef: { kind: 'footnote', id: fn.id } },
              { text: '', noteRef: { kind: 'endnote', id: en.id } },
            ],
          },
        ],
      };
    }
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('footnotes');
    expect(report.preserved).toContain('endnotes');
    const { document, report: readReport } = readDocument(bytes);
    expect(readReport.preserved).toContain('footnotes');
    expect(document.footnotes.length).toBeGreaterThanOrEqual(1);
    expect(document.endnotes.length).toBeGreaterThanOrEqual(1);
  });

  it('manages comment lifecycle and OOXML export', () => {
    let doc = documentFromPlainText('Commented');
    const cm = addComment(doc, {
      author: 'Ada',
      text: 'Please check',
      startBlock: 0,
      endBlock: 0,
    });
    doc = cm.document;
    const reply = addComment(doc, {
      author: 'Bob',
      text: 'Done',
      startBlock: 0,
      endBlock: 0,
      parentId: cm.id,
    });
    doc = reply.document;
    doc = resolveComment(doc, cm.id);
    expect(doc.comments.find((c) => c.id === cm.id)?.done).toBe(true);
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('comments');
    const { document } = readDocument(bytes);
    expect(document.comments.length).toBeGreaterThanOrEqual(1);
    doc = deleteComment(doc, cm.id);
    expect(doc.comments.every((c) => c.id !== cm.id && c.parentId !== cm.id)).toBe(true);
  });
});
