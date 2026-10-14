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

  it('compares two documents into pending revisions', () => {
    const before = documentFromPlainText('A\nB');
    const after = documentFromPlainText('A\nC');
    const result = compareDocuments(before, after, 'Diff');
    expect(result.summary.equal).toBe(false);
    expect(result.summary.inserts + result.summary.deletes).toBeGreaterThan(0);
    expect(result.document.trackChanges).toBe(true);
    const accepted = acceptAllRevisions(result.document);
    expect(accepted.revisions.every((r) => r.status === 'accepted')).toBe(true);
  });
});
