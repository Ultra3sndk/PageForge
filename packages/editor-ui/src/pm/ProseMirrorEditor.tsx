/**
 * Live ProseMirror editor surface mounted inside `.pf-page-body` with:
 * - Lossless `DocumentModel` bridge (`documentToPm` / `pmToDocument`)
 * - React Portal NodeViews for rich blocks (SVG charts, MathML equations, images/shapes/textboxes)
 * - Multi-paragraph formatting, rich HTML paste sanitization, nested lists, prosemirror-tables
 * - Live Track Changes interception & word-span Comment anchoring
 * - Fine-grained `prosemirror-history` Undo/Redo
 * - Full SSR fallback markup when rendered server-side (`typeof window === 'undefined'`)
 */

import {
  emuToPx,
  linearToOmml,
  ommlToMathMl,
  type Align,
  type Block,
  type ChartBlock,
  type DocumentModel,
  type MediaItem,
  type Paragraph,
  type ParagraphBorder,
  type Revision,
  type StyleId,
  type TableBorderKind,
  type TableBorderStyle,
  type TabStop,
  type TextCaseKind,
  type WrapMode,
} from '@pageforge/model';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo as pmRedo, redoDepth, undo as pmUndo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import {
  addColumnAfter,
  addRowAfter,
  CellSelection,
  columnResizing,
  deleteColumn,
  deleteRow,
  isInTable,
  mergeCells,
  setCellAttr,
  splitCell,
  tableEditing,
  TableMap,
} from 'prosemirror-tables';
import { EditorView, type NodeView } from 'prosemirror-view';
import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import { ChartView } from '../ChartView.js';
import { documentToPm, pmToDocument, type BridgeContext } from './bridge.js';
import {
  applyAlignInView,
  applyCommentAnchorInView,
  applyFormatSampleInView,
  applyLinkInView,
  applyStyleInView,
  applyTextStyleInView,
  buildNestedListKeymap,
  buildPageForgeInputRules,
  buildTableTabKeymap,
  createBlockIndexPlugin,
  createHeadingNumbersPlugin,
  createInvisiblesPlugin,
  createLivePaginationPlugin,
  createSpellDecorationsPlugin,
  createTrackChangesPlugin,
  headingNumbersPluginKey,
  invisiblesPluginKey,
  isMarkActiveAtSelection,
  livePaginationPluginKey,
  sanitizePastedHtml,
  spellDecoPluginKey,
  toggleListInView,
  toggleMarkInView,
  toggleVertAlignInView,
  topLevelBlockIndexAt,
  transformSelectionCaseInView,
  updateSelectedParagraphs,
  type FormatSample,
} from './plugins.js';
import { pageforgeSchema } from './schema.js';

export interface PmSelectionState {
  selectedBlockIndex: number;
  styleId: string;
  align: Align | undefined;
  listType: 'bullet' | 'number' | undefined;
  listLevel: number;
  indentLeftTwips: number;
  indentFirstLineTwips: number;
  lineSpacing: number;
  spacingBeforePt: number;
  spacingAfterPt: number;
  keepNext: boolean;
  keepLines: boolean;
  paraBorder: ParagraphBorder | undefined;
  paraShading: string | undefined;
  tabs: TabStop[];
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  vertAlign: 'superscript' | 'subscript' | undefined;
  font: string;
  sizePt: number;
  color: string;
  highlight: string | undefined;
  inTable: boolean;
  activeCellShading: string | undefined;
  activeTableBorderStyle: TableBorderStyle | undefined;
  activeTableBorderColor: string | undefined;
  activeTableBorderKind: TableBorderKind | undefined;
  activeRowIsHeader: boolean;
  activeRowCantSplit: boolean;
  activeTableRowIndex: number;
  activeTableColIndex: number;
  canUndo: boolean;
  canRedo: boolean;
}

export type PmTableAction =
  | 'addRow'
  | 'delRow'
  | 'addCol'
  | 'delCol'
  | 'mergeRight'
  | 'mergeDown'
  | 'splitCell';

export interface ProseMirrorHandle {
  flush: () => DocumentModel;
  undo: () => boolean;
  redo: () => boolean;
  toggleMark: (markName: 'bold' | 'italic' | 'underline' | 'strike') => void;
  toggleVertAlign: (value: 'superscript' | 'subscript') => void;
  transformCase: (kind: TextCaseKind) => void;
  applyTextStyle: (patch: { font?: string; sizePt?: number; color?: string; highlight?: string | null }) => void;
  applyFormatSample: (sample: FormatSample) => void;
  applyLink: (href: string) => void;
  applyStyle: (styleId: StyleId) => void;
  applyAlign: (align: Align) => void;
  toggleList: (type: 'bullet' | 'number') => void;
  increaseIndent: () => void;
  decreaseIndent: () => void;
  setIndent: (patch: { left?: number; firstLine?: number }) => void;
  setTabs: (nextTabs: TabStop[]) => void;
  setLineSpacing: (multiplier: number) => void;
  setParagraphSpacing: (patch: { beforePt?: number; afterPt?: number }) => void;
  toggleParagraphKeep: (flag: 'keepNext' | 'keepLines') => void;
  setParagraphBorder: (border: ParagraphBorder) => void;
  setParagraphShading: (hex: string | undefined) => void;
  applyDoubleLineSpacing: () => void;
  tableAction: (action: PmTableAction) => void;
  setCellShading: (hex: string | undefined) => void;
  setTableBorderStyle: (style: TableBorderStyle) => void;
  setTableBorderOptions: (patch: {
    borderStyle?: TableBorderStyle;
    borderColor?: string;
    borderKind?: TableBorderKind;
    borderSizePt?: number;
  }) => void;
  toggleTableRowFlag: (flag: 'isHeader' | 'cantSplit') => void;
  anchorComment: (commentId: string) => { startBlock: number; endBlock: number; excerpt: string };
  selectBlock: (blockIndex: number) => void;
  focus: () => void;
}

export interface ProseMirrorEditorProps {
  document: DocumentModel;
  /** Incremented only when loading a brand-new external document (resets PM undo history). */
  docResetKey: number;
  mediaById: Map<string, MediaItem>;
  misspelledSet: ReadonlySet<string>;
  trackChanges: boolean;
  hyphenate?: boolean;
  showInvisibles?: boolean;
  autoNumberHeadings?: boolean;
  livePageMode?: boolean;
  livePagePrintableHeightPx?: number;
  liveHeaderText?: string;
  liveFooterText?: string;
  painterActive?: boolean;
  lang?: string;
  bodyStyle?: CSSProperties;
  onModelChange: (nextDoc: DocumentModel) => void;
  onSelectionChange: (state: PmSelectionState) => void;
  onDirty?: () => void;
  onRequestLink?: () => void;
  onInsertTableShortcut?: () => void;
  onInsertPageBreakShortcut?: () => void;
  onDrawingWrapChange: (blockIndex: number, wrap: WrapMode) => void;
  onDrawingResize: (blockIndex: number, scaleDelta: number) => void;
  onDrawingSetSize: (blockIndex: number, widthPx: number, heightPx: number) => void;
  onChartUpdate?: (blockIndex: number, patch: Partial<Omit<ChartBlock, 'type'>>) => void;
  onRequestRenameChart?: (blockIndex: number, currentTitle: string) => void;
  onSpellContextMenu: (word: string, x: number, y: number) => void;
  onSelectCommentAnchor?: (commentId: string) => void;
  onPainterClick?: () => void;
}

