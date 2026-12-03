/**
 * Document comparison — produces block-aligned revisions via LCS diff.
 */

import { blockPlainText } from './document.js';
import type { DocumentModel, Revision } from './types.js';

export interface CompareResult {
  /** Synthetic document based on `after` with pending revisions. */
  document: DocumentModel;
  revisions: Revision[];
  summary: { inserts: number; deletes: number; equal: boolean };
}

type DiffOp =
  | { kind: 'equal'; aIdx: number; bIdx: number }
  | { kind: 'delete'; aIdx: number; text: string }
  | { kind: 'insert'; bIdx: number; text: string };

function diffBlocks(a: string[], b: string[]): DiffOp[] {
  const m = a.length;
  const n = b.length;
  // Cap DP table size on huge documents to avoid O(m*n) memory spikes.
  if (m * n > 250_000) {
    const ops: DiffOp[] = [];
    const max = Math.max(m, n);
    for (let i = 0; i < max; i += 1) {
      if (a[i] === b[i]) {
        ops.push({ kind: 'equal', aIdx: i, bIdx: i });
      } else {
        if (a[i] !== undefined) ops.push({ kind: 'delete', aIdx: i, text: a[i]! });
        if (b[i] !== undefined) ops.push({ kind: 'insert', bIdx: i, text: b[i]! });
      }
    }
    return ops;
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ kind: 'equal', aIdx: i, bIdx: j });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      ops.push({ kind: 'delete', aIdx: i, text: a[i]! });
      i += 1;
    } else {
      ops.push({ kind: 'insert', bIdx: j, text: b[j]! });
      j += 1;
    }
  }
  while (i < m) {
    ops.push({ kind: 'delete', aIdx: i, text: a[i]! });
    i += 1;
  }
  while (j < n) {
    ops.push({ kind: 'insert', bIdx: j, text: b[j]! });
    j += 1;
  }
  return ops;
}

/**
 * Compares two documents block-by-block (one entry per `body` block, keeping
 * exact `blockIndex` alignment even with multi-row tables) and attaches
 * insert/delete revisions on the `after` document.
 */
export function compareDocuments(
  before: DocumentModel,
  after: DocumentModel,
  author = 'Comparer',
): CompareResult {
  const a = before.body.map((b) => blockPlainText(b).join('\n'));
  const b = after.body.map((blk) => blockPlainText(blk).join('\n'));
  const ops = diffBlocks(a, b);
  const revisions: Revision[] = [];
  const usedIds = new Set(after.revisions.map((r) => r.id));
  let seq = after.revisions.length;
  const nextId = (tag: 'i' | 'd'): string => {
    seq += 1;
    let id = `cmp-${tag}${String(seq)}`;
    while (usedIds.has(id)) {
      seq += 1;
      id = `cmp-${tag}${String(seq)}`;
    }
    usedIds.add(id);
    return id;
  };

  let inserts = 0;
  let deletes = 0;
  const dateIso = new Date().toISOString();
  const maxBlockIndex = Math.max(0, after.body.length - 1);
  let lastAfterBlock = 0;

  for (const op of ops) {
    if (op.kind === 'equal') {
      lastAfterBlock = op.bIdx;
      continue;
    }
    if (op.kind === 'delete') {
      deletes += 1;
      revisions.push({
        id: nextId('d'),
        kind: 'delete',
        author,
        dateIso,
        blockIndex: Math.min(lastAfterBlock, maxBlockIndex),
        text: op.text,
        status: 'pending',
      });
    } else {
      inserts += 1;
      lastAfterBlock = op.bIdx;
      revisions.push({
        id: nextId('i'),
        kind: 'insert',
        author,
        dateIso,
        blockIndex: Math.min(op.bIdx, maxBlockIndex),
        text: op.text,
        status: 'pending',
      });
    }
  }

  return {
    document: {
      ...after,
      trackChanges: revisions.length > 0 ? true : after.trackChanges,
      revisions: [...after.revisions, ...revisions],
    },
    revisions,
    summary: { inserts, deletes, equal: revisions.length === 0 },
  };
}
