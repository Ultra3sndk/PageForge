/**
 * Document comparison — produces revisions describing differences.
 */

import { documentPlainText } from './document.js';
import type { DocumentModel, Revision } from './types.js';

export interface CompareResult {
  /** Synthetic document based on `after` with pending revisions. */
  document: DocumentModel;
  revisions: Revision[];
  summary: { inserts: number; deletes: number; equal: boolean };
}

/**
 * Compares two documents line-by-line (paragraph plain text) and attaches
 * insert/delete revisions on the `after` document.
 */
export function compareDocuments(
  before: DocumentModel,
  after: DocumentModel,
  author = 'Comparer',
): CompareResult {
  const a = documentPlainText(before).split('\n');
  const b = documentPlainText(after).split('\n');
  const revisions: Revision[] = [];
  const max = Math.max(a.length, b.length);
  let inserts = 0;
  let deletes = 0;
  const dateIso = new Date().toISOString();

  for (let i = 0; i < max; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (left !== undefined && right === undefined) {
      deletes += 1;
      revisions.push({
        id: `cmp-d${String(deletes)}`,
        kind: 'delete',
        author,
        dateIso,
        blockIndex: Math.min(i, Math.max(0, after.body.length - 1)),
        text: left,
        status: 'pending',
      });
    } else if (left === undefined && right !== undefined) {
      inserts += 1;
      revisions.push({
        id: `cmp-i${String(inserts)}`,
        kind: 'insert',
        author,
        dateIso,
        blockIndex: Math.min(i, Math.max(0, after.body.length - 1)),
        text: right,
        status: 'pending',
      });
    } else if (left !== undefined && right !== undefined) {
      deletes += 1;
      inserts += 1;
      revisions.push({
        id: `cmp-d${String(deletes)}`,
        kind: 'delete',
        author,
        dateIso,
        blockIndex: Math.min(i, Math.max(0, after.body.length - 1)),
        text: left,
        status: 'pending',
      });
      revisions.push({
        id: `cmp-i${String(inserts)}`,
        kind: 'insert',
        author,
        dateIso,
        blockIndex: Math.min(i, Math.max(0, after.body.length - 1)),
        text: right,
        status: 'pending',
      });
    }
  }

  return {
    document: {
      ...after,
      trackChanges: true,
      revisions: [...after.revisions, ...revisions],
    },
    revisions,
    summary: { inserts, deletes, equal: revisions.length === 0 },
  };
}