interface PortalEntry {
  id: string;
  dom: HTMLElement;
  node: PMNode;
  getPos: () => number | undefined;
}

const WRAP_OPTIONS: ReadonlyArray<{ value: WrapMode; label: string }> = [
  { value: 'inline', label: 'Aligné' },
  { value: 'square', label: 'Carré' },
  { value: 'tight', label: 'Rapproché' },
  { value: 'topAndBottom', label: 'Haut/Bas' },
];

function normalizeHex(raw: string | undefined, fallback = '1A1F24'): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toUpperCase();
  return fallback;
}

function readSelectionState(state: EditorState): PmSelectionState {
  const { $from } = state.selection;
  const marks = state.storedMarks ?? $from.marks();
  const tsMark = pageforgeSchema.marks.textStyle!.isInSet(marks);
  const vaMark = pageforgeSchema.marks.vertAlign!.isInSet(marks);
  const paraNode = $from.parent.type.name === 'paragraph' ? $from.parent : null;
  const inTableNow = isInTable(state);

  let activeCellShading: string | undefined;
  let activeTableBorderStyle: TableBorderStyle | undefined;
  let activeTableBorderColor: string | undefined;
  let activeTableBorderKind: TableBorderKind | undefined;
  let activeRowIsHeader = false;
  let activeRowCantSplit = false;
  let activeTableRowIndex = 0;
  let activeTableColIndex = 0;
  if (inTableNow) {
    let cellDepth = -1;
    let tableDepth = -1;
    for (let d = $from.depth; d >= 1; d -= 1) {
      const n = $from.node(d);
      if (cellDepth < 0 && (n.type.name === 'table_cell' || n.type.name === 'table_header')) {
        cellDepth = d;
        if (typeof n.attrs.shading === 'string' && n.attrs.shading !== '') {
          activeCellShading = n.attrs.shading;
        }
      }
      if (n.type.name === 'table_row') {
        activeRowIsHeader = n.attrs.isHeader === true;
        activeRowCantSplit = n.attrs.cantSplit === true;
      }
      if (n.type.name === 'table') {
        tableDepth = d;
        const bs = n.attrs.borderStyle;
        if (bs === 'grid' || bs === 'outer' || bs === 'horizontal' || bs === 'header' || bs === 'none') {
          activeTableBorderStyle = bs;
        }
        if (typeof n.attrs.borderColor === 'string' && /^[0-9A-Fa-f]{6}$/.test(n.attrs.borderColor)) {
          activeTableBorderColor = n.attrs.borderColor.toUpperCase();
        }
        const bk = n.attrs.borderKind;
        if (bk === 'single' || bk === 'double' || bk === 'dashed' || bk === 'dotted') {
          activeTableBorderKind = bk;
        }
        break;
      }
    }
    if (cellDepth >= 0 && tableDepth >= 0) {
      try {
        const tableNode = $from.node(tableDepth);
        const map = TableMap.get(tableNode);
        const rect = map.findCell($from.before(cellDepth) - $from.start(tableDepth));
        activeTableRowIndex = rect.top;
        activeTableColIndex = rect.left;
      } catch {
        // Keep default (0, 0).
      }
    }
  }

  const alignRaw = paraNode?.attrs.align;
  const align: Align | undefined =
    alignRaw === 'left' || alignRaw === 'center' || alignRaw === 'right' || alignRaw === 'justify'
      ? alignRaw
      : undefined;
  const ltRaw = paraNode?.attrs.listType;
  const listType: 'bullet' | 'number' | undefined =
    ltRaw === 'bullet' || ltRaw === 'number' ? ltRaw : undefined;

  let parsedTabs: TabStop[] = [];
  if (typeof paraNode?.attrs.tabsJson === 'string' && paraNode.attrs.tabsJson !== '') {
    try {
      const candidate = JSON.parse(paraNode.attrs.tabsJson) as TabStop[];
      if (Array.isArray(candidate)) parsedTabs = candidate;
    } catch {
      parsedTabs = [];
    }
  }

  const rawLine = paraNode?.attrs.spacingLine;
  const lineSpacing =
    typeof rawLine === 'number' && rawLine > 0 ? Math.round((rawLine / 240) * 100) / 100 : 1.15;
  const vertAlignVal = vaMark?.attrs.value;
  const vertAlign: 'superscript' | 'subscript' | undefined =
    vertAlignVal === 'superscript' || vertAlignVal === 'subscript' ? vertAlignVal : undefined;

  const spacingBeforePt =
    typeof paraNode?.attrs.spacingBefore === 'number'
      ? Math.round((paraNode.attrs.spacingBefore / 20) * 10) / 10
      : 0;
  const spacingAfterPt =
    typeof paraNode?.attrs.spacingAfter === 'number'
      ? Math.round((paraNode.attrs.spacingAfter / 20) * 10) / 10
      : 6;
  const rawParaBorder = paraNode?.attrs.border;
  const paraBorder: ParagraphBorder | undefined =
    rawParaBorder === 'bottom' ||
    rawParaBorder === 'box' ||
    rawParaBorder === 'left-accent' ||
    rawParaBorder === 'none'
      ? rawParaBorder
      : undefined;
  const paraShading =
    typeof paraNode?.attrs.shading === 'string' && /^[0-9A-Fa-f]{6}$/.test(paraNode.attrs.shading)
      ? paraNode.attrs.shading.toUpperCase()
      : undefined;

  return {
    selectedBlockIndex: topLevelBlockIndexAt(state, state.selection.from),
    styleId: typeof paraNode?.attrs.styleId === 'string' ? paraNode.attrs.styleId : 'Normal',
    align,
    listType,
    listLevel: typeof paraNode?.attrs.listLevel === 'number' ? paraNode.attrs.listLevel : 0,
    indentLeftTwips: typeof paraNode?.attrs.indentLeft === 'number' ? paraNode.attrs.indentLeft : 0,
    indentFirstLineTwips:
      typeof paraNode?.attrs.indentFirstLine === 'number' ? paraNode.attrs.indentFirstLine : 0,
    lineSpacing,
    spacingBeforePt,
    spacingAfterPt,
    keepNext: paraNode?.attrs.keepNext === true,
    keepLines: paraNode?.attrs.keepLines === true,
    paraBorder,
    paraShading,
    tabs: parsedTabs,
    bold: isMarkActiveAtSelection(state, pageforgeSchema.marks.bold!),
    italic: isMarkActiveAtSelection(state, pageforgeSchema.marks.italic!),
    underline: isMarkActiveAtSelection(state, pageforgeSchema.marks.underline!),
    strike: isMarkActiveAtSelection(state, pageforgeSchema.marks.strike!),
    vertAlign,
    font: typeof tsMark?.attrs.font === 'string' && tsMark.attrs.font !== '' ? tsMark.attrs.font : 'Calibri',
    sizePt: typeof tsMark?.attrs.sizePt === 'number' && tsMark.attrs.sizePt > 0 ? tsMark.attrs.sizePt : 11,
    color: typeof tsMark?.attrs.color === 'string' && tsMark.attrs.color !== '' ? tsMark.attrs.color : '1A1F24',
    highlight:
      typeof tsMark?.attrs.highlight === 'string' && tsMark.attrs.highlight !== ''
        ? tsMark.attrs.highlight
        : undefined,
    inTable: inTableNow,
    activeCellShading,
    activeTableBorderStyle,
    activeTableBorderColor,
    activeTableBorderKind,
    activeRowIsHeader,
    activeRowCantSplit,
    activeTableRowIndex,
    activeTableColIndex,
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
  };
}

