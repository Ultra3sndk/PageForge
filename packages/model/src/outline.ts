/**
 * Table of contents, index, captions and cross-references.
 */

import { insertBlock } from './document.js';
import { evaluateDynamicFields } from './fields.js';
import type {
  Block,
  CrossRefBlock,
  DocumentModel,
  IndexBlock,
  IndexMark,
  Paragraph,
  TocBlock,
} from './types.js';

/** Resolves outline level from style id/name (Heading1, Titre 1, titre1…). */
export function resolveOutlineLevel(
  doc: DocumentModel,
  styleId: string | undefined,
): number {
  if (styleId === undefined) return 0;
  const style = doc.styles.find((s) => s.id === styleId);
  if (style?.outlineLevel !== undefined && style.outlineLevel > 0) {
    return style.outlineLevel;
  }
  const candidates = [styleId, style?.name ?? ''];
  for (const raw of candidates) {
    const m =
      /^(?:heading|titre|überschrift|titulo|titolo)\s*([1-9])$/i.exec(raw.trim()) ??
      /^(?:Heading|Titre|Title|Überschrift)([1-9])$/i.exec(raw.trim());
    if (m?.[1] !== undefined) return Number.parseInt(m[1], 10);
  }
  return style?.outlineLevel ?? 0;
}

/** Computes hierarchical heading numbers (`1.`, `1.1.`, `1.1.1.`) by body block index. */
export function computeHeadingNumbers(doc: DocumentModel): Map<number, string> {
  const numbers = new Map<number, string>();
  if (doc.autoNumberHeadings !== true) return numbers;
  const counters = [0, 0, 0, 0, 0, 0];
  doc.body.forEach((block, blockIndex) => {
    if (block.type !== 'paragraph') return;
    const level = resolveOutlineLevel(doc, block.styleId);
    if (level < 1 || level > 6) return;
    const idx = level - 1;
    counters[idx] = (counters[idx] ?? 0) + 1;
    for (let j = idx + 1; j < counters.length; j += 1) counters[j] = 0;
    const label = `${counters.slice(0, level).join('.')}.`;
    numbers.set(blockIndex, label);
  });
  return numbers;
}

/** Collects heading entries from the body for TOC generation. */
export function collectHeadings(
  doc: DocumentModel,
  maxLevel = 3,
): Array<{ text: string; level: number; blockIndex: number; bookmark: string }> {
  const out: Array<{ text: string; level: number; blockIndex: number; bookmark: string }> = [];
  const headingNums = computeHeadingNumbers(doc);
  doc.body.forEach((block, blockIndex) => {
    if (block.type !== 'paragraph') return;
    const level = resolveOutlineLevel(doc, block.styleId);
    if (level < 1 || level > maxLevel) return;
    const rawText = block.runs.map((r) => r.text).join('');
    const numPrefix = headingNums.get(blockIndex);
    const text = numPrefix !== undefined ? `${numPrefix} ${rawText}` : rawText;
    const existingBm =
      block.bookmark ??
      block.bookmarks?.[0] ??
      block.runs.find((r) => (r.bookmarkStart?.length ?? 0) > 0)?.bookmarkStart?.[0];
    const bookmark = existingBm ?? `_Toc${String(blockIndex + 1)}`;
    out.push({ text, level, blockIndex, bookmark });
  });
  return out;
}

