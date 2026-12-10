/**
 * Document factory and pure mutators.
 *
 * Every function returns a new model (or the same reference when nothing
 * changed). Undo/redo lives in `history.ts` and records snapshots.
 */

import { clone } from './clone.js';
import {
  BUILTIN_STYLES,
  DEFAULT_PAGE_SETUP,
  DOCUMENT_SCHEMA_VERSION,
  type Align,
  type Block,
  type DocumentModel,
  type DocumentStats,
  type HeaderFooter,
  type Paragraph,
  type Run,
  type StyleId,
  type Table,
  type TableCell,
  type TablePresetId,
  type TextCaseKind,
} from './types.js';

/** Creates an empty document with one blank paragraph. */
export function createEmptyDocument(title = 'Untitled'): DocumentModel {
  return {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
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

/** Plain-text representation of a single block. */
export function blockPlainText(block: Block): string[] {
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
          cell.blocks.flatMap(blockPlainText).join(' '),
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

/**
 * Splices text `[start, end) -> replacement` across `paragraph.runs` while
 * preserving formatting, links, drawings, notes, comments, bookmarks, tabs,
 * breaks, and other runs outside the edited span. Clears stale `bodyXml`.
 */
export function spliceParagraphText(
  paragraph: Paragraph,
  start: number,
  end: number,
  replacement: string,
): Paragraph {
  const runs = paragraph.runs.length > 0 ? paragraph.runs : [{ text: '' }];
  const s = Math.max(0, start);
  const e = Math.max(s, end);
  const nextRuns: Run[] = [];
  let cursor = 0;
  let inserted = false;

  for (const run of runs) {
    const len = run.text.length;
    const runStart = cursor;
    const runEnd = cursor + len;
    cursor = runEnd;

    // Non-text structural runs (drawings, notes, comments, bookmarks, tabs, breaks, opaque).
    const isStructural =
      run.drawing !== undefined ||
      run.noteRef !== undefined ||
      run.commentRef !== undefined ||
      run.bookmarkStart !== undefined ||
      run.bookmarkEnd !== undefined ||
      run.tab === true ||
      run.break !== undefined ||
      run.opaqueBlock === true;

    if (len === 0 && isStructural) {
      nextRuns.push(run);
      continue;
    }

    // Insertion point at the exact boundary of this run when start === end.
    if (!inserted && s === e && s >= runStart && s <= runEnd && !isStructural) {
      const local = s - runStart;
      nextRuns.push({
        ...run,
        text: run.text.slice(0, local) + replacement + run.text.slice(local),
      });
      inserted = true;
      continue;
    }

    // Completely before or after [s, e).
    if (runEnd <= s || runStart >= e) {
      nextRuns.push(run);
      continue;
    }

    // Overlaps [s, e).
    const keepLeft = s > runStart ? run.text.slice(0, s - runStart) : '';
    const keepRight = e < runEnd ? run.text.slice(e - runStart) : '';
    if (!inserted) {
      const combined = keepLeft + replacement + keepRight;
      if (combined.length > 0 || isStructural) {
        nextRuns.push({ ...run, text: combined });
      }
      inserted = true;
    } else if (keepRight.length > 0 || isStructural) {
      nextRuns.push({ ...run, text: keepRight });
    }
  }

  if (!inserted) {
    const lastPlainIdx = findLastPlainRunIndex(nextRuns);
    if (lastPlainIdx >= 0) {
      const target = nextRuns[lastPlainIdx]!;
      nextRuns[lastPlainIdx] = { ...target, text: target.text + replacement };
    } else {
      nextRuns.push({ text: replacement });
    }
  }

  const finalRuns = nextRuns.length > 0 ? nextRuns : [{ text: '' }];
  return {
    ...paragraph,
    runs: finalRuns,
    bodyXml: undefined,
    rawRels: undefined,
  };
}

/**
 * Updates a paragraph's visible text using a minimal prefix/suffix diff so
 * formatting and non-text runs outside the edited region survive intact.
 */
export function updateParagraphTextPreservingRuns(
  paragraph: Paragraph,
  nextText: string,
): Paragraph {
  const currentText = paragraph.runs.map((r) => r.text).join('');
  if (currentText === nextText) return paragraph;

  let prefix = 0;
  const minLen = Math.min(currentText.length, nextText.length);
  while (prefix < minLen && currentText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }

  let oldSuffix = currentText.length;
  let newSuffix = nextText.length;
  while (
    oldSuffix > prefix &&
    newSuffix > prefix &&
    currentText.charCodeAt(oldSuffix - 1) === nextText.charCodeAt(newSuffix - 1)
  ) {
    oldSuffix -= 1;
    newSuffix -= 1;
  }

  return spliceParagraphText(
    paragraph,
    prefix,
    oldSuffix,
    nextText.slice(prefix, newSuffix),
  );
}

function findLastPlainRunIndex(runs: Run[]): number {
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const r = runs[i];
    if (
      r !== undefined &&
      r.drawing === undefined &&
      r.noteRef === undefined &&
      r.commentRef === undefined &&
      r.opaqueBlock !== true
    ) {
      return i;
    }
  }
  return -1;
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
  next[index] = { ...block, styleId, pPrRawXml: undefined };
  return { ...doc, body: next };
}

/** Sets paragraph alignment. */
export function setParagraphAlign(doc: DocumentModel, index: number, align: Align): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const next = [...doc.body];
  next[index] = { ...block, align, pPrRawXml: undefined };
  return { ...doc, body: next };
}

/** Replaces runs of a paragraph and invalidates stale raw `bodyXml`. */
export function setParagraphRuns(doc: DocumentModel, index: number, runs: Run[]): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const next = [...doc.body];
  next[index] = {
    ...block,
    runs: runs.length > 0 ? runs : [{ text: '' }],
    bodyXml: undefined,
    rawRels: undefined,
  };
  return { ...doc, body: next };
}