function mergeWithNeighbor(view: EditorView, direction: 'right' | 'down'): boolean {
  const { state, dispatch } = view;
  if (mergeCells(state, dispatch)) return true;

  const { $from } = state.selection;
  let cellDepth = -1;
  let tableDepth = -1;
  for (let d = $from.depth; d >= 1; d -= 1) {
    const name = $from.node(d).type.name;
    if (cellDepth < 0 && (name === 'table_cell' || name === 'table_header')) cellDepth = d;
    if (name === 'table') {
      tableDepth = d;
      break;
    }
  }
  if (cellDepth < 0 || tableDepth < 0) return false;
  const tableNode = $from.node(tableDepth);
  const tableStart = $from.start(tableDepth);
  const cellPos = $from.before(cellDepth);
  const map = TableMap.get(tableNode);
  const rect = map.findCell(cellPos - tableStart);
  let targetRelPos: number;
  if (direction === 'right') {
    if (rect.right >= map.width) return false;
    targetRelPos = map.positionAt(rect.top, rect.right, tableNode);
  } else {
    if (rect.bottom >= map.height) return false;
    targetRelPos = map.positionAt(rect.bottom, rect.left, tableNode);
  }
  const targetAbsPos = tableStart + targetRelPos;
  const sel = CellSelection.create(state.doc, cellPos, targetAbsPos);
  const tr = state.tr.setSelection(sel);
  dispatch(tr);
  return mergeCells(view.state, view.dispatch);
}

function ResizeHandle(props: {
  widthPx: number;
  heightPx: number;
  onResizeEnd: (widthPx: number, heightPx: number) => void;
}): ReactElement {
  const { widthPx, heightPx, onResizeEnd } = props;
  const onPointerDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) >= 2 || Math.abs(dy) >= 2) {
        onResizeEnd(Math.max(24, widthPx + dx), Math.max(24, heightPx + dy));
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <span
      className="pf-resize-handle"
      role="slider"
      aria-label="Redimensionner à la souris"
      aria-valuenow={Math.round(widthPx)}
      title="Glisser pour redimensionner"
      onPointerDown={onPointerDown}
    />
  );
}

function renderMediaImg(
  media: MediaItem | undefined,
  alt: string,
  widthPx?: number,
  heightPx?: number,
): ReactElement | null {
  if (media === undefined || media.dataBase64.length === 0) return null;
  return (
    <img
      src={`data:${media.contentType};base64,${media.dataBase64}`}
      alt={alt}
      style={{
        maxWidth: '100%',
        width: widthPx !== undefined ? `${String(widthPx)}px` : undefined,
        height: heightPx !== undefined ? `${String(heightPx)}px` : undefined,
      }}
    />
  );
}

