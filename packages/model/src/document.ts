/**
 * Document factory and pure mutators.
 *
 * Every function returns a new model (or the same reference when nothing
 * changed). Undo/redo lives in `history.ts` and records whole snapshots.
 */

import { clone } from './clone.js';
import {
  BUILTIN_STYLES,
  DEFAULT_PAGE_SETUP,
  type Align,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Run,
  type StyleId,
} from './types.js';

/** Creates an empty document with one blank paragraph. */
export function createEmptyDocument(title = 'Untitled'): DocumentModel {
  return {
    meta: { title },
    styles: clone(BUILTIN_STYLES),
    body: [emptyParagraph()],
    sections: [{ pageSetup: clone(DEFAULT_PAGE_SETUP) }],
    footnotes: [],
    endnotes: [],
    comments: [],
    revisions: [],
    media: [],
    indexMarks: [],
  };
}

/** A paragraph with a single empty run. */
export function emptyParagraph(styleId: StyleId = 'Normal'): Paragraph {
  return { type: 'paragraph', styleId, runs: [{ text: '' }] };
}

/** Plain-text dump of the body (for search and smoke tests). */
export function documentPlainText(doc: DocumentModel): string {
  const lines: string[] = [];
  for (const block of doc.body) {
    lines.push(...blockPlainText(block));
  }
  return lines.join('\n');
}

function blockPlainText(block: Block): string[] {
  switch (block.type) {
    case 'paragraph': {
      const parts: string[] = [];
      for (const run of block.runs) {
        if (run.drawing !== undefined) {
          parts.push(...blockPlainText(run.drawing));
        } else {
          parts.push(run.text);
        }
      }
      return [parts.join('')];
    }
    case 'pageBreak':
    case 'sectionBreak':
      return [''];
    case 'toc':
      return ['[TOC]'];
    case 'index':
      return ['[INDEX]'];
    case 'crossRef':
      return [block.result ?? `[REF:${block.target}]`];
    case 'formField':
      return [`[FORM:${block.name}=${String(block.value ?? '')}]`];
    case 'equation':
      return [`[EQ:${block.linear}]`];
    case 'chart':
      return [`[CHART:${block.title ?? block.chartType}]`];
    case 'image':
      return [`[image:${block.alt ?? block.mediaId}]`];
    case 'shape':
      return [`[shape:${block.shapeType}]`];
    case 'textBox': {
      const inner = block.blocks.flatMap(blockPlainText);
      return [`[textbox:${inner.join(' ')}]`];
    }
    case 'table': {
      const rows: string[] = [];
      for (const row of block.rows) {
        const cells = row.cells.map((cell) =>
          cell.blocks
            .filter((b): b is Paragraph => b.type === 'paragraph')
            .map((p) => p.runs.map((r) => r.text).join(''))
            .join(' '),
        );
        rows.push(cells.join('\t'));
      }
      return rows;
    }
    default: {
      const _exhaustive: never = block;
      return [_exhaustive];
    }
  }
}

/** Replaces the entire body. */
export function setBody(doc: DocumentModel, body: Block[]): DocumentModel {
  return { ...doc, body };
}

/** Sets paragraph style at `index` when the block is a paragraph. */
export function setParagraphStyle(
  doc: DocumentModel,
  index: number,
  styleId: StyleId,
): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const next = [...doc.body];
  next[index] = { ...block, styleId };
  return { ...doc, body: next };
}

/** Sets paragraph alignment. */
export function setParagraphAlign(doc: DocumentModel, index: number, align: Align): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const next = [...doc.body];
  next[index] = { ...block, align };
  return { ...doc, body: next };
}

/** Replaces runs of a paragraph. */
export function setParagraphRuns(doc: DocumentModel, index: number, runs: Run[]): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const next = [...doc.body];
  next[index] = { ...block, runs: runs.length > 0 ? runs : [{ text: '' }] };
  return { ...doc, body: next };
}

/** Inserts a block at `index` (append when index === body.length). */
export function insertBlock(doc: DocumentModel, index: number, block: Block): DocumentModel {
  const next = [...doc.body];
  const at = Math.max(0, Math.min(index, next.length));
  next.splice(at, 0, block);
  return { ...doc, body: next };
}

/** Removes the block at `index`. Keeps at least one empty paragraph. */
export function removeBlock(doc: DocumentModel, index: number): DocumentModel {
  if (doc.body.length <= 1) {
    return { ...doc, body: [emptyParagraph()] };
  }
  const next = doc.body.filter((_, i) => i !== index);
  return { ...doc, body: next.length > 0 ? next : [emptyParagraph()] };
}

/** Applies character formatting to every run of a paragraph. */
export function formatParagraphRuns(
  doc: DocumentModel,
  index: number,
  patch: Omit<Run, 'text'>,
): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const runs = block.runs.map((run) => ({ ...run, ...patch }));
  return setParagraphRuns(doc, index, runs);
}

/** Deep-clone suitable for history snapshots. */
export function cloneDocument(doc: DocumentModel): DocumentModel {
  return clone(doc);
}

/** Builds a document from a list of plain-text lines. */
export function documentFromPlainText(text: string, title = 'Untitled'): DocumentModel {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const body: Block[] =
    lines.length === 0
      ? [emptyParagraph()]
      : lines.map((line) => ({
          type: 'paragraph' as const,
          styleId: 'Normal',
          runs: [{ text: line }],
        }));
  return { ...createEmptyDocument(title), body };
}

/** Adds or replaces a media item. */
export function upsertMedia(
  doc: DocumentModel,
  item: DocumentModel['media'][number],
): DocumentModel {
  const others = doc.media.filter((m) => m.id !== item.id);
  return { ...doc, media: [...others, item] };
}