/** Rebuilds every TOC block from current headings and bookmarks headings up to TOC maxLevel. */
export function updateTableOfContents(doc: DocumentModel): DocumentModel {
  const maxLevels = doc.body
    .filter((b): b is TocBlock => b.type === 'toc')
    .map((t) => t.maxLevel ?? 3);
  const maxBookmarkedLevel = maxLevels.length > 0 ? Math.max(...maxLevels) : 3;

  const body: Block[] = doc.body.map((block, index) => {
    if (block.type !== 'paragraph') return block;
    const level = resolveOutlineLevel(doc, block.styleId);
    if (level < 1 || level > maxBookmarkedLevel) return block;
    const existingBm =
      block.bookmark ??
      block.bookmarks?.[0] ??
      block.runs.find((r) => (r.bookmarkStart?.length ?? 0) > 0)?.bookmarkStart?.[0];
    if (existingBm !== undefined) return block;
    const bm = `_Toc${String(index + 1)}`;
    return {
      ...block,
      bookmark: bm,
      bookmarks: [...(block.bookmarks ?? []), bm],
    };
  });

  const provisional = { ...doc, body };
  const nextBody = body.map((block) => {
    if (block.type !== 'toc') return block;
    const maxLevel = block.maxLevel ?? 3;
    const headings = collectHeadings(provisional, maxLevel);
    const entries = headings.map((h) => ({
      text: h.text,
      level: h.level,
      bookmark: h.bookmark,
    }));
    const next: TocBlock = {
      ...block,
      entries,
      field: {
        instruction: `TOC \\o "1-${String(maxLevel)}" \\h \\z \\u`,
        result: entries.map((e) => e.text).join('\n'),
        dirty: false,
      },
    };
    return next;
  });

  return { ...doc, body: nextBody };
}

/** Inserts a TOC block and immediately updates it. */
export function insertToc(doc: DocumentModel, at: number, maxLevel = 3): DocumentModel {
  const withToc = insertBlock(doc, at, {
    type: 'toc',
    maxLevel,
    field: { instruction: `TOC \\o "1-${String(maxLevel)}"`, dirty: true },
  });
  return updateTableOfContents(withToc);
}

/** Adds an XE index mark with a unique id. */
export function addIndexMark(
  doc: DocumentModel,
  args: { term: string; subTerm?: string; blockIndex: number },
): DocumentModel {
  const existing = doc.indexMarks ?? [];
  let maxNum = 0;
  for (const m of existing) {
    const n = Number.parseInt(m.id.replace(/\D/g, ''), 10);
    if (Number.isFinite(n) && n > maxNum) maxNum = n;
  }
  const mark: IndexMark = {
    id: `xe${String(maxNum + 1)}`,
    term: args.term,
    subTerm: args.subTerm,
    blockIndex: args.blockIndex,
  };
  return { ...doc, indexMarks: [...existing, mark] };
}

/** Rebuilds INDEX blocks from marks (preserving distinct term + subTerm entries). */
export function updateIndex(doc: DocumentModel): DocumentModel {
  const marks = doc.indexMarks ?? [];
  const byKey = new Map<string, IndexMark>();
  for (const mark of marks) {
    const key = `${mark.term}\0${mark.subTerm ?? ''}`;
    if (!byKey.has(key)) byKey.set(key, mark);
  }
  const entries = [...byKey.values()]
    .sort((a, b) => {
      const cmp = a.term.localeCompare(b.term, 'fr');
      if (cmp !== 0) return cmp;
      return (a.subTerm ?? '').localeCompare(b.subTerm ?? '', 'fr');
    })
    .map((mark) => ({
      term: mark.term,
      subTerm: mark.subTerm,
      page: mark.blockIndex + 1,
    }));
  const body = doc.body.map((block) => {
    if (block.type !== 'index') return block;
    const next: IndexBlock = {
      ...block,
      entries,
      field: {
        instruction: 'INDEX \\c "2" \\z "1036"',
        result: entries
          .map((e) => (e.subTerm !== undefined ? `${e.term}: ${e.subTerm}` : e.term))
          .join('\n'),
        dirty: false,
      },
    };
    return next;
  });
  return { ...doc, body };
}

/** Inserts an INDEX field block. */
export function insertIndex(doc: DocumentModel, at: number): DocumentModel {
  return updateIndex(
    insertBlock(doc, at, { type: 'index', field: { instruction: 'INDEX', dirty: true } }),
  );
}

