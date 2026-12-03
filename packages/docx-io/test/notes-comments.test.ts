import { describe, expect, it } from 'vitest';

import {
  addComment,
  addEndnote,
  addFootnote,
  addRevision,
  deleteComment,
  documentFromPlainText,
  resolveComment,
} from '@pageforge/model';
import { readDocument, validateDocxSchema, writeDocument } from '../src/index.js';
import { readText, unzip } from '../src/zip.js';

describe('Footnotes, endnotes and comments', () => {
  it('auto-anchors footnotes and endnotes and keeps footnote hyperlinks part-scoped', () => {
    let doc = documentFromPlainText('First line\nSee note');
    const fn = addFootnote(doc, 'Foot detail', 1);
    doc = fn.document;
    const en = addEndnote(doc, 'End detail', 1);
    doc = en.document;
    // Add a hyperlink inside the footnote to verify word/_rels/footnotes.xml.rels
    doc = {
      ...doc,
      footnotes: doc.footnotes.map((n) =>
        n.id === fn.id
          ? {
              ...n,
              blocks: [
                {
                  type: 'paragraph',
                  runs: [{ text: 'Foot detail ', link: 'https://example.org/note' }],
                },
              ],
            }
          : n,
      ),
    };

    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('footnotes');
    expect(report.preserved).toContain('endnotes');
    expect(validateDocxSchema(bytes).ok).toBe(true);

    const entries = unzip(bytes);
    expect(readText(entries, 'word/_rels/footnotes.xml.rels') ?? '').toContain(
      'https://example.org/note',
    );
    expect(readText(entries, 'word/_rels/document.xml.rels') ?? '').not.toContain(
      'https://example.org/note',
    );

    const { document, report: readReport } = readDocument(bytes);
    expect(readReport.preserved).toContain('footnotes');
    expect(document.footnotes).toHaveLength(1);
    expect(document.endnotes).toHaveLength(1);
    const notePara = document.footnotes[0]?.blocks[0];
    expect(notePara?.type === 'paragraph' && notePara.runs[0]?.link).toBe(
      'https://example.org/note',
    );
  });

  it('anchors comments and tracked changes to real block indices on round-trip', () => {
    let doc = documentFromPlainText('Intro\nCommented paragraph');
    const cm = addComment(doc, {
      author: 'Ada',
      text: 'Please check',
      startBlock: 1,
      endBlock: 1,
    });
    doc = cm.document;
    const reply = addComment(doc, {
      author: 'Bob',
      text: 'Done',
      startBlock: 1,
      endBlock: 1,
      parentId: cm.id,
    });
    doc = reply.document;
    doc = resolveComment(doc, cm.id);
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 1, text: ' added' });
    const revId = doc.revisions[0]!.id;
    doc = {
      ...doc,
      body: doc.body.map((b, i) =>
        i === 1 && b.type === 'paragraph'
          ? { ...b, runs: [...b.runs, { text: ' added', revisionId: revId }] }
          : b,
      ),
    };

    expect(doc.comments.find((c) => c.id === cm.id)?.done).toBe(true);
    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('comments');
    expect(validateDocxSchema(bytes).ok).toBe(true);

    const entries = unzip(bytes);
    const docXml = readText(entries, 'word/document.xml') ?? '';
    expect(docXml).toContain('<w:commentRangeStart');
    expect(docXml).toContain('<w:commentRangeEnd');
    expect(docXml).toContain('<w:commentReference');

    const { document } = readDocument(bytes);
    expect(document.comments.length).toBeGreaterThanOrEqual(2);
    expect(document.comments[0]?.startBlock).toBe(1);
    expect(document.comments[0]?.endBlock).toBe(1);
    expect(document.revisions.some((r) => r.blockIndex === 1)).toBe(true);

    doc = deleteComment(doc, cm.id);
    expect(doc.comments.every((c) => c.id !== cm.id && c.parentId !== cm.id)).toBe(true);
  });
});