/** Inserts a block at `index` (append when index === body.length) and shifts anchors. */
export function insertBlock(doc: DocumentModel, index: number, block: Block): DocumentModel {
  const next = [...doc.body];
  const at = Math.max(0, Math.min(index, next.length));
  next.splice(at, 0, block);
  const comments = doc.comments.map((c) => ({
    ...c,
    startBlock: c.startBlock >= at ? c.startBlock + 1 : c.startBlock,
    endBlock: c.endBlock >= at ? c.endBlock + 1 : c.endBlock,
  }));
  const revisions = doc.revisions.map((r) => ({
    ...r,
    blockIndex: r.blockIndex >= at ? r.blockIndex + 1 : r.blockIndex,
  }));
  const indexMarks = doc.indexMarks?.map((m) => ({
    ...m,
    blockIndex: m.blockIndex >= at ? m.blockIndex + 1 : m.blockIndex,
  }));
  return { ...doc, body: next, comments, revisions, indexMarks };
}

/** Removes the block at `index` and shifts anchors. Keeps at least one empty paragraph. */
export function removeBlock(doc: DocumentModel, index: number): DocumentModel {
  if (index < 0 || index >= doc.body.length) return doc;
  if (doc.body.length <= 1) {
    return {
      ...doc,
      body: [emptyParagraph()],
      comments: [],
      revisions: [],
      indexMarks: [],
    };
  }
  const next = doc.body.filter((_, i) => i !== index);
  const maxIdx = Math.max(0, next.length - 1);
  const comments = doc.comments.map((c) => ({
    ...c,
    startBlock: Math.min(maxIdx, c.startBlock > index ? c.startBlock - 1 : c.startBlock),
    endBlock: Math.min(maxIdx, c.endBlock > index ? c.endBlock - 1 : c.endBlock),
  }));
  const revisions = doc.revisions.map((r) => ({
    ...r,
    blockIndex: Math.min(maxIdx, r.blockIndex > index ? r.blockIndex - 1 : r.blockIndex),
  }));
  const indexMarks = doc.indexMarks
    ?.filter((m) => m.blockIndex !== index)
    .map((m) => ({
      ...m,
      blockIndex: m.blockIndex > index ? m.blockIndex - 1 : m.blockIndex,
    }));
  return {
    ...doc,
    body: next.length > 0 ? next : [emptyParagraph()],
    comments,
    revisions,
    indexMarks,
  };
}

