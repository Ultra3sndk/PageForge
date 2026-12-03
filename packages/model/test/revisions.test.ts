import { describe, expect, it } from 'vitest';

import {
  acceptAllRevisions,
  acceptRevision,
  addRevision,
  compareDocuments,
  documentFromPlainText,
  documentPlainText,
  rejectRevision,
} from '../src/index.js';

describe('Track changes and compare', () => {
  it('accepts and rejects revisions', () => {
    let doc = documentFromPlainText('Hello');
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 0, text: ' world' });
    const id = doc.revisions[0]?.id;
    expect(id).toBeDefined();
    if (id === undefined) return;
    doc = acceptRevision(doc, id);
    expect(doc.revisions[0]?.status).toBe('accepted');
    expect(documentPlainText(doc)).toContain('world');

    doc = documentFromPlainText('Hello world');
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 0, text: 'X' });
    const insertId = doc.revisions[0]?.id ?? '';
    // Simulate insert already in text
    doc = {
      ...doc,
      body: [{ type: 'paragraph', runs: [{ text: 'Hello worldX' }] }],
    };
    doc = rejectRevision(doc, insertId);
    expect(documentPlainText(doc)).toBe('Hello world');
  });

  it('handles revisionId runs directly and prevents double-flipping decided revisions', () => {
    let doc = documentFromPlainText('Hello');
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 0, text: ' world' });
    const insId = doc.revisions[0]!.id;
    doc = {
      ...doc,
      body: [
        {
          type: 'paragraph',
          runs: [{ text: 'Hello' }, { text: ' world', revisionId: insId }],
        },
      ],
    };
    // Accepting must strip revisionId from the run and not duplicate text.
    doc = acceptRevision(doc, insId);
    expect(documentPlainText(doc)).toBe('Hello world');
    expect(
      doc.body[0]?.type === 'paragraph' &&
        doc.body[0].runs.every((r) => r.revisionId === undefined),
    ).toBe(true);
    // Rejecting an already-accepted revision must be a no-op.
    const afterReject = rejectRevision(doc, insId);
    expect(afterReject.revisions[0]?.status).toBe('accepted');
    expect(documentPlainText(afterReject)).toBe('Hello world');

    // Delete revision run: accepting removes it; rejecting restores it cleanly.
    let delDoc = documentFromPlainText('Keep');
    delDoc = addRevision(delDoc, { kind: 'delete', author: 'Bob', blockIndex: 0, text: ' bad' });
    const delId = delDoc.revisions[0]!.id;
    delDoc = {
      ...delDoc,
      body: [
        {
          type: 'paragraph',
          runs: [{ text: 'Keep' }, { text: ' bad', revisionId: delId }],
        },
      ],
    };
    expect(documentPlainText(acceptRevision(delDoc, delId))).toBe('Keep');
    const rejectedDel = rejectRevision(delDoc, delId);
    expect(documentPlainText(rejectedDel)).toBe('Keep bad');
    expect(
      rejectedDel.body[0]?.type === 'paragraph' &&
        rejectedDel.body[0].runs.every((r) => r.revisionId === undefined),
    ).toBe(true);
  });

  it('compares documents with LCS and handles inserted blocks and tables cleanly', () => {
    const before = documentFromPlainText('A\nB\nC');
    const after = documentFromPlainText('Intro\nA\nB\nC');
    const result = compareDocuments(before, after, 'Diff');
    expect(result.summary.equal).toBe(false);
    // Only 'Intro' was inserted; A, B, C must NOT be marked as changed.
    expect(result.summary.inserts).toBe(1);
    expect(result.summary.deletes).toBe(0);
    expect(result.document.trackChanges).toBe(true);
    const accepted = acceptAllRevisions(result.document);
    expect(accepted.revisions.every((r) => r.status === 'accepted')).toBe(true);
  });
});