/** Adds a caption paragraph after a block (Figure / Table) with a collision-free bookmark. */
export function insertCaption(
  doc: DocumentModel,
  afterIndex: number,
  label: string,
  text: string,
): DocumentModel {
  const existingCaptions = doc.body.filter(
    (b): b is Paragraph => b.type === 'paragraph' && b.caption?.label === label,
  );
  const number = existingCaptions.length + 1;
  const usedBookmarks = new Set<string>();
  for (const b of doc.body) {
    if (b.type !== 'paragraph') continue;
    if (b.bookmark !== undefined) usedBookmarks.add(b.bookmark);
    for (const bm of b.bookmarks ?? []) usedBookmarks.add(bm);
    for (const r of b.runs) {
      for (const bm of r.bookmarkStart ?? []) usedBookmarks.add(bm);
    }
  }
  let bmSuffix = number;
  while (usedBookmarks.has(`_Ref${label}${String(bmSuffix)}`)) bmSuffix += 1;
  const bookmark = `_Ref${label}${String(bmSuffix)}`;

  const caption: Paragraph = {
    type: 'paragraph',
    styleId: 'Caption',
    caption: { label, number },
    bookmark,
    bookmarks: [bookmark],
    runs: [{ text: `${label} ${String(number)}. ${text}` }],
  };
  return insertBlock(doc, afterIndex + 1, caption);
}

function paragraphHasBookmark(p: Paragraph, target: string): boolean {
  if (p.bookmark === target) return true;
  if (p.bookmarks?.includes(target) === true) return true;
  return p.runs.some((r) => r.bookmarkStart?.includes(target) === true);
}

/** Resolves a cross-reference display string (checks paragraph and run bookmarks). */
export function resolveCrossRef(
  doc: DocumentModel,
  ref: CrossRefBlock,
  refBlockIndex?: number,
): string {
  if (ref.kind === 'bookmark' || ref.kind === 'heading' || ref.kind === 'caption') {
    const paraIndex = doc.body.findIndex(
      (b): b is Paragraph => b.type === 'paragraph' && paragraphHasBookmark(b, ref.target),
    );
    const para = paraIndex >= 0 ? doc.body[paraIndex] : undefined;
    if (para === undefined || para.type !== 'paragraph') {
      return ref.result ?? 'Erreur ! Référence introuvable.';
    }
    const text = para.runs.map((r) => r.text).join('');
    if (ref.display === 'page') return String(paraIndex + 1);
    if (ref.display === 'aboveBelow' && refBlockIndex !== undefined) {
      return paraIndex < refBlockIndex ? 'ci-dessus' : 'ci-dessous';
    }
    if (ref.display === 'number' && para.caption !== undefined) {
      return String(para.caption.number ?? '');
    }
    return text;
  }
  if (ref.kind === 'footnote') {
    const note = doc.footnotes.find((n) => n.id === ref.target);
    return note !== undefined ? String(doc.footnotes.indexOf(note) + 1) : '?';
  }
  if (ref.kind === 'endnote') {
    const note = doc.endnotes.find((n) => n.id === ref.target);
    return note !== undefined ? String(doc.endnotes.indexOf(note) + 1) : '?';
  }
  return ref.result ?? '';
}

/** Updates all cross-ref blocks. */
export function updateCrossRefs(doc: DocumentModel): DocumentModel {
  const body = doc.body.map((block, index) => {
    if (block.type !== 'crossRef') return block;
    return { ...block, result: resolveCrossRef(doc, block, index) };
  });
  return { ...doc, body };
}

/** Inserts a cross-reference block. */
export function insertCrossRef(
  doc: DocumentModel,
  at: number,
  ref: Omit<CrossRefBlock, 'type' | 'result'>,
): DocumentModel {
  const block: CrossRefBlock = { type: 'crossRef', ...ref };
  block.result = resolveCrossRef(doc, block, at);
  return insertBlock(doc, at, block);
}

/** Refreshes TOC, index, cross-refs and dynamic fields (IF, STYLEREF, table formulas) together. */
export function updateAllFields(doc: DocumentModel): DocumentModel {
  return evaluateDynamicFields(updateCrossRefs(updateIndex(updateTableOfContents(doc))));
}

/** Heading outline as nested list (for navigation pane). */
export function outlineTree(
  doc: DocumentModel,
): Array<{ text: string; level: number; blockIndex: number }> {
  return collectHeadings(doc, 9).map(({ text, level, blockIndex }) => ({
    text,
    level,
    blockIndex,
  }));
}