function isStructuralOnlyRun(run: Run): boolean {
  return (
    run.text.length === 0 &&
    (run.drawing !== undefined ||
      run.opaqueBlock === true ||
      run.commentRef !== undefined ||
      run.noteRef !== undefined ||
      run.bookmarkStart !== undefined ||
      run.bookmarkEnd !== undefined)
  );
}

function canMergeAdjacentRuns(a: Run, b: Run): boolean {
  if (
    a.drawing !== undefined ||
    b.drawing !== undefined ||
    a.field !== undefined ||
    b.field !== undefined ||
    a.fieldResult === true ||
    b.fieldResult === true ||
    a.noteRef !== undefined ||
    b.noteRef !== undefined ||
    a.commentRef !== undefined ||
    b.commentRef !== undefined ||
    a.bookmarkStart !== undefined ||
    b.bookmarkStart !== undefined ||
    a.bookmarkEnd !== undefined ||
    b.bookmarkEnd !== undefined ||
    a.rawXml !== undefined ||
    b.rawXml !== undefined ||
    a.opaqueBlock === true ||
    b.opaqueBlock === true ||
    a.tab === true ||
    b.tab === true ||
    a.break !== undefined ||
    b.break !== undefined ||
    a.rPrChangeXml !== undefined ||
    b.rPrChangeXml !== undefined ||
    a.lastRenderedPageBreak === true ||
    b.lastRenderedPageBreak === true ||
    a.revisionId !== b.revisionId
  ) {
    return false;
  }
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.doubleStrike === b.doubleStrike &&
    a.caps === b.caps &&
    a.smallCaps === b.smallCaps &&
    a.vertAlign === b.vertAlign &&
    a.highlight === b.highlight &&
    a.shading === b.shading &&
    a.font === b.font &&
    a.sizePt === b.sizePt &&
    a.color === b.color &&
    a.link === b.link
  );
}

function coalesceRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const prev = out[out.length - 1];
    if (prev !== undefined && canMergeAdjacentRuns(prev, run)) {
      out[out.length - 1] = { ...prev, text: prev.text + run.text };
    } else {
      out.push(run);
    }
  }
  return out.length > 0 ? out : [{ text: '' }];
}

/** Applies character formatting to text runs of a paragraph without corrupting structural runs. */
export function formatParagraphRuns(
  doc: DocumentModel,
  index: number,
  patch: Omit<Run, 'text'>,
): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const runs = block.runs.map((run) => {
    if (isStructuralOnlyRun(run)) return run;
    return { ...run, ...patch, rawXml: undefined };
  });
  return setParagraphRuns(doc, index, coalesceRuns(runs));
}

/**
 * Applies character formatting strictly to the UTF-16 range `[start, end)` within a paragraph,
 * splitting runs at the selection boundaries while preserving surrounding runs and structural items.
 */
export function formatParagraphRange(
  doc: DocumentModel,
  index: number,
  start: number,
  end: number,
  patch: Omit<Run, 'text'>,
): DocumentModel {
  const block = doc.body[index];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const totalLen = block.runs.reduce((sum, r) => sum + r.text.length, 0);
  const s = Math.max(0, Math.min(start, totalLen));
  const e = Math.max(s, Math.min(end, totalLen));
  if (s >= e) return doc;

  const out: Run[] = [];
  let cursor = 0;
  for (const run of block.runs) {
    const len = run.text.length;
    const runStart = cursor;
    const runEnd = cursor + len;
    cursor = runEnd;

    if (isStructuralOnlyRun(run) || runEnd <= s || runStart >= e) {
      out.push(run);
      continue;
    }

    const leftCut = Math.max(0, s - runStart);
    const rightCut = Math.min(len, e - runStart);
    if (leftCut > 0) {
      out.push({ ...run, text: run.text.slice(0, leftCut) });
    }
    const mid = run.text.slice(leftCut, rightCut);
    if (mid.length > 0) {
      out.push({ ...run, ...patch, text: mid, rawXml: undefined });
    }
    if (rightCut < len) {
      out.push({ ...run, text: run.text.slice(rightCut) });
    }
  }

  return setParagraphRuns(doc, index, coalesceRuns(out));
}

