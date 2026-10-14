/**
 * Table of contents, index, captions and cross-references.
 */

import { insertBlock } from './document.js';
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

/** Collects heading entries from the body for TOC generation. */
export function collectHeadings(
  doc: DocumentModel,
  maxLevel = 3,
): Array<{ text: string; level: number; blockIndex: number; bookmark: string }> {
  const out: Array<{ text: string; level: number; blockIndex: number; bookmark: string }> = [];
  doc.body.forEach((block, blockIndex) => {
    if (block.type !== 'paragraph') return;
    const level = resolveOutlineLevel(doc, block.styleId);
    if (level < 1 || level > maxLevel) return;
    const text = block.runs.map((r) => r.text).join('');
    const bookmark = block.bookmark ?? `_Toc${String(blockIndex + 1)}`;
    out.push({ text, level, blockIndex, bookmark });
  });
  return out;
}

/** Rebuilds every TOC block from current headings and bookmarks headings. */
export function updateTableOfContents(doc: DocumentModel): DocumentModel {
  const maxLevels = doc.body
    .filter((b): b is TocBlock => b.type === 'toc')
    .map((t) => t.maxLevel ?? 3);
  const globalMax = maxLevels.length > 0 ? Math.max(...maxLevels) : 3;

  const body: Block[] = doc.body.map((block, index) => {
    if (block.type === 'paragraph') {
      if (resolveOutlineLevel(doc, block.styleId) >= 1 && block.bookmark === undefined) {
        return { ...block, bookmark: `_Toc${String(index + 1)}` };
      }
      return block;
    }
    return block;
  });

  const provisional = { ...doc, body };
  const nextBody = body.map((block) => {
    if (block.type !== 'toc') return block;
    const maxLevel = block.maxLevel ?? 3;
    const headings = collectHeadings(provisional, maxLevel);
    const entries = headings.map((h, i) => ({
      text: h.text,
      level: h.level,
      page: i + 1,
      bookmark: h.bookmark,
    }));
    const next: TocBlock = {
      ...block,
      entries,
      field: {
        instruction: `TOC \\o "1-${String(maxLevel)}" \\h \\z \\u`,
        result: entries.map((e) => `${e.text}\t${String(e.page ?? '')}`).join('\n'),
        dirty: false,
      },
    };
    return next;
  });

  void globalMax;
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

/** Adds an XE index mark. */
export function addIndexMark(
  doc: DocumentModel,
  args: { term: string; subTerm?: string; blockIndex: number },
): DocumentModel {
  const mark: IndexMark = {
    id: `xe${String((doc.indexMarks?.length ?? 0) + 1)}`,
    term: args.term,
    subTerm: args.subTerm,
    blockIndex: args.blockIndex,
  };
  return { ...doc, indexMarks: [...(doc.indexMarks ?? []), mark] };
}

/** Rebuilds INDEX blocks from marks. */
export function updateIndex(doc: DocumentModel): DocumentModel {
  const marks = doc.indexMarks ?? [];
  const byTerm = new Map<string, IndexMark[]>();
  for (const mark of marks) {
    const list = byTerm.get(mark.term) ?? [];
    list.push(mark);
    byTerm.set(mark.term, list);
  }
  const entries = [...byTerm.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'fr'))
    .map(([term, list]) => ({
      term,
      subTerm: list[0]?.subTerm,
      page: (list[0]?.blockIndex ?? 0) + 1,
    }));
  const body = doc.body.map((block) => {
    if (block.type !== 'index') return block;
    const next: IndexBlock = {
      ...block,
      entries,
      field: {
        instruction: 'INDEX \\c "2" \\z "1036"',
        result: entries.map((e) => `${e.term}\t${String(e.page ?? '')}`).join('\n'),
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

/** Adds a caption paragraph after a block (Figure / Table). */
export function insertCaption(
  doc: DocumentModel,
  afterIndex: number,
  label: string,
  text: string,
): DocumentModel {
  const number =
    doc.body.filter(
      (b): b is Paragraph => b.type === 'paragraph' && b.caption?.label === label,
    ).length + 1;
  const caption: Paragraph = {
    type: 'paragraph',
    styleId: 'Caption',
    caption: { label, number },
    bookmark: `_Ref${label}${String(number)}`,
    runs: [{ text: `${label} ${String(number)}. ${text}` }],
  };
  return insertBlock(doc, afterIndex + 1, caption);
}

/** Resolves a cross-reference display string. */
export function resolveCrossRef(doc: DocumentModel, ref: CrossRefBlock): string {
  if (ref.kind === 'bookmark' || ref.kind === 'heading' || ref.kind === 'caption') {
    const para = doc.body.find(
      (b): b is Paragraph => b.type === 'paragraph' && b.bookmark === ref.target,
    );
    if (para === undefined) return ref.result ?? 'Erreur ! Référence introuvable.';
    const text = para.runs.map((r) => r.text).join('');
    if (ref.display === 'page') return String(doc.body.indexOf(para) + 1);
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
  const body = doc.body.map((block) => {
    if (block.type !== 'crossRef') return block;
    return { ...block, result: resolveCrossRef(doc, block) };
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
  block.result = resolveCrossRef(doc, block);
  return insertBlock(doc, at, block);
}

/** Refreshes TOC, index and cross-refs together. */
export function updateAllFields(doc: DocumentModel): DocumentModel {
  return updateCrossRefs(updateIndex(updateTableOfContents(doc)));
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

/** Type guard helper used by caption inserts. */
export function isParagraph(block: Block): block is Paragraph {
  return block.type === 'paragraph';
}