function RichAtomContent(props: {
  block: Block;
  blockIndex: number;
  selected: boolean;
  mediaById: Map<string, MediaItem>;
  onSelect: () => void;
  onDrawingWrapChange: (blockIndex: number, wrap: WrapMode) => void;
  onDrawingResize: (blockIndex: number, scaleDelta: number) => void;
  onDrawingSetSize: (blockIndex: number, widthPx: number, heightPx: number) => void;
  onChartUpdate?: (blockIndex: number, patch: Partial<Omit<ChartBlock, 'type'>>) => void;
  onRequestRenameChart?: (blockIndex: number, currentTitle: string) => void;
}): ReactElement {
  const {
    block,
    blockIndex,
    selected,
    mediaById,
    onSelect,
    onDrawingWrapChange,
    onDrawingResize,
    onDrawingSetSize,
    onChartUpdate,
    onRequestRenameChart,
  } = props;

  if (block.type === 'toc') {
    return (
      <nav data-kind="toc" onClick={onSelect}>
        <strong>Table des matières</strong>
        <ul>
          {(block.entries ?? []).map((e, i) => (
            <li key={i} style={{ marginLeft: `${String((e.level - 1) * 1.2)}rem` }}>
              {e.text}
              {e.page !== undefined ? ` …… ${String(e.page)}` : ''}
            </li>
          ))}
        </ul>
      </nav>
    );
  }
  if (block.type === 'index') {
    return (
      <section className="pf-index" data-kind="index" onClick={onSelect}>
        <strong>Index</strong>
        <ul>
          {(block.entries ?? []).map((e, i) => (
            <li key={i}>
              {e.term}
              {e.subTerm !== undefined ? ` — ${e.subTerm}` : ''}
              {e.page !== undefined ? ` (${String(e.page)})` : ''}
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (block.type === 'equation') {
    const omml = block.omml ?? (block.linear !== '' ? linearToOmml(block.linear) : '');
    const mathMl = omml !== '' ? ommlToMathMl(omml, 'block') : '';
    return mathMl !== '' ? (
      <div
        data-kind="equation"
        className="pf-equation"
        title={block.linear}
        onClick={onSelect}
        dangerouslySetInnerHTML={{ __html: mathMl }}
      />
    ) : (
      <div data-kind="equation" className="pf-equation" onClick={onSelect}>
        {block.linear}
      </div>
    );
  }
  if (block.type === 'chart') {
    const chartKinds: ReadonlyArray<{ id: ChartBlock['chartType']; label: string }> = [
      { id: 'bar', label: 'Barres' },
      { id: 'line', label: 'Courbes' },
      { id: 'area', label: 'Aires' },
      { id: 'pie', label: 'Secteurs' },
    ];
    return (
      <div data-kind="chart" className="pf-chart" onClick={onSelect}>
        {selected && onChartUpdate !== undefined ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Actions graphique">
            {chartKinds.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={block.chartType === opt.id ? 'active' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  onChartUpdate(blockIndex, { chartType: opt.id });
                }}
              >
                {opt.label}
              </button>
            ))}
            {onRequestRenameChart !== undefined ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestRenameChart(blockIndex, block.title ?? '');
                }}
              >
                Renommer…
              </button>
            ) : null}
          </div>
        ) : null}
        <ChartView chart={block} />
      </div>
    );
  }
  if (block.type === 'formField') {
    return (
      <div data-kind="form" className="pf-form" onClick={onSelect}>
        [{block.kind}:{block.name}={String(block.value ?? '')}]
      </div>
    );
  }
  if (block.type === 'crossRef') {
    return (
      <span data-kind="xref" onClick={onSelect}>
        {block.result ?? block.target}
      </span>
    );
  }
  if (block.type === 'image') {
    const media = mediaById.get(block.mediaId);
    const w = block.widthPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.widthEmu) : 240);
    const h = block.heightPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.heightEmu) : 160);
    const currentWrap = block.geometry?.wrap ?? 'inline';
    return (
      <figure data-kind="image" className={`pf-resizable pf-wrap-${currentWrap}`} onClick={onSelect}>
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Mise en forme image">
            {WRAP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={currentWrap === opt.value ? 'active' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  onDrawingWrapChange(blockIndex, opt.value);
                }}
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrawingResize(blockIndex, 0.85);
              }}
              title="Réduire"
            >
              −
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrawingResize(blockIndex, 1.15);
              }}
              title="Agrandir"
            >
              +
            </button>
          </div>
        ) : null}
        <div className="pf-resize-box" style={{ display: 'inline-block', position: 'relative' }}>
          {renderMediaImg(media, block.alt ?? block.mediaId, w, h)}
          {selected ? (
            <ResizeHandle
              widthPx={w}
              heightPx={h}
              onResizeEnd={(nw, nh) => onDrawingSetSize(blockIndex, nw, nh)}
            />
          ) : null}
        </div>
        <figcaption>
          Image · {block.alt ?? block.mediaId} · {currentWrap}
        </figcaption>
      </figure>
    );
  }
  if (block.type === 'shape') {
    const currentWrap = block.geometry.wrap;
    const w = emuToPx(block.geometry.widthEmu);
    const h = emuToPx(block.geometry.heightEmu);
    return (
      <div data-kind="shape" className="pf-resizable" onClick={onSelect}>
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Mise en forme forme">
            {WRAP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={currentWrap === opt.value ? 'active' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  onDrawingWrapChange(blockIndex, opt.value);
                }}
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrawingResize(blockIndex, 0.85);
              }}
              title="Réduire"
            >
              −
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrawingResize(blockIndex, 1.15);
              }}
              title="Agrandir"
            >
              +
            </button>
          </div>
        ) : null}
        <div
          className={`pf-shape pf-wrap-${currentWrap}`}
          style={{
            position: 'relative',
            width: `${String(w)}px`,
            height: `${String(h)}px`,
            background: block.fill !== undefined ? `#${block.fill}` : undefined,
            border:
              block.stroke !== undefined ? `1px solid #${block.stroke}` : '1px solid #1a1f24',
            borderRadius: block.shapeType === 'ellipse' ? '50%' : undefined,
          }}
        >
          {selected ? (
            <ResizeHandle
              widthPx={w}
              heightPx={h}
              onResizeEnd={(nw, nh) => onDrawingSetSize(blockIndex, nw, nh)}
            />
          ) : null}
        </div>
      </div>
    );
  }
  if (block.type === 'textBox') {
    const currentWrap = block.geometry.wrap;
    const w = emuToPx(block.geometry.widthEmu);
    const h = emuToPx(block.geometry.heightEmu);
    return (
      <aside
        data-kind="textbox"
        className={`pf-textbox pf-resizable pf-wrap-${currentWrap}`}
        style={{
          position: 'relative',
          maxWidth: '100%',
          width: `${String(w)}px`,
          minHeight: `${String(h)}px`,
        }}
        onClick={onSelect}
      >
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Mise en forme zone">
            {WRAP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={currentWrap === opt.value ? 'active' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  onDrawingWrapChange(blockIndex, opt.value);
                }}
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrawingResize(blockIndex, 0.85);
              }}
              title="Réduire"
            >
              −
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDrawingResize(blockIndex, 1.15);
              }}
              title="Agrandir"
            >
              +
            </button>
          </div>
        ) : null}
        {block.blocks
          .filter((b): b is Paragraph => b.type === 'paragraph')
          .map((p, i) => (
            <p key={i}>{p.runs.map((r) => r.text).join('')}</p>
          ))}
        {selected ? (
          <ResizeHandle
            widthPx={w}
            heightPx={h}
            onResizeEnd={(nw, nh) => onDrawingSetSize(blockIndex, nw, nh)}
          />
        ) : null}
      </aside>
    );
  }
  return <div />;
}