/** Updates the text of a specific table cell while preserving its first paragraph's runs. */
export function updateTableCellText(
  doc: DocumentModel,
  blockIndex: number,
  rowIndex: number,
  cellIndex: number,
  nextText: string,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const row = block.rows[rowIndex];
  const cell = row?.cells[cellIndex];
  if (row === undefined || cell === undefined) return doc;

  const firstParaIdx = cell.blocks.findIndex((b) => b.type === 'paragraph');
  let nextCellBlocks: Block[];
  if (firstParaIdx >= 0) {
    const target = cell.blocks[firstParaIdx] as Paragraph;
    const updated = updateParagraphTextPreservingRuns(target, nextText);
    if (updated === target) return doc;
    nextCellBlocks = cell.blocks.map((b, i) => (i === firstParaIdx ? updated : b));
  } else {
    nextCellBlocks = [{ type: 'paragraph', styleId: 'Normal', runs: [{ text: nextText }] }];
  }

  const nextRows = block.rows.map((r, ri) =>
    ri !== rowIndex
      ? r
      : {
          ...r,
          cells: r.cells.map((c, ci) =>
            ci !== cellIndex ? c : { ...c, blocks: nextCellBlocks },
          ),
        },
  );
  const nextBody = [...doc.body];
  nextBody[blockIndex] = { ...block, rows: nextRows };
  return { ...doc, body: nextBody };
}

/** Appends a new blank row matching the table's column count. */
export function addTableRow(doc: DocumentModel, blockIndex: number): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const colCount = Math.max(1, block.rows[0]?.cells.length ?? 1);
  const newRow = {
    cells: Array.from({ length: colCount }, () => ({
      blocks: [emptyParagraph()],
    })),
  };
  const nextBody = [...doc.body];
  nextBody[blockIndex] = { ...block, rows: [...block.rows, newRow] };
  return { ...doc, body: nextBody };
}

/** Removes a row from a table (keeps at least one row). */
export function removeTableRow(
  doc: DocumentModel,
  blockIndex: number,
  rowIndex: number,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table' || block.rows.length <= 1) return doc;
  if (rowIndex < 0 || rowIndex >= block.rows.length) return doc;
  const nextBody = [...doc.body];
  nextBody[blockIndex] = { ...block, rows: block.rows.filter((_, i) => i !== rowIndex) };
  return { ...doc, body: nextBody };
}

/** Appends a new blank column to every row of a table. */
export function addTableColumn(doc: DocumentModel, blockIndex: number): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const nextBody = [...doc.body];
  nextBody[blockIndex] = {
    ...block,
    rows: block.rows.map((r) => ({
      ...r,
      cells: [...r.cells, { blocks: [emptyParagraph()] }],
    })),
  };
  return { ...doc, body: nextBody };
}

/** Removes a column from every row of a table (keeps at least one column). */
export function removeTableColumn(
  doc: DocumentModel,
  blockIndex: number,
  colIndex: number,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const maxCols = Math.min(...block.rows.map((r) => r.cells.length));
  if (maxCols <= 1 || colIndex < 0 || colIndex >= maxCols) return doc;
  const nextBody = [...doc.body];
  nextBody[blockIndex] = {
    ...block,
    rows: block.rows.map((r) => ({
      ...r,
      cells: r.cells.filter((_, ci) => ci !== colIndex),
    })),
  };
  return { ...doc, body: nextBody };
}

