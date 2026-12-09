/**
 * Find and replace over paragraph text without destroying run formatting or
 * embedded objects (drawings, links, notes, comments, bookmarks, fields).
 */

import { spliceParagraphText } from './document.js';
import type { DocumentModel, Paragraph } from './types.js';

export interface TextMatch {
  blockIndex: number;
  start: number;
  end: number;
}

/**
 * Case-insensitive search preserving exact UTF-16 offsets in `hay` even when
 * `.toLowerCase()` changes string length (e.g. `İ` -> `i\u0307`).
 */
function findOffsetsInString(
  hay: string,
  query: string,
  caseSensitive: boolean,
): Array<{ start: number; end: number }> {
  if (query === '') return [];
  const results: Array<{ start: number; end: number }> = [];
  if (caseSensitive) {
    let from = 0;
    while (from <= hay.length) {
      const at = hay.indexOf(query, from);
      if (at < 0) break;
      results.push({ start: at, end: at + query.length });
      from = at + Math.max(1, query.length);
    }
    return results;
  }

  const needle = query.toLowerCase();
  // Build lowercased hay with a UTF-16 origin map back to `hay`.
  let lower = '';
  const origStart: number[] = [];
  const origEnd: number[] = [];
  for (let i = 0; i < hay.length; ) {
    const cp = hay.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const folded = hay.slice(i, i + step).toLowerCase();
    for (let k = 0; k < folded.length; k += 1) {
      origStart.push(i);
      origEnd.push(i + step);
    }
    lower += folded;
    i += step;
  }

  let from = 0;
  while (from <= lower.length) {
    const at = lower.indexOf(needle, from);
    if (at < 0) break;
    const endIdx = at + needle.length - 1;
    const start = origStart[at];
    const end = origEnd[endIdx];
    if (start !== undefined && end !== undefined) {
      results.push({ start, end });
    }
    from = at + Math.max(1, needle.length);
  }
  return results;
}

/** Finds all case-sensitive or insensitive occurrences of `query`. */
export function findInDocument(
  doc: DocumentModel,
  query: string,
  options: { caseSensitive?: boolean } = {},
): TextMatch[] {
  if (query === '') return [];
  const matches: TextMatch[] = [];
  const caseSensitive = options.caseSensitive === true;
  doc.body.forEach((block, blockIndex) => {
    if (block.type !== 'paragraph') return;
    const hay = paragraphText(block);
    for (const hit of findOffsetsInString(hay, query, caseSensitive)) {
      matches.push({ blockIndex, start: hit.start, end: hit.end });
    }
  });
  return matches;
}

/**
 * Replaces all matches of `query` with `replacement` while preserving run
 * formatting and non-text runs in matched paragraphs.
 *
 * @returns The new document and how many replacements were applied.
 */
export function replaceAllInDocument(
  doc: DocumentModel,
  query: string,
  replacement: string,
  options: { caseSensitive?: boolean } = {},
): { document: DocumentModel; count: number } {
  const matches = findInDocument(doc, query, options);
  if (matches.length === 0) return { document: doc, count: 0 };

  const byBlock = new Map<number, TextMatch[]>();
  for (const match of matches) {
    const list = byBlock.get(match.blockIndex) ?? [];
    list.push(match);
    byBlock.set(match.blockIndex, list);
  }

  const nextBody = [...doc.body];
  let count = 0;
  for (const [blockIndex, blockMatches] of byBlock) {
    const block = nextBody[blockIndex];
    if (block === undefined || block.type !== 'paragraph') continue;
    let updated: Paragraph = block;
    // Apply from the end so earlier UTF-16 offsets stay valid within the paragraph.
    const ordered = [...blockMatches].sort((a, b) => b.start - a.start);
    for (const match of ordered) {
      updated = spliceParagraphText(updated, match.start, match.end, replacement);
      count += 1;
    }
    nextBody[blockIndex] = updated;
  }
  return { document: { ...doc, body: nextBody }, count };
}

/** Replaces a single text match while preserving run formatting and non-text runs. */
export function replaceMatchInDocument(
  doc: DocumentModel,
  match: TextMatch,
  replacement: string,
): DocumentModel {
  const block = doc.body[match.blockIndex];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const updated = spliceParagraphText(block, match.start, match.end, replacement);
  const nextBody = [...doc.body];
  nextBody[match.blockIndex] = updated;
  return { ...doc, body: nextBody };
}

function paragraphText(block: Paragraph): string {
  return block.runs.map((run) => run.text).join('');
}