/** Static SSR fallback rendered when `typeof window === 'undefined'` (Vitest SSR tests). */
function StaticBodyFallback(props: {
  doc: DocumentModel;
  mediaById: Map<string, MediaItem>;
}): ReactElement {
  const { doc, mediaById } = props;
  const revById = new Map(doc.revisions.map((r) => [r.id, r]));

  return (
    <div className="ProseMirror pf-pm-content">
      {doc.body.map((block, index) => {
        if (block.type === 'paragraph') {
          const tag =
            block.styleId === 'Heading1'
              ? 'h1'
              : block.styleId === 'Heading2'
                ? 'h2'
                : block.styleId === 'Heading3'
                  ? 'h3'
                  : 'p';
          const openComments = new Set<string>();
          const children: ReactNode[] = block.runs.map((run, ri) => {
            if (run.commentRef !== undefined) {
              if (run.commentRef.edge === 'start') openComments.add(run.commentRef.id);
              else if (run.commentRef.edge === 'end') openComments.delete(run.commentRef.id);
              if (run.text.length === 0) return null;
            }
            if (run.noteRef !== undefined) {
              return (
                <sup key={ri} className="pf-note-ref">
                  [{run.noteRef.id}]
                </sup>
              );
            }
            const rev = run.revisionId !== undefined ? revById.get(run.revisionId) : undefined;
            const classes: string[] = [];
            if (run.revisionId !== undefined) {
              classes.push(
                rev?.kind === 'delete' || run.revisionId.startsWith('del')
                  ? 'pf-rev-del'
                  : 'pf-rev-ins',
              );
            }
            if (openComments.size > 0) classes.push('pf-comment-highlight');
            return (
              <span key={ri} className={classes.length > 0 ? classes.join(' ') : undefined}>
                {run.text.length > 0 ? run.text : (run.field?.result ?? '')}
              </span>
            );
          });
          return createElement(
            tag,
            {
              key: index,
              'data-block': 'true',
              'data-index': index,
              'data-kind': 'paragraph',
              'data-style': block.styleId ?? 'Normal',
            },
            children,
          );
        }
        if (block.type === 'table') {
          return (
            <table key={index} className="pf-pm-table" data-index={index} data-kind="table">
              <tbody>
                {block.rows.map((row, ri) => (
                  <tr key={ri}>
                    {row.cells.map((cell, ci) => (
                      <td
                        key={ci}
                        colSpan={cell.colSpan}
                        rowSpan={cell.rowSpan}
                        style={{
                          backgroundColor:
                            cell.shading !== undefined
                              ? `#${normalizeHex(cell.shading, 'FFFFFF')}`
                              : undefined,
                        }}
                      >
                        {cell.blocks
                          .filter((b): b is Paragraph => b.type === 'paragraph')
                          .map((p, pi) => (
                            <p key={pi}>{p.runs.map((r) => r.text).join('')}</p>
                          ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        }
        if (block.type === 'pageBreak') {
          return <hr key={index} className="pf-pagebreak" data-index={index} />;
        }
        if (block.type === 'sectionBreak') {
          return (
            <div key={index} className="pf-section-break" data-index={index} data-kind="sectionBreak">
              Saut de section {String(block.sectionIndex + 1)}
            </div>
          );
        }
        return (
          <div key={index} data-index={index} data-kind={block.type}>
            <RichAtomContent
              block={block}
              blockIndex={index}
              selected={false}
              mediaById={mediaById}
              onSelect={() => undefined}
              onDrawingWrapChange={() => undefined}
              onDrawingResize={() => undefined}
              onDrawingSetSize={() => undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

export const ProseMirrorEditor = forwardRef<ProseMirrorHandle, ProseMirrorEditorProps>(
  function ProseMirrorEditor(props, ref): ReactElement {
    const {
      document: doc,
      docResetKey,
      mediaById,
      misspelledSet,
      trackChanges,
      hyphenate = false,
      showInvisibles = false,
      autoNumberHeadings = false,
      livePageMode = false,
      livePagePrintableHeightPx = 860,
      liveHeaderText = '',
      liveFooterText = '',
      painterActive = false,
      lang,
      bodyStyle,
      onModelChange,
      onSelectionChange,
      onDirty,
      onRequestLink,
      onInsertTableShortcut,
      onInsertPageBreakShortcut,
      onDrawingWrapChange,
      onDrawingResize,
      onDrawingSetSize,
      onChartUpdate,
      onRequestRenameChart,
      onSpellContextMenu,
      onSelectCommentAnchor,
      onPainterClick,
    } = props;

    const mountRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const bridgeRef = useRef<BridgeContext | null>(null);
    const lastEmittedRef = useRef<DocumentModel | null>(null);
    const lastResetKeyRef = useRef<number>(docResetKey);
    const revCounterRef = useRef(0);
    const portalSeqRef = useRef(0);
    const [portals, setPortals] = useState<PortalEntry[]>([]);
    const [selectedAtomIndex, setSelectedAtomIndex] = useState<number>(-1);

    const callbacksRef = useRef({
      onModelChange,
      onSelectionChange,
      onDirty,
      onRequestLink,
      onInsertTableShortcut,
      onInsertPageBreakShortcut,
      trackChanges,
      doc,
    });
    callbacksRef.current = {
      onModelChange,
      onSelectionChange,
      onDirty,
      onRequestLink,
      onInsertTableShortcut,
      onInsertPageBreakShortcut,
      trackChanges,
      doc,
    };

    // Mount ProseMirror EditorView once in browser environments.
    useEffect(() => {
      const mountEl = mountRef.current;
      if (mountEl === null) return;

      const initialDoc = callbacksRef.current.doc;
      const { pmDoc, ctx } = documentToPm(initialDoc);
      bridgeRef.current = ctx;
      lastEmittedRef.current = initialDoc;

      const createState = (docNode: PMNode): EditorState =>
        EditorState.create({
          schema: pageforgeSchema,
          doc: docNode,
          plugins: [
            history({ depth: 100, newGroupDelay: 350 }),
            buildPageForgeInputRules(),
            buildTableTabKeymap(),
            buildNestedListKeymap(),
            keymap({
              'Mod-z': pmUndo,
              'Mod-Shift-z': pmRedo,
              'Mod-y': pmRedo,
              'Mod-b': (_s, _d, v) => (v !== undefined ? toggleMarkInView(v, 'bold') : false),
              'Mod-i': (_s, _d, v) => (v !== undefined ? toggleMarkInView(v, 'italic') : false),
              'Mod-u': (_s, _d, v) => (v !== undefined ? toggleMarkInView(v, 'underline') : false),
              'Mod-Shift-x': (_s, _d, v) => (v !== undefined ? toggleMarkInView(v, 'strike') : false),
              'Mod-k': () => {
                callbacksRef.current.onRequestLink?.();
                return true;
              },
              'Mod-Alt-0': (_s, _d, v) => (v !== undefined ? applyStyleInView(v, 'Normal') : false),
              'Mod-Alt-1': (_s, _d, v) => (v !== undefined ? applyStyleInView(v, 'Heading1') : false),
              'Mod-Alt-2': (_s, _d, v) => (v !== undefined ? applyStyleInView(v, 'Heading2') : false),
              'Mod-Alt-3': (_s, _d, v) => (v !== undefined ? applyStyleInView(v, 'Heading3') : false),
              'Mod-Shift-l': (_s, _d, v) => (v !== undefined ? applyAlignInView(v, 'left') : false),
              'Mod-Shift-e': (_s, _d, v) => (v !== undefined ? applyAlignInView(v, 'center') : false),
              'Mod-Shift-r': (_s, _d, v) => (v !== undefined ? applyAlignInView(v, 'right') : false),
              'Mod-Shift-j': (_s, _d, v) => (v !== undefined ? applyAlignInView(v, 'justify') : false),
              'Mod-Shift-8': (_s, _d, v) => (v !== undefined ? toggleListInView(v, 'bullet') : false),
              'Mod-Shift-7': (_s, _d, v) => (v !== undefined ? toggleListInView(v, 'number') : false),
              'Mod-Shift-t': () => {
                callbacksRef.current.onInsertTableShortcut?.();
                return true;
              },
              'Mod-Enter': () => {
                callbacksRef.current.onInsertPageBreakShortcut?.();
                return true;
              },
            }),
            keymap(baseKeymap),
            columnResizing(),
            tableEditing(),
            createTrackChangesPlugin(() => ({
              enabled: callbacksRef.current.trackChanges,
              author: callbacksRef.current.doc.meta.author ?? 'Auteur',
              allocateRevisionId: (kind) => {
                revCounterRef.current += 1;
                const prefix = kind === 'delete' ? 'del' : 'ins';
                return `${prefix}${String(Date.now())}_${String(revCounterRef.current)}`;
              },
              registerLiveRevision: (rev: Revision) => {
                bridgeRef.current?.liveRevisions.set(rev.id, rev);
              },
            })),
            createSpellDecorationsPlugin(),
            createInvisiblesPlugin(),
            createHeadingNumbersPlugin(),
            createLivePaginationPlugin(),
            createBlockIndexPlugin(),
          ],
        });

      const view = new EditorView(mountEl, {
        state: createState(pmDoc),
        attributes: {
          class: 'pf-pm-content',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Document',
          spellcheck: 'false',
        },
        transformPastedHTML: sanitizePastedHtml,
        nodeViews: {
          rich_atom_block(node, _view, getPos): NodeView {
            const dom = document.createElement('div');
            dom.className = 'pf-pm-nodeview';
            dom.setAttribute('contenteditable', 'false');
            portalSeqRef.current += 1;
            const id = `pv_${String(portalSeqRef.current)}`;
            setPortals((prev) => [...prev, { id, dom, node, getPos }]);
            return {
              dom,
              update(updatedNode) {
                if (updatedNode.type.name !== 'rich_atom_block') return false;
                setPortals((prev) =>
                  prev.map((entry) => (entry.id === id ? { ...entry, node: updatedNode } : entry)),
                );
                return true;
              },
              destroy() {
                setPortals((prev) => prev.filter((entry) => entry.id !== id));
              },
              stopEvent(event) {
                return event.target instanceof Element && event.target.closest('button, input, .pf-resize-handle') !== null;
              },
              ignoreMutation: () => true,
            };
          },
        },
        dispatchTransaction(tr) {
          const nextState = view.state.apply(tr);
          view.updateState(nextState);

          const selState = readSelectionState(nextState);
          setSelectedAtomIndex(selState.selectedBlockIndex);
          callbacksRef.current.onSelectionChange(selState);

          if (tr.docChanged && bridgeRef.current !== null) {
            const updatedDoc = pmToDocument(nextState.doc, bridgeRef.current, {
              comments: callbacksRef.current.doc.comments,
              trackChanges: callbacksRef.current.trackChanges,
            });
            // Refresh bridge's sourceDoc pointer so non-body changes stay synced.
            bridgeRef.current.sourceDoc = updatedDoc;
            lastEmittedRef.current = updatedDoc;
            callbacksRef.current.onDirty?.();
            callbacksRef.current.onModelChange(updatedDoc);
          }
        },
      });

      viewRef.current = view;
      callbacksRef.current.onSelectionChange(readSelectionState(view.state));

      return () => {
        view.destroy();
        viewRef.current = null;
        setPortals([]);
      };
    }, []);

    // Synchronize external DocumentModel mutations (open file, templates, panels, accept/reject revisions).
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;
      const shouldReset = docResetKey !== lastResetKeyRef.current;
      lastResetKeyRef.current = docResetKey;

      if (!shouldReset && doc === lastEmittedRef.current) {
        if (bridgeRef.current !== null) {
          bridgeRef.current.sourceDoc = doc;
        }
        return;
      }

      const prevSelPos = view.state.selection.from;
      const { pmDoc, ctx } = documentToPm(doc);
      bridgeRef.current = ctx;
      lastEmittedRef.current = doc;

      if (shouldReset) {
        const nextState = EditorState.create({
          schema: pageforgeSchema,
          doc: pmDoc,
          plugins: view.state.plugins,
        });
        view.updateState(nextState);
      } else {
        const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, pmDoc.content);
        const clamped = Math.max(1, Math.min(prevSelPos, tr.doc.content.size));
        try {
          tr.setSelection(TextSelection.near(tr.doc.resolve(clamped)));
        } catch {
          // Keep default valid selection if near() cannot find a text position.
        }
        const nextState = view.state.apply(tr);
        view.updateState(nextState);
      }

      const selState = readSelectionState(view.state);
      setSelectedAtomIndex(selState.selectedBlockIndex);
      callbacksRef.current.onSelectionChange(selState);
    }, [doc, docResetKey]);

    // Update spellcheck decorations whenever `misspelledSet` changes.
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;
      view.dispatch(view.state.tr.setMeta(spellDecoPluginKey, misspelledSet));
    }, [misspelledSet]);

    // Update invisibles (`¶`) decorations whenever `showInvisibles` toggles.
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;
      view.dispatch(view.state.tr.setMeta(invisiblesPluginKey, showInvisibles));
    }, [showInvisibles]);

    // Update auto heading numbering (`1. / 1.1. / 1.1.1.`) decorations.
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;
      view.dispatch(view.state.tr.setMeta(headingNumbersPluginKey, autoNumberHeadings));
    }, [autoNumberHeadings]);

    // Live WYSIWYG page break measurement inside ProseMirror editing surface.
    const lastBreaksKeyRef = useRef<string>('');
    useEffect(() => {
      const view = viewRef.current;
      if (view === null) return;
      if (!livePageMode) {
        if (lastBreaksKeyRef.current !== 'off') {
          lastBreaksKeyRef.current = 'off';
          view.dispatch(
            view.state.tr.setMeta(livePaginationPluginKey, {
              enabled: false,
              breakBeforeIndices: [],
              headerText: '',
              footerText: '',
            }),
          );
        }
        return;
      }

      const rafId = window.requestAnimationFrame(() => {
        const v = viewRef.current;
        if (v === null) return;
        const limit = Math.max(240, livePagePrintableHeightPx);
        const childHeights = new Map<number, number>();
        const domNodes = v.dom.querySelectorAll<HTMLElement>(':scope > [data-index]');
        domNodes.forEach((el) => {
          const idx = Number.parseInt(el.getAttribute('data-index') ?? '', 10);
          if (Number.isFinite(idx)) {
            const style = window.getComputedStyle(el);
            const mt = Number.parseFloat(style.marginTop) || 0;
            const mb = Number.parseFloat(style.marginBottom) || 0;
            childHeights.set(idx, Math.max(18, Math.ceil(el.offsetHeight + mt + mb)));
          }
        });

        const breaks: number[] = [];
        let used = 0;
        let pageCountOnSheet = 0;
        const count = v.state.doc.childCount;
        for (let i = 0; i < count; i += 1) {
          const child = v.state.doc.child(i);
          if (child.type.name === 'page_break' || child.type.name === 'section_break') {
            if (i + 1 < count) breaks.push(i + 1);
            used = 0;
            pageCountOnSheet = 0;
            continue;
          }
          const h = childHeights.get(i) ?? 28;
          let need = h;
          if (child.type.name === 'paragraph' && child.attrs.keepNext === true && i + 1 < count) {
            const nextChild = v.state.doc.child(i + 1);
            if (nextChild.type.name !== 'page_break' && nextChild.type.name !== 'section_break') {
              need += childHeights.get(i + 1) ?? 28;
            }
          }
          if (pageCountOnSheet > 0 && (used + h > limit || (need > h && used + need > limit))) {
            breaks.push(i);
            used = 0;
            pageCountOnSheet = 0;
          }
          used += h;
          pageCountOnSheet += 1;
        }

        const key = `${breaks.join(',')}|${liveHeaderText}|${liveFooterText}`;
        if (key !== lastBreaksKeyRef.current) {
          lastBreaksKeyRef.current = key;
          v.dispatch(
            v.state.tr.setMeta(livePaginationPluginKey, {
              enabled: true,
              breakBeforeIndices: breaks,
              headerText: liveHeaderText,
              footerText: liveFooterText,
            }),
          );
        }
      });

      return () => window.cancelAnimationFrame(rafId);
    }, [doc, livePageMode, livePagePrintableHeightPx, liveHeaderText, liveFooterText]);

    useImperativeHandle(
      ref,
      (): ProseMirrorHandle => ({
        flush: () => {
          const view = viewRef.current;
          const ctx = bridgeRef.current;
          if (view === null || ctx === null) return callbacksRef.current.doc;
          return pmToDocument(view.state.doc, ctx, {
            comments: callbacksRef.current.doc.comments,
            trackChanges: callbacksRef.current.trackChanges,
          });
        },
        undo: () => {
          const view = viewRef.current;
          if (view === null) return false;
          const ok = pmUndo(view.state, view.dispatch);
          view.focus();
          return ok;
        },
        redo: () => {
          const view = viewRef.current;
          if (view === null) return false;
          const ok = pmRedo(view.state, view.dispatch);
          view.focus();
          return ok;
        },
        toggleMark: (markName) => {
          const view = viewRef.current;
          if (view === null) return;
          toggleMarkInView(view, markName);
          view.focus();
        },
        toggleVertAlign: (value) => {
          const view = viewRef.current;
          if (view === null) return;
          toggleVertAlignInView(view, value);
          view.focus();
        },
        transformCase: (kind) => {
          const view = viewRef.current;
          if (view === null) return;
          transformSelectionCaseInView(view, kind);
          view.focus();
        },
        applyTextStyle: (patch) => {
          const view = viewRef.current;
          if (view === null) return;
          applyTextStyleInView(view, patch);
          view.focus();
        },
        applyFormatSample: (sample) => {
          const view = viewRef.current;
          if (view === null) return;
          applyFormatSampleInView(view, sample);
          view.focus();
        },
        applyLink: (href) => {
          const view = viewRef.current;
          if (view === null) return;
          applyLinkInView(view, href);
          view.focus();
        },
        applyStyle: (styleId) => {
          const view = viewRef.current;
          if (view === null) return;
          applyStyleInView(view, styleId);
          view.focus();
        },
        applyAlign: (align) => {
          const view = viewRef.current;
          if (view === null) return;
          applyAlignInView(view, align);
          view.focus();
        },
        toggleList: (type) => {
          const view = viewRef.current;
          if (view === null) return;
          toggleListInView(view, type);
          view.focus();
        },
        increaseIndent: () => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => {
            if (attrs.listType === 'bullet' || attrs.listType === 'number') {
              const lvl = typeof attrs.listLevel === 'number' ? attrs.listLevel : 0;
              return { ...attrs, listLevel: Math.min(5, lvl + 1) };
            }
            const curLeft = typeof attrs.indentLeft === 'number' ? attrs.indentLeft : 0;
            return { ...attrs, indentLeft: curLeft + 720 };
          });
          view.focus();
        },
        decreaseIndent: () => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => {
            if (attrs.listType === 'bullet' || attrs.listType === 'number') {
              const lvl = typeof attrs.listLevel === 'number' ? attrs.listLevel : 0;
              if (lvl <= 0) return { ...attrs, listType: null, listLevel: 0 };
              return { ...attrs, listLevel: lvl - 1 };
            }
            const curLeft = typeof attrs.indentLeft === 'number' ? attrs.indentLeft : 0;
            return { ...attrs, indentLeft: Math.max(0, curLeft - 720) };
          });
          view.focus();
        },
        setIndent: (patch) => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => ({
            ...attrs,
            indentLeft: patch.left !== undefined ? patch.left : attrs.indentLeft,
            indentFirstLine: patch.firstLine !== undefined ? patch.firstLine : attrs.indentFirstLine,
          }));
          view.focus();
        },
        setTabs: (nextTabs) => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => ({
            ...attrs,
            tabsJson: nextTabs.length > 0 ? JSON.stringify(nextTabs) : '',
          }));
          view.focus();
        },
        setLineSpacing: (multiplier) => {
          const view = viewRef.current;
          if (view === null) return;
          const clamped = Math.max(1, Math.min(3, multiplier));
          updateSelectedParagraphs(view, (attrs) => ({
            ...attrs,
            spacingLine: Math.round(clamped * 240),
            spacingLineRule: 'auto',
          }));
          view.focus();
        },
        setParagraphSpacing: (patch) => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => ({
            ...attrs,
            spacingBefore:
              patch.beforePt !== undefined ? Math.max(0, Math.round(patch.beforePt * 20)) : attrs.spacingBefore,
            spacingAfter:
              patch.afterPt !== undefined ? Math.max(0, Math.round(patch.afterPt * 20)) : attrs.spacingAfter,
          }));
          view.focus();
        },
        toggleParagraphKeep: (flag) => {
          const view = viewRef.current;
          if (view === null) return;
          const cur = view.state.selection.$from.parent.attrs[flag] === true;
          updateSelectedParagraphs(view, (attrs) => ({ ...attrs, [flag]: !cur }));
          view.focus();
        },
        setParagraphBorder: (border) => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => ({
            ...attrs,
            border: border === 'none' ? null : border,
          }));
          view.focus();
        },
        setParagraphShading: (hex) => {
          const view = viewRef.current;
          if (view === null) return;
          const normalized =
            hex !== undefined && /^[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : null;
          updateSelectedParagraphs(view, (attrs) => ({ ...attrs, shading: normalized }));
          view.focus();
        },
        applyDoubleLineSpacing: () => {
          const view = viewRef.current;
          if (view === null) return;
          updateSelectedParagraphs(view, (attrs) => ({
            ...attrs,
            spacingLine: 480,
            spacingLineRule: 'auto',
          }));
          view.focus();
        },
        tableAction: (action) => {
          const view = viewRef.current;
          if (view === null || !isInTable(view.state)) return;
          if (action === 'addRow') addRowAfter(view.state, view.dispatch);
          else if (action === 'delRow') deleteRow(view.state, view.dispatch);
          else if (action === 'addCol') addColumnAfter(view.state, view.dispatch);
          else if (action === 'delCol') deleteColumn(view.state, view.dispatch);
          else if (action === 'mergeRight') mergeWithNeighbor(view, 'right');
          else if (action === 'mergeDown') mergeWithNeighbor(view, 'down');
          else if (action === 'splitCell') splitCell(view.state, view.dispatch);
          view.focus();
        },
        setCellShading: (hex) => {
          const view = viewRef.current;
          if (view === null || !isInTable(view.state)) return;
          const normalized =
            hex !== undefined && /^[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : null;
          setCellAttr('shading', normalized)(view.state, view.dispatch);
          view.focus();
        },
        setTableBorderStyle: (style) => {
          const view = viewRef.current;
          if (view === null || !isInTable(view.state)) return;
          const { $from } = view.state.selection;
          for (let d = $from.depth; d >= 1; d -= 1) {
            const node = $from.node(d);
            if (node.type.name === 'table') {
              const tablePos = $from.before(d);
              const tr = view.state.tr.setNodeMarkup(tablePos, undefined, {
                ...node.attrs,
                borderStyle: style,
              });
              view.dispatch(tr);
              break;
            }
          }
          view.focus();
        },
        setTableBorderOptions: (patch) => {
          const view = viewRef.current;
          if (view === null || !isInTable(view.state)) return;
          const { $from } = view.state.selection;
          for (let d = $from.depth; d >= 1; d -= 1) {
            const node = $from.node(d);
            if (node.type.name === 'table') {
              const tablePos = $from.before(d);
              const tr = view.state.tr.setNodeMarkup(tablePos, undefined, {
                ...node.attrs,
                ...(patch.borderStyle !== undefined ? { borderStyle: patch.borderStyle } : {}),
                ...(patch.borderColor !== undefined ? { borderColor: patch.borderColor } : {}),
                ...(patch.borderKind !== undefined ? { borderKind: patch.borderKind } : {}),
                ...(patch.borderSizePt !== undefined ? { borderSizePt: patch.borderSizePt } : {}),
              });
              view.dispatch(tr);
              break;
            }
          }
          view.focus();
        },
        toggleTableRowFlag: (flag) => {
          const view = viewRef.current;
          if (view === null || !isInTable(view.state)) return;
          const { $from } = view.state.selection;
          for (let d = $from.depth; d >= 1; d -= 1) {
            const node = $from.node(d);
            if (node.type.name === 'table_row') {
              const rowPos = $from.before(d);
              const nextVal = node.attrs[flag] !== true;
              view.dispatch(
                view.state.tr.setNodeMarkup(rowPos, undefined, {
                  ...node.attrs,
                  [flag]: nextVal,
                }),
              );
              break;
            }
          }
          view.focus();
        },
        anchorComment: (commentId) => {
          const view = viewRef.current;
          if (view === null) return { startBlock: 0, endBlock: 0, excerpt: '' };
          return applyCommentAnchorInView(view, commentId);
        },
        selectBlock: (blockIndex) => {
          const view = viewRef.current;
          if (view === null) return;
          let targetPos = 1;
          let found = false;
          view.state.doc.forEach((child, offset, idx) => {
            if (idx === blockIndex) {
              targetPos = child.isAtom ? offset : offset + 1;
              found = true;
            }
          });
          if (!found) return;
          const nodeAt = view.state.doc.nodeAt(targetPos);
          const tr = view.state.tr;
          if (nodeAt !== null && nodeAt.isAtom) {
            tr.setSelection(NodeSelection.create(view.state.doc, targetPos));
          } else {
            tr.setSelection(TextSelection.near(view.state.doc.resolve(targetPos)));
          }
          view.dispatch(tr.scrollIntoView());
          view.focus();
        },
        focus: () => {
          viewRef.current?.focus();
        },
      }),
      [],
    );

    const handleContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
      const target = e.target instanceof Element ? e.target : null;
      const misspelled = target?.closest('.pf-misspelled');
      if (misspelled !== null && misspelled !== undefined) {
        const word = (misspelled.getAttribute('data-word') ?? misspelled.textContent ?? '').trim();
        if (word !== '') {
          e.preventDefault();
          onSpellContextMenu(word, e.clientX, e.clientY);
        }
      }
    };

    const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
      const target = e.target instanceof Element ? e.target : null;
      const commentSpan = target?.closest('[data-comment-id]');
      if (commentSpan !== null && commentSpan !== undefined) {
        const cid = commentSpan.getAttribute('data-comment-id');
        if (cid !== null && cid !== '') {
          onSelectCommentAnchor?.(cid);
        }
      }
      if (painterActive && onPainterClick !== undefined) {
        // Apply after ProseMirror processes the click/mouseup selection.
        window.setTimeout(() => {
          onPainterClick();
        }, 0);
      }
    };

    const isServer = typeof window === 'undefined';

    return (
      <div
        className={`pf-page-body${hyphenate ? ' pf-hyphenate' : ''}${showInvisibles ? ' pf-show-invisibles' : ''}${livePageMode ? ' pf-live-page-mode' : ''}${painterActive ? ' pf-painter-active' : ''}`}
        lang={lang ?? 'fr'}
        style={bodyStyle}
        onContextMenu={handleContextMenu}
        onClick={handleClick}
      >
        {isServer ? (
          <StaticBodyFallback doc={doc} mediaById={mediaById} />
        ) : (
          <div ref={mountRef} className="pf-pm-host" />
        )}

        {!isServer &&
          portals.map((entry) => {
            const uid = typeof entry.node.attrs.blockUid === 'string' ? entry.node.attrs.blockUid : '';
            const payload =
              typeof entry.node.attrs.payloadJson === 'string' ? entry.node.attrs.payloadJson : '';
            let block: Block | undefined = bridgeRef.current?.atomsByUid.get(uid);
            if (block === undefined && payload !== '') {
              try {
                block = JSON.parse(payload) as Block;
              } catch {
                block = undefined;
              }
            }
            if (block === undefined) return null;

            const pos = entry.getPos();
            const blockIndex =
              pos !== undefined && viewRef.current !== null
                ? topLevelBlockIndexAt(viewRef.current.state, pos)
                : 0;
            const isSelected = selectedAtomIndex === blockIndex;

            return createPortal(
              <RichAtomContent
                block={block}
                blockIndex={blockIndex}
                selected={isSelected}
                mediaById={mediaById}
                onSelect={() => {
                  const view = viewRef.current;
                  if (view === null || pos === undefined) return;
                  try {
                    const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos));
                    view.dispatch(tr);
                    setSelectedAtomIndex(blockIndex);
                  } catch {
                    setSelectedAtomIndex(blockIndex);
                  }
                }}
                onDrawingWrapChange={onDrawingWrapChange}
                onDrawingResize={onDrawingResize}
                onDrawingSetSize={onDrawingSetSize}
                onChartUpdate={onChartUpdate}
                onRequestRenameChart={onRequestRenameChart}
              />,
              entry.dom,
              entry.id,
            );
          })}
      </div>
    );
  },
);