/** Merges a table cell horizontally with its immediate right neighbor (`colSpan`). */
export function mergeTableCellsRight(
  doc: DocumentModel,
  blockIndex: number,
  rowIndex: number,
  cellIndex: number,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const row = block.rows[rowIndex];
  if (row === undefined) return doc;
  const left = row.cells[cellIndex];
  const right = row.cells[cellIndex + 1];
  if (left === undefined || right === undefined) return doc;

  const leftText = left.blocks.flatMap(blockPlainText).join('').trim();
  const rightText = right.blocks.flatMap(blockPlainText).join('').trim();
  let mergedBlocks: Block[];
  if (leftText === '' && rightText !== '') {
    mergedBlocks = right.blocks;
  } else if (rightText === '') {
    mergedBlocks = left.blocks;
  } else {
    mergedBlocks = [...left.blocks, ...right.blocks];
  }

  const mergedCell = {
    ...left,
    colSpan: (left.colSpan ?? 1) + (right.colSpan ?? 1),
    blocks: mergedBlocks.length > 0 ? mergedBlocks : [emptyParagraph()],
  };
  const nextCells = row.cells.flatMap((c, ci) => {
    if (ci === cellIndex) return [mergedCell];
    if (ci === cellIndex + 1) return [];
    return [c];
  });
  const nextRows = block.rows.map((r, ri) => (ri === rowIndex ? { ...r, cells: nextCells } : r));
  const nextBody = [...doc.body];
  nextBody[blockIndex] = { ...block, rows: nextRows };
  return { ...doc, body: nextBody };
}

/** Splits a horizontally merged table cell (`colSpan > 1`) by inserting a blank cell to its right. */
export function splitTableCell(
  doc: DocumentModel,
  blockIndex: number,
  rowIndex: number,
  cellIndex: number,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const row = block.rows[rowIndex];
  const cell = row?.cells[cellIndex];
  if (row === undefined || cell === undefined) return doc;
  const span = cell.colSpan ?? 1;
  if (span <= 1) return doc;

  const nextSpan = span - 1;
  const updatedCell = { ...cell, colSpan: nextSpan > 1 ? nextSpan : undefined };
  const nextCells = [
    ...row.cells.slice(0, cellIndex),
    updatedCell,
    { blocks: [emptyParagraph()] },
    ...row.cells.slice(cellIndex + 1),
  ];
  const nextRows = block.rows.map((r, ri) => (ri === rowIndex ? { ...r, cells: nextCells } : r));
  const nextBody = [...doc.body];
  nextBody[blockIndex] = { ...block, rows: nextRows };
  return { ...doc, body: nextBody };
}

