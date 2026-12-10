/**
 * Lossless bidirectional bridge between PageForge's `DocumentModel` and
 * ProseMirror (`pageforgeSchema`).
 *
 * Invariant: any paragraph, table, or rich atom block that was NOT modified
 * inside ProseMirror serializes back to its exact original `Block` reference,
 * preserving OOXML `bodyXml`, `pPrRawXml`, `rawRels`, `rawXml`, `sectPr`,
 * `opaqueParts`, complex fields, and notes 100% verbatim.
 */

import {
  emptyParagraph,
  emuToPx,
  type Align,
  type Block,
  type Comment,
  type DocumentModel,
  type Paragraph,
  type Revision,
  type Run,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';
import type { Mark, Node as PMNode } from 'prosemirror-model';

import { pageforgeSchema, sanitizeLinkHref } from './schema.js';

export interface StoredBlockEntry<T extends Block = Block> {
  original: T;
  signature: string;
}

export interface BridgeContext {
  sourceDoc: DocumentModel;
  paragraphsByUid: Map<string, StoredBlockEntry<Paragraph>>;
  tablesByUid: Map<string, StoredBlockEntry<Table>>;
  atomsByUid: Map<string, Block>;
  runsByUid: Map<string, Run>;
  revisionsById: Map<string, Revision>;
  /** Tracks live-typed revision metadata created in the current session. */
  liveRevisions: Map<string, Revision>;
}

function isOpaqueInlineRun(run: Run): boolean {
  return (
    run.drawing !== undefined ||
    run.field !== undefined ||
    run.fieldResult === true ||
    run.rawXml !== undefined ||
    run.opaqueBlock === true ||
    run.bookmarkStart !== undefined ||
    run.bookmarkEnd !== undefined ||
    run.rPrChangeXml !== undefined ||
    run.lastRenderedPageBreak === true
  );
}

function runAtomLabel(run: Run): string {
  if (run.drawing !== undefined) {
    if (run.drawing.type === 'image') return `[image:${run.drawing.alt ?? run.drawing.mediaId}]`;
    return `[${run.drawing.type}]`;
  }
  if (run.field !== undefined) return run.field.result ?? `[${run.field.instruction}]`;
  return run.text;
}

function marksForRun(
  run: Run,
  openComments: ReadonlySet<string>,
  revisionsById: ReadonlyMap<string, Revision>,
): Mark[] {
  const s = pageforgeSchema.marks;
  const out: Mark[] = [];
  if (run.bold === true) out.push(s.bold!.create());
  if (run.italic === true) out.push(s.italic!.create());
  if (run.underline === true) out.push(s.underline!.create());
  if (run.strike === true) out.push(s.strike!.create());
  if (run.doubleStrike === true) out.push(s.doubleStrike!.create());
  if (run.caps === true) out.push(s.caps!.create());
  if (run.smallCaps === true) out.push(s.smallCaps!.create());
  if (run.vertAlign === 'superscript' || run.vertAlign === 'subscript') {
    out.push(s.vertAlign!.create({ value: run.vertAlign }));
  }
  if (
    run.font !== undefined ||
    run.sizePt !== undefined ||
    run.color !== undefined ||
    run.highlight !== undefined ||
    run.shading !== undefined
  ) {
    out.push(
      s.textStyle!.create({
        font: run.font ?? null,
        sizePt: run.sizePt ?? null,
        color: run.color ?? null,
        highlight: run.highlight ?? null,
        shading: run.shading ?? null,
      }),
    );
  }
  if (run.link !== undefined) {
    const safe = sanitizeLinkHref(run.link);
    if (safe !== null) out.push(s.link!.create({ href: safe }));
  }
  if (run.revisionId !== undefined) {
    const rev = revisionsById.get(run.revisionId);
    const isDel = rev?.kind === 'delete' || run.revisionId.startsWith('del');
    const markType = isDel ? s.revisionDel! : s.revisionIns!;
    out.push(
      markType.create({
        id: run.revisionId,
        author: rev?.author ?? '',
        dateIso: rev?.dateIso ?? '',
      }),
    );
  }
  for (const cid of openComments) {
    out.push(s.commentAnchor!.create({ id: cid }));
  }
  return out;
}

function paragraphToPmNode(
  para: Paragraph,
  uid: string,
  ctx: BridgeContext,
  seq: { run: number },
): PMNode {
  const inlineNodes: PMNode[] = [];
  const openComments = new Set<string>();

  for (const run of para.runs) {
    if (run.commentRef !== undefined) {
      if (run.commentRef.edge === 'start') {
        openComments.add(run.commentRef.id);
      } else if (run.commentRef.edge === 'end') {
        openComments.delete(run.commentRef.id);
      }
      if (run.text.length === 0 && !isOpaqueInlineRun(run)) {
        continue;
      }
    }

    if (run.noteRef !== undefined) {
      inlineNodes.push(
        pageforgeSchema.nodes.note_ref!.create({
          kind: run.noteRef.kind,
          id: run.noteRef.id,
        }),
      );
      continue;
    }

    if (run.tab === true && run.text.length === 0 && !isOpaqueInlineRun(run)) {
      inlineNodes.push(pageforgeSchema.nodes.tab_atom!.create());
      continue;
    }

    if (run.break === 'line' && run.text.length === 0 && !isOpaqueInlineRun(run)) {
      inlineNodes.push(pageforgeSchema.nodes.hard_break!.create());
      continue;
    }

    if (isOpaqueInlineRun(run)) {
      seq.run += 1;
      const runUid = `r_${String(seq.run)}`;
      ctx.runsByUid.set(runUid, run);
      const img = run.drawing?.type === 'image' ? run.drawing : undefined;
      const w =
        img !== undefined
          ? (img.geometry !== undefined ? emuToPx(img.geometry.widthEmu) : (img.widthPx ?? null))
          : null;
      const h =
        img !== undefined
          ? (img.geometry !== undefined ? emuToPx(img.geometry.heightEmu) : (img.heightPx ?? null))
          : null;
      inlineNodes.push(
        pageforgeSchema.nodes.inline_run_atom!.create({
          runUid,
          label: runAtomLabel(run),
          mediaId: img?.mediaId ?? null,
          widthPx: w,
          heightPx: h,
        }),
      );
      continue;
    }

    if (run.text.length > 0) {
      const marks = marksForRun(run, openComments, ctx.revisionsById);
      inlineNodes.push(pageforgeSchema.text(run.text, marks));
    }
  }

  const node = pageforgeSchema.nodes.paragraph!.create(
    {
      blockUid: uid,
      styleId: para.styleId ?? 'Normal',
      align: para.align ?? null,
      indentLeft: para.indent?.left ?? null,
      indentRight: para.indent?.right ?? null,
      indentFirstLine: para.indent?.firstLine ?? null,
      tabsJson: para.tabs !== undefined && para.tabs.length > 0 ? JSON.stringify(para.tabs) : null,
      spacingBefore: para.spacing?.before ?? null,
      spacingAfter: para.spacing?.after ?? null,
      spacingLine: para.spacing?.line ?? null,
      spacingLineRule: para.spacing?.lineRule ?? null,
      keepNext: para.keepNext === true,
      keepLines: para.keepLines === true,
      border: para.border ?? null,
      shading: para.shading ?? null,
      listType: para.list?.type ?? null,
      listLevel: para.list?.level ?? 0,
      listNumId: para.list?.numId ?? null,
    },
    inlineNodes,
  );
  ctx.paragraphsByUid.set(uid, { original: para, signature: JSON.stringify(node.toJSON()) });
  return node;
}

function blockToPmNode(
  block: Block,
  ctx: BridgeContext,
  seq: { block: number; run: number },
): PMNode {
  seq.block += 1;
  const uid = `b_${String(seq.block)}`;

  if (block.type === 'paragraph') {
    return paragraphToPmNode(block, uid, ctx, seq);
  }
  if (block.type === 'table') {
    // Translate OOXML `vMerge: 'restart' / 'continue'` into ProseMirror `rowspan` + omitted continuations.
    const rowSpans: number[][] = block.rows.map((r) => r.cells.map((c) => c.rowSpan ?? 1));
    const omitCell: boolean[][] = block.rows.map((r) => r.cells.map(() => false));
    for (let ri = 0; ri < block.rows.length; ri += 1) {
      const row = block.rows[ri]!;
      for (let ci = 0; ci < row.cells.length; ci += 1) {
        const cell = row.cells[ci]!;
        if (cell.vMerge === 'continue') {
          omitCell[ri]![ci] = true;
        } else if (cell.vMerge === 'restart') {
          let span = 1;
          for (let nr = ri + 1; nr < block.rows.length; nr += 1) {
            if (block.rows[nr]?.cells[ci]?.vMerge === 'continue') span += 1;
            else break;
          }
          rowSpans[ri]![ci] = Math.max(rowSpans[ri]![ci] ?? 1, span);
        }
      }
    }

    const pmRows = block.rows.map((row, ri) => {
      const pmCells: PMNode[] = [];
      row.cells.forEach((cell, ci) => {
        if (omitCell[ri]?.[ci] === true) return;
        const innerBlocks =
          cell.blocks.length > 0
            ? cell.blocks.map((inner) => blockToPmNode(inner, ctx, seq))
            : [paragraphToPmNode(emptyParagraph(), `${uid}_ep_${String(++seq.block)}`, ctx, seq)];
        pmCells.push(
          pageforgeSchema.nodes.table_cell!.create(
            {
              colspan: cell.colSpan ?? 1,
              rowspan: rowSpans[ri]?.[ci] ?? 1,
              shading: cell.shading ?? null,
            },
            innerBlocks,
          ),
        );
      });
      return pageforgeSchema.nodes.table_row!.create(
        { isHeader: row.isHeader === true, cantSplit: row.cantSplit === true },
        pmCells.length > 0
          ? pmCells
          : [pageforgeSchema.nodes.table_cell!.create(null, [pageforgeSchema.nodes.paragraph!.create()])],
      );
    });
    const tableNode = pageforgeSchema.nodes.table!.create(
      {
        blockUid: uid,
        borderStyle: block.borderStyle ?? null,
        borderColor: block.borderColor ?? null,
        borderSizePt: block.borderSizePt ?? null,
        borderKind: block.borderKind ?? null,
      },
      pmRows.length > 0
        ? pmRows
        : [
            pageforgeSchema.nodes.table_row!.create(null, [
              pageforgeSchema.nodes.table_cell!.create(null, [
                pageforgeSchema.nodes.paragraph!.create(),
              ]),
            ]),
          ],
    );
    ctx.tablesByUid.set(uid, { original: block, signature: JSON.stringify(tableNode.toJSON()) });
    return tableNode;
  }
  if (block.type === 'pageBreak') {
    return pageforgeSchema.nodes.page_break!.create();
  }
  if (block.type === 'sectionBreak') {
    ctx.atomsByUid.set(uid, block);
    return pageforgeSchema.nodes.section_break!.create({
      sectionIndex: block.sectionIndex,
      blockUid: uid,
    });
  }

  ctx.atomsByUid.set(uid, block);
  return pageforgeSchema.nodes.rich_atom_block!.create({
    blockUid: uid,
    kind: block.type,
    payloadJson: JSON.stringify(block),
  });
}

/** Converts a `DocumentModel` into a ProseMirror `Node` and preservation context. */
export function documentToPm(doc: DocumentModel): { pmDoc: PMNode; ctx: BridgeContext } {
  const ctx: BridgeContext = {
    sourceDoc: doc,
    paragraphsByUid: new Map(),
    tablesByUid: new Map(),
    atomsByUid: new Map(),
    runsByUid: new Map(),
    revisionsById: new Map(doc.revisions.map((r) => [r.id, r])),
    liveRevisions: new Map(),
  };
  const seq = { block: 0, run: 0 };
  const sourceBlocks = doc.body.length > 0 ? doc.body : [emptyParagraph()];
  const children = sourceBlocks.map((b) => blockToPmNode(b, ctx, seq));
  const pmDoc = pageforgeSchema.nodes.doc!.create(null, children);
  return { pmDoc, ctx };
}

interface ExtractedRevisionAgg {
  id: string;
  kind: 'insert' | 'delete';
  author: string;
  dateIso: string;
  blockIndex: number;
  text: string;
}

function pmNodeToParagraph(
  node: PMNode,
  blockIndex: number,
  ctx: BridgeContext,
  revAgg: Map<string, ExtractedRevisionAgg>,
  commentBlocks: Map<string, { start: number; end: number }>,
): Paragraph {
  const uid = typeof node.attrs.blockUid === 'string' ? node.attrs.blockUid : null;
  const stored = uid !== null ? ctx.paragraphsByUid.get(uid) : undefined;
  if (stored !== undefined && JSON.stringify(node.toJSON()) === stored.signature) {
    // Untouched paragraph: preserve OOXML verbatim!
    for (const r of stored.original.runs) {
      if (r.commentRef !== undefined) {
        const prev = commentBlocks.get(r.commentRef.id);
        commentBlocks.set(r.commentRef.id, {
          start: prev !== undefined ? Math.min(prev.start, blockIndex) : blockIndex,
          end: prev !== undefined ? Math.max(prev.end, blockIndex) : blockIndex,
        });
      }
    }
    return stored.original;
  }

  const runs: Run[] = [];
  let activeComments = new Set<string>();

  const syncCommentEdges = (nextComments: Set<string>): void => {
    for (const cid of activeComments) {
      if (!nextComments.has(cid)) {
        runs.push({ text: '', commentRef: { id: cid, edge: 'end' } });
        runs.push({ text: '', commentRef: { id: cid, edge: 'ref' } });
      }
    }
    for (const cid of nextComments) {
      if (!activeComments.has(cid)) {
        runs.push({ text: '', commentRef: { id: cid, edge: 'start' } });
      }
      const prev = commentBlocks.get(cid);
      commentBlocks.set(cid, {
        start: prev !== undefined ? Math.min(prev.start, blockIndex) : blockIndex,
        end: prev !== undefined ? Math.max(prev.end, blockIndex) : blockIndex,
      });
    }
    activeComments = nextComments;
  };

  node.forEach((child) => {
    if (child.isText) {
      const text = child.text ?? '';
      if (text.length === 0) return;

      const run: Run = { text };
      const curComments = new Set<string>();
      for (const mark of child.marks) {
        switch (mark.type.name) {
          case 'bold':
            run.bold = true;
            break;
          case 'italic':
            run.italic = true;
            break;
          case 'underline':
            run.underline = true;
            break;
          case 'strike':
            run.strike = true;
            break;
          case 'doubleStrike':
            run.doubleStrike = true;
            break;
          case 'caps':
            run.caps = true;
            break;
          case 'smallCaps':
            run.smallCaps = true;
            break;
          case 'vertAlign':
            if (mark.attrs.value === 'superscript' || mark.attrs.value === 'subscript') {
              run.vertAlign = mark.attrs.value;
            }
            break;
          case 'textStyle':
            if (typeof mark.attrs.font === 'string' && mark.attrs.font !== '') {
              run.font = mark.attrs.font;
            }
            if (typeof mark.attrs.sizePt === 'number' && mark.attrs.sizePt > 0) {
              run.sizePt = mark.attrs.sizePt;
            }
            if (typeof mark.attrs.color === 'string' && mark.attrs.color !== '') {
              run.color = mark.attrs.color;
            }
            if (typeof mark.attrs.highlight === 'string' && mark.attrs.highlight !== '') {
              run.highlight = mark.attrs.highlight;
            }
            if (typeof mark.attrs.shading === 'string' && mark.attrs.shading !== '') {
              run.shading = mark.attrs.shading;
            }
            break;
          case 'link': {
            const href = sanitizeLinkHref(
              typeof mark.attrs.href === 'string' ? mark.attrs.href : null,
            );
            if (href !== null) run.link = href;
            break;
          }
          case 'revisionIns':
          case 'revisionDel': {
            const revId = typeof mark.attrs.id === 'string' ? mark.attrs.id : '';
            if (revId !== '') {
              run.revisionId = revId;
              const existing = revAgg.get(revId);
              if (existing !== undefined) {
                existing.text += text;
              } else {
                revAgg.set(revId, {
                  id: revId,
                  kind: mark.type.name === 'revisionDel' ? 'delete' : 'insert',
                  author:
                    typeof mark.attrs.author === 'string' && mark.attrs.author !== ''
                      ? mark.attrs.author
                      : 'Auteur',
                  dateIso:
                    typeof mark.attrs.dateIso === 'string' && mark.attrs.dateIso !== ''
                      ? mark.attrs.dateIso
                      : new Date().toISOString(),
                  blockIndex,
                  text,
                });
              }
            }
            break;
          }
          case 'commentAnchor': {
            const cid = typeof mark.attrs.id === 'string' ? mark.attrs.id : '';
            if (cid !== '') curComments.add(cid);
            break;
          }
        }
      }
      syncCommentEdges(curComments);
      runs.push(run);
      return;
    }

    if (child.type.name === 'note_ref') {
      runs.push({
        text: '',
        noteRef: {
          kind: child.attrs.kind === 'endnote' ? 'endnote' : 'footnote',
          id: String(child.attrs.id ?? ''),
        },
      });
      return;
    }

    if (child.type.name === 'tab_atom') {
      runs.push({ text: '', tab: true });
      return;
    }

    if (child.type.name === 'hard_break') {
      runs.push({ text: '', break: 'line' });
      return;
    }

    if (child.type.name === 'inline_run_atom') {
      const runUid = typeof child.attrs.runUid === 'string' ? child.attrs.runUid : '';
      const originalRun = ctx.runsByUid.get(runUid);
      if (originalRun !== undefined) {
        runs.push(originalRun);
      }
    }
  });

  syncCommentEdges(new Set());

  const alignAttr = node.attrs.align;
  const align: Align | undefined =
    alignAttr === 'left' || alignAttr === 'center' || alignAttr === 'right' || alignAttr === 'justify'
      ? alignAttr
      : undefined;

  const indentLeft = typeof node.attrs.indentLeft === 'number' ? node.attrs.indentLeft : undefined;
  const indentRight = typeof node.attrs.indentRight === 'number' ? node.attrs.indentRight : undefined;
  const indentFirstLine =
    typeof node.attrs.indentFirstLine === 'number' ? node.attrs.indentFirstLine : undefined;
  const indent =
    indentLeft !== undefined || indentRight !== undefined || indentFirstLine !== undefined
      ? { left: indentLeft, right: indentRight, firstLine: indentFirstLine }
      : undefined;

  const spacingBefore =
    typeof node.attrs.spacingBefore === 'number' ? node.attrs.spacingBefore : undefined;
  const spacingAfter =
    typeof node.attrs.spacingAfter === 'number' ? node.attrs.spacingAfter : undefined;
  const spacingLine =
    typeof node.attrs.spacingLine === 'number' ? node.attrs.spacingLine : undefined;
  const spacingLineRule =
    node.attrs.spacingLineRule === 'auto' ||
    node.attrs.spacingLineRule === 'exact' ||
    node.attrs.spacingLineRule === 'atLeast'
      ? node.attrs.spacingLineRule
      : undefined;
  const spacing =
    spacingBefore !== undefined ||
    spacingAfter !== undefined ||
    spacingLine !== undefined ||
    spacingLineRule !== undefined
      ? {
          before: spacingBefore,
          after: spacingAfter,
          line: spacingLine,
          lineRule: spacingLineRule,
        }
      : undefined;

  const listType =
    node.attrs.listType === 'bullet' || node.attrs.listType === 'number'
      ? node.attrs.listType
      : undefined;
  const listLevel = typeof node.attrs.listLevel === 'number' ? node.attrs.listLevel : 0;
  const listNumId = typeof node.attrs.listNumId === 'string' ? node.attrs.listNumId : undefined;
  const list =
    listType !== undefined ? { type: listType, level: listLevel, numId: listNumId } : undefined;

  const orig = stored?.original;
  let tabs = orig?.tabs;
  if (typeof node.attrs.tabsJson === 'string' && node.attrs.tabsJson !== '') {
    try {
      const parsed = JSON.parse(node.attrs.tabsJson) as Paragraph['tabs'];
      if (Array.isArray(parsed)) tabs = parsed.length > 0 ? parsed : undefined;
    } catch {
      // Ignore malformed tabsJson.
    }
  } else if (node.attrs.tabsJson === '') {
    tabs = undefined;
  }
  const rawBorder = node.attrs.border;
  const border: Paragraph['border'] =
    rawBorder === 'bottom' || rawBorder === 'box' || rawBorder === 'left-accent' || rawBorder === 'none'
      ? rawBorder
      : undefined;
  const shading =
    typeof node.attrs.shading === 'string' && /^[0-9A-Fa-f]{6}$/.test(node.attrs.shading)
      ? node.attrs.shading.toUpperCase()
      : undefined;
  const keepNext = node.attrs.keepNext === true ? true : undefined;
  const keepLines = node.attrs.keepLines === true ? true : undefined;

  const para: Paragraph = {
    type: 'paragraph',
    styleId: typeof node.attrs.styleId === 'string' ? node.attrs.styleId : 'Normal',
    align,
    indent,
    tabs,
    spacing,
    border,
    shading,
    list,
    runs: runs.length > 0 ? runs : [{ text: '' }],
    bookmark: orig?.bookmark,
    bookmarks: orig?.bookmarks,
    caption: orig?.caption,
    keepNext,
    keepLines,
    widowControl: orig?.widowControl,
    sectionEndIndex: orig?.sectionEndIndex,
  };
  return para;
}

function pmNodeToBlock(
  node: PMNode,
  blockIndex: number,
  ctx: BridgeContext,
  revAgg: Map<string, ExtractedRevisionAgg>,
  commentBlocks: Map<string, { start: number; end: number }>,
): Block {
  if (node.type.name === 'paragraph') {
    return pmNodeToParagraph(node, blockIndex, ctx, revAgg, commentBlocks);
  }

  if (node.type.name === 'table') {
    const uid = typeof node.attrs.blockUid === 'string' ? node.attrs.blockUid : null;
    const stored = uid !== null ? ctx.tablesByUid.get(uid) : undefined;
    if (stored !== undefined && JSON.stringify(node.toJSON()) === stored.signature) {
      return stored.original;
    }
    // Reconstruct OOXML vMerge continuation cells for every ProseMirror rowspan > 1.
    const activeSpans: Array<{ remaining: number; colSpan: number }> = [];
    const rows: TableRow[] = [];
    node.forEach((rowNode) => {
      if (rowNode.type.name !== 'table_row') return;
      const cells: TableCell[] = [];
      let colCursor = 0;
      const flushSpansAt = () => {
        while (activeSpans[colCursor] !== undefined && activeSpans[colCursor]!.remaining > 0) {
          const span = activeSpans[colCursor]!;
          cells.push({
            blocks: [emptyParagraph()],
            colSpan: span.colSpan > 1 ? span.colSpan : undefined,
            vMerge: 'continue',
          });
          for (let k = 0; k < span.colSpan; k += 1) {
            const slot = activeSpans[colCursor + k];
            if (slot !== undefined) slot.remaining -= 1;
          }
          colCursor += span.colSpan;
        }
      };

      rowNode.forEach((cellNode) => {
        if (cellNode.type.name !== 'table_cell' && cellNode.type.name !== 'table_header') return;
        flushSpansAt();
        const innerBlocks: Block[] = [];
        cellNode.forEach((child) => {
          innerBlocks.push(pmNodeToBlock(child, blockIndex, ctx, revAgg, commentBlocks));
        });
        const colSpan = typeof cellNode.attrs.colspan === 'number' ? cellNode.attrs.colspan : 1;
        const rowSpan = typeof cellNode.attrs.rowspan === 'number' ? cellNode.attrs.rowspan : 1;
        const shading =
          typeof cellNode.attrs.shading === 'string' && /^[0-9A-Fa-f]{6}$/.test(cellNode.attrs.shading)
            ? cellNode.attrs.shading.toUpperCase()
            : undefined;
        cells.push({
          blocks: innerBlocks.length > 0 ? innerBlocks : [emptyParagraph()],
          colSpan: colSpan > 1 ? colSpan : undefined,
          rowSpan: rowSpan > 1 ? rowSpan : undefined,
          vMerge: rowSpan > 1 ? 'restart' : undefined,
          shading,
        });
        if (rowSpan > 1) {
          for (let k = 0; k < colSpan; k += 1) {
            activeSpans[colCursor + k] = { remaining: rowSpan - 1, colSpan };
          }
        }
        colCursor += colSpan;
      });
      flushSpansAt();
      rows.push({
        cells,
        isHeader: rowNode.attrs.isHeader === true ? true : undefined,
        cantSplit: rowNode.attrs.cantSplit === true ? true : undefined,
      });
    });
    const orig = stored?.original;
    const rawBorder = node.attrs.borderStyle;
    const borderStyle: Table['borderStyle'] =
      rawBorder === 'grid' ||
      rawBorder === 'outer' ||
      rawBorder === 'horizontal' ||
      rawBorder === 'header' ||
      rawBorder === 'none'
        ? rawBorder
        : orig?.borderStyle;
    const borderColor =
      typeof node.attrs.borderColor === 'string' && /^[0-9A-Fa-f]{6}$/.test(node.attrs.borderColor)
        ? node.attrs.borderColor.toUpperCase()
        : orig?.borderColor;
    const borderSizePt =
      typeof node.attrs.borderSizePt === 'number' && node.attrs.borderSizePt > 0
        ? node.attrs.borderSizePt
        : orig?.borderSizePt;
    const rawKind = node.attrs.borderKind;
    const borderKind: Table['borderKind'] =
      rawKind === 'single' || rawKind === 'double' || rawKind === 'dashed' || rawKind === 'dotted'
        ? rawKind
        : orig?.borderKind;
    return {
      type: 'table',
      rows,
      styleId: orig?.styleId,
      borderStyle,
      borderColor,
      borderSizePt,
      borderKind,
      widthTwips: orig?.widthTwips,
      captionId: orig?.captionId,
    };
  }

  if (node.type.name === 'page_break') {
    return { type: 'pageBreak' };
  }

  if (node.type.name === 'section_break') {
    const uid = typeof node.attrs.blockUid === 'string' ? node.attrs.blockUid : '';
    const orig = ctx.atomsByUid.get(uid);
    if (orig?.type === 'sectionBreak') return orig;
    return {
      type: 'sectionBreak',
      sectionIndex: typeof node.attrs.sectionIndex === 'number' ? node.attrs.sectionIndex : 0,
    };
  }

  if (node.type.name === 'rich_atom_block') {
    const uid = typeof node.attrs.blockUid === 'string' ? node.attrs.blockUid : '';
    const orig = ctx.atomsByUid.get(uid);
    if (orig !== undefined) return orig;
    const payload = typeof node.attrs.payloadJson === 'string' ? node.attrs.payloadJson : '';
    if (payload !== '') {
      try {
        return JSON.parse(payload) as Block;
      } catch {
        // Fallback to empty paragraph if payload is malformed.
      }
    }
  }

  return emptyParagraph();
}

/** Serializes a ProseMirror document back into a lossless `DocumentModel`. */
export function pmToDocument(
  pmDoc: PMNode,
  ctx: BridgeContext,
  extra?: {
    comments?: Comment[];
    trackChanges?: boolean;
  },
): DocumentModel {
  const revAgg = new Map<string, ExtractedRevisionAgg>();
  const commentBlocks = new Map<string, { start: number; end: number }>();

  const body: Block[] = [];
  pmDoc.forEach((child, _offset, index) => {
    body.push(pmNodeToBlock(child, index, ctx, revAgg, commentBlocks));
  });

  // Reconcile revisions: preserve existing non-live revisions + update/add live revisions.
  const baseRevs = ctx.sourceDoc.revisions;
  const nextRevs: Revision[] = [];
  const seenRevIds = new Set<string>();

  for (const rev of baseRevs) {
    seenRevIds.add(rev.id);
    const live = revAgg.get(rev.id);
    if (live !== undefined) {
      nextRevs.push({
        ...rev,
        blockIndex: live.blockIndex,
        text: live.text,
      });
    } else if (!ctx.liveRevisions.has(rev.id)) {
      nextRevs.push(rev);
    }
  }
  for (const [revId, agg] of revAgg.entries()) {
    if (seenRevIds.has(revId)) continue;
    seenRevIds.add(revId);
    const meta = ctx.liveRevisions.get(revId);
    nextRevs.push({
      id: agg.id,
      kind: meta?.kind ?? agg.kind,
      author: meta?.author ?? agg.author,
      dateIso: meta?.dateIso ?? agg.dateIso,
      blockIndex: agg.blockIndex,
      text: agg.text,
      status: 'pending',
    });
  }

  const baseComments = extra?.comments ?? ctx.sourceDoc.comments;
  const nextComments: Comment[] = baseComments.map((c) => {
    const span = commentBlocks.get(c.id);
    if (span === undefined) return c;
    return { ...c, startBlock: span.start, endBlock: span.end };
  });

  return {
    ...ctx.sourceDoc,
    body: body.length > 0 ? body : [emptyParagraph()],
    revisions: nextRevs,
    comments: nextComments,
    trackChanges: extra?.trackChanges ?? ctx.sourceDoc.trackChanges,
  };
}
