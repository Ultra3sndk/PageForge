/**
 * Find and replace over plain paragraph text.
 *
 * Ranges are expressed as block index + UTF-16 offsets within the concatenated
 * runs of that paragraph — enough for phase 1 without a full ProseMirror map.
 */

import { setParagraphRuns } from './document.js';
import type { DocumentModel, Paragraph } from './types.js';

export interface TextMatch {
  blockIndex: number;
  start: number;
  end: number;
}

/** Finds all case-sensitive or insensitive occurrences of `query`. */
export function findInDocument(
  doc: DocumentModel,
  query: string,
  options: { caseSensitive?: boolean } = {},
): TextMatch[] {
  if (query === '') return [];
  const matches: TextMatch[] = [];
  const needle = options.caseSensitive === true ? query : query.toLowerCase();
  doc.body.forEach((block, blockIndex) => {
    if (block.type !== 'paragraph') return;
    const hay = paragraphText(block);
    const source = options.caseSensitive === true ? hay : hay.toLowerCase();
    let from = 0;
    while (from <= source.length) {
      const at = source.indexOf(needle, from);
      if (at < 0) break;
      matches.push({ blockIndex, start: at, end: at + query.length });
      from = at + Math.max(1, query.length);
    }
  });
  return matches;
}

/**
 * Replaces all matches of `query` with `replacement`.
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

  // Apply from the end so earlier offsets stay valid within a paragraph.
  const byBlock = new Map<number, TextMatch[]>();
  for (const match of matches) {
    const list = byBlock.get(match.blockIndex) ?? [];
    list.push(match);
    byBlock.set(match.blockIndex, list);
  }

  let next = doc;
  let count = 0;
  for (const [blockIndex, blockMatches] of byBlock) {
    const block = next.body[blockIndex];
    if (block === undefined || block.type !== 'paragraph') continue;
    let text = paragraphText(block);
    const ordered = [...blockMatches].sort((a, b) => b.start - a.start);
    for (const match of ordered) {
      text = text.slice(0, match.start) + replacement + text.slice(match.end);
      count += 1;
    }
    // Phase 0: collapse to a single run preserving the first run's formatting.
    const base = block.runs[0] ?? { text: '' };
    const { text: _drop, ...fmt } = base;
    next = setParagraphRuns(next, blockIndex, [{ ...fmt, text }]);
  }
  return { document: next, count };
}

function paragraphText(block: Paragraph): string {
  return block.runs.map((run) => run.text).join('');
}