/** Sets or clears a table cell's background shading hex (`RRGGBB` without `#`). */
export function setTableCellShading(
  doc: DocumentModel,
  blockIndex: number,
  rowIndex: number,
  cellIndex: number,
  shading: string | undefined,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const row = block.rows[rowIndex];
  const cell = row?.cells[cellIndex];
  if (row === undefined || cell === undefined) return doc;

  const cleaned = shading?.replace(/^#/, '').trim().toUpperCase();
  const normalized =
    cleaned !== undefined && /^[0-9A-F]{6}$/.test(cleaned) ? cleaned : undefined;
  if (cell.shading === normalized) return doc;

  const nextRows = block.rows.map((r, ri) =>
    ri !== rowIndex
      ? r
      : {
          ...r,
          cells: r.cells.map((c, ci) =>
            ci !== cellIndex ? c : { ...c, shading: normalized },
          ),
        },
  );
  const nextBody = [...doc.body];
  nextBody[blockIndex] = { ...block, rows: nextRows };
  return { ...doc, body: nextBody };
}

/** Updates the text of a section's default header or footer while preserving PAGE/NUMPAGES fields. */
export function updateHeaderFooterText(
  doc: DocumentModel,
  sectionIndex: number,
  slot: 'header' | 'footer',
  nextText: string,
): DocumentModel {
  const section = doc.sections[sectionIndex];
  if (section === undefined) return doc;
  const current: HeaderFooter | undefined = section[slot];
  if (current === undefined) return doc;

  const firstParaIdx = current.blocks.findIndex((b) => b.type === 'paragraph');
  let nextBlocks: Block[];
  if (firstParaIdx >= 0) {
    const target = current.blocks[firstParaIdx] as Paragraph;
    const updated = updateParagraphTextPreservingRuns(target, nextText);
    if (updated === target) return doc;
    nextBlocks = current.blocks.map((b, i) => (i === firstParaIdx ? updated : b));
  } else {
    nextBlocks = [{ type: 'paragraph', styleId: 'Normal', runs: [{ text: nextText }] }];
  }

  const nextSections = doc.sections.map((s, i) =>
    i !== sectionIndex ? s : { ...s, [slot]: { blocks: nextBlocks } },
  );
  return { ...doc, sections: nextSections };
}

/** Computes live word, character, paragraph, and structural counts for the document body. */
export function documentStats(doc: DocumentModel): DocumentStats {
  const text = documentPlainText(doc);
  const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  const charactersNoSpaces = text.replace(/\s+/g, '').length;
  let paragraphs = 0;
  let tables = 0;
  let images = 0;
  const countBlocks = (blocks: readonly Block[]): void => {
    for (const b of blocks) {
      if (b.type === 'paragraph') {
        paragraphs += 1;
        for (const r of b.runs) {
          if (r.drawing?.type === 'image') images += 1;
        }
      } else if (b.type === 'image') {
        images += 1;
      } else if (b.type === 'table') {
        tables += 1;
        for (const r of b.rows) {
          for (const c of r.cells) countBlocks(c.blocks);
        }
      } else if (b.type === 'textBox') {
        countBlocks(b.blocks);
      }
    }
  };
  countBlocks(doc.body);
  return {
    words,
    characters: text.length,
    charactersNoSpaces,
    paragraphs,
    blocks: doc.body.length,
    tables,
    images,
    footnotes: doc.footnotes.length,
    endnotes: doc.endnotes.length,
    comments: doc.comments.length,
    readingMinutes: words === 0 ? 0 : Math.max(1, Math.ceil(words / 220)),
  };
}

/** Deep-clone suitable for full isolation. */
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

/** Transforms string case with French-aware Unicode rules. */
export function transformTextCase(text: string, kind: TextCaseKind): string {
  switch (kind) {
    case 'upper':
      return text.toLocaleUpperCase('fr-FR');
    case 'lower':
      return text.toLocaleLowerCase('fr-FR');
    case 'title':
      return text
        .toLocaleLowerCase('fr-FR')
        .replace(/(^|[\s\u00A0\-’'/(])(\p{L})/gu, (_m, sep: string, ch: string) => {
          return `${sep}${ch.toLocaleUpperCase('fr-FR')}`;
        });
    case 'sentence': {
      const lowered = text.toLocaleLowerCase('fr-FR');
      return lowered.replace(/(^|[.!?…]\s+)(\p{L})/gu, (_m, sep: string, ch: string) => {
        return `${sep}${ch.toLocaleUpperCase('fr-FR')}`;
      });
    }
  }
}

function cellPlainText(cell: TableCell | undefined): string {
  if (cell === undefined) return '';
  return cell.blocks.map((b) => blockPlainText(b)).join(' ').trim();
}

function parseSortableNumber(raw: string): number | null {
  const cleaned = raw
    .replace(/[\s\u00A0€$£%]/g, '')
    .replace(/,(\d{1,4})$/, '.$1');
  if (cleaned === '' || !/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Sorts a table's body rows by `colIndex` (`asc` or `desc`), preserving leading
 * header rows (`row.isHeader === true`) and smartly comparing numbers vs French text.
 */
export function sortTableByColumn(
  doc: DocumentModel,
  blockIndex: number,
  colIndex: number,
  direction: 'asc' | 'desc' = 'asc',
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table' || block.rows.length < 2) return doc;
  const hasVerticalMerge = block.rows.some((r) =>
    r.cells.some((c) => (c.rowSpan ?? 1) > 1 || c.vMerge !== undefined),
  );
  if (hasVerticalMerge) return doc;

  let headerCount = 0;
  while (headerCount < block.rows.length && block.rows[headerCount]?.isHeader === true) {
    headerCount += 1;
  }
  const headerRows = block.rows.slice(0, headerCount);
  const dataRows = block.rows.slice(headerCount);
  if (dataRows.length < 2) return doc;

  const mult = direction === 'desc' ? -1 : 1;
  const sorted = [...dataRows].sort((ra, rb) => {
    const aText = cellPlainText(ra.cells[colIndex]);
    const bText = cellPlainText(rb.cells[colIndex]);
    const aNum = parseSortableNumber(aText);
    const bNum = parseSortableNumber(bText);
    if (aNum !== null && bNum !== null) {
      return (aNum - bNum) * mult;
    }
    return aText.localeCompare(bText, 'fr', { numeric: true, sensitivity: 'base' }) * mult;
  });

  const nextTable: Table = { ...block, rows: [...headerRows, ...sorted] };
  return setBody(
    doc,
    doc.body.map((b, i) => (i === blockIndex ? nextTable : b)),
  );
}

/** Toggles `isHeader` (`w:tblHeader`) or `cantSplit` (`w:cantSplit`) on a table row. */
export function toggleTableRowFlag(
  doc: DocumentModel,
  blockIndex: number,
  rowIndex: number,
  flag: 'isHeader' | 'cantSplit',
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'table') return doc;
  const row = block.rows[rowIndex];
  if (row === undefined) return doc;
  const nextVal = row[flag] === true ? undefined : true;
  const nextRows = block.rows.map((r, ri) => (ri !== rowIndex ? r : { ...r, [flag]: nextVal }));
  const nextTable: Table = { ...block, rows: nextRows };
  return setBody(
    doc,
    doc.body.map((b, i) => (i === blockIndex ? nextTable : b)),
  );
}

function styleCellText(cell: TableCell, patch: { bold?: boolean; color?: string }): TableCell {
  return {
    ...cell,
    blocks: cell.blocks.map((b) => {
      if (b.type !== 'paragraph') return b;
      return {
        ...b,
        runs: b.runs.map((r) => ({
          ...r,
          ...(patch.bold !== undefined ? { bold: patch.bold } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
          rawXml: undefined,
        })),
      };
    }),
  };
}

/** Applies a cohesive Word-style visual preset to a table (borders, header row, striping). */
export function applyTablePreset(table: Table, preset: TablePresetId): Table {
  switch (preset) {
    case 'plain':
      return {
        ...table,
        borderStyle: 'grid',
        borderColor: 'D0D7DE',
        borderSizePt: 0.5,
        borderKind: 'single',
        rows: table.rows.map((row) => ({
          ...row,
          cells: row.cells.map((c) => ({ ...c, shading: undefined })),
        })),
      };
    case 'grid-light':
      return {
        ...table,
        borderStyle: 'grid',
        borderColor: 'CBD5E1',
        borderSizePt: 0.5,
        borderKind: 'single',
        rows: table.rows.map((row, ri) => ({
          ...row,
          isHeader: ri === 0 ? true : row.isHeader,
          cells: row.cells.map((c) =>
            ri === 0
              ? styleCellText({ ...c, shading: 'F1F5F9' }, { bold: true, color: '0F172A' })
              : { ...c, shading: undefined },
          ),
        })),
      };
    case 'sapphire-header':
      return {
        ...table,
        borderStyle: 'horizontal',
        borderColor: '1D4ED8',
        borderSizePt: 0.75,
        borderKind: 'single',
        rows: table.rows.map((row, ri) => ({
          ...row,
          isHeader: ri === 0 ? true : row.isHeader,
          cantSplit: true,
          cells: row.cells.map((c) =>
            ri === 0
              ? styleCellText({ ...c, shading: '1E3A8A' }, { bold: true, color: 'FFFFFF' })
              : { ...c, shading: ri % 2 === 0 ? 'EFF6FF' : undefined },
          ),
        })),
      };
    case 'striped':
      return {
        ...table,
        borderStyle: 'horizontal',
        borderColor: '94A3B8',
        borderSizePt: 0.5,
        borderKind: 'single',
        rows: table.rows.map((row, ri) => ({
          ...row,
          isHeader: ri === 0 ? true : row.isHeader,
          cells: row.cells.map((c) =>
            ri === 0
              ? styleCellText({ ...c, shading: '0F766E' }, { bold: true, color: 'FFFFFF' })
              : { ...c, shading: ri % 2 === 0 ? 'F0FDFA' : undefined },
          ),
        })),
      };
    case 'minimal':
      return {
        ...table,
        borderStyle: 'header',
        borderColor: '1F2937',
        borderSizePt: 1,
        borderKind: 'single',
        rows: table.rows.map((row, ri) => ({
          ...row,
          isHeader: ri === 0 ? true : row.isHeader,
          cells: row.cells.map((c) =>
            ri === 0
              ? styleCellText({ ...c, shading: undefined }, { bold: true, color: '111827' })
              : { ...c, shading: undefined },
          ),
        })),
      };
  }
}

/** Updates the text of an existing footnote in place. */
export function updateFootnoteText(
  doc: DocumentModel,
  noteId: string,
  nextText: string,
): DocumentModel {
  const idx = doc.footnotes.findIndex((n) => n.id === noteId);
  if (idx < 0) return doc;
  const note = doc.footnotes[idx]!;
  const firstParaIdx = note.blocks.findIndex((b) => b.type === 'paragraph');
  let nextBlocks: Block[];
  if (firstParaIdx >= 0) {
    const target = note.blocks[firstParaIdx] as Paragraph;
    const updated = updateParagraphTextPreservingRuns(target, nextText);
    if (updated === target) return doc;
    nextBlocks = note.blocks.map((b, i) => (i === firstParaIdx ? updated : b));
  } else {
    nextBlocks = [{ type: 'paragraph', styleId: 'Normal', runs: [{ text: nextText }] }];
  }
  const nextFootnotes = doc.footnotes.map((n, i) => (i === idx ? { ...n, blocks: nextBlocks } : n));
  return { ...doc, footnotes: nextFootnotes };
}

/** Appends a live `PAGE`, `NUMPAGES`, or `DATE` field run to a section header or footer. */
export function insertHeaderFooterField(
  doc: DocumentModel,
  sectionIndex: number,
  slot: 'header' | 'footer',
  kind: 'page' | 'numpages' | 'date',
): DocumentModel {
  const section = doc.sections[sectionIndex];
  if (section === undefined) return doc;
  const current: HeaderFooter = section[slot] ?? {
    blocks: [{ type: 'paragraph', styleId: 'Normal', runs: [] }],
  };
  const instruction = kind === 'page' ? 'PAGE' : kind === 'numpages' ? 'NUMPAGES' : 'DATE';
  const result =
    kind === 'page'
      ? '1'
      : kind === 'numpages'
        ? '1'
        : new Date().toLocaleDateString('fr-FR');
  const firstParaIdx = current.blocks.findIndex((b) => b.type === 'paragraph');
  const target: Paragraph =
    firstParaIdx >= 0
      ? (current.blocks[firstParaIdx] as Paragraph)
      : { type: 'paragraph', styleId: 'Normal', runs: [] };
  const hasLeadingText = target.runs.some((r) => r.text.trim() !== '' || r.field !== undefined);
  const sep = hasLeadingText ? [{ text: kind === 'numpages' ? ' / ' : ' — ' }] : [];
  const prefix = kind === 'page' && !hasLeadingText ? [{ text: 'Page ' }] : [];
  const nextPara: Paragraph = {
    ...target,
    bodyXml: undefined,
    pPrRawXml: undefined,
    runs: [
      ...target.runs.filter((r) => r.text !== '' || r.field !== undefined),
      ...sep,
      ...prefix,
      { text: result, field: { instruction, result } },
    ],
  };
  const nextBlocks: Block[] =
    firstParaIdx >= 0
      ? current.blocks.map((b, i) => (i === firstParaIdx ? nextPara : b))
      : [nextPara, ...current.blocks];
  const nextSections = doc.sections.map((s, i) =>
    i !== sectionIndex ? s : { ...s, [slot]: { blocks: nextBlocks } },
  );
  return { ...doc, sections: nextSections };
}
