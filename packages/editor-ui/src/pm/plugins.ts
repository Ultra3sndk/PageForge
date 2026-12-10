/**
 * ProseMirror plugins and commands for PageForge:
 * - Rich HTML paste sanitization (Word / LibreOffice / Web)
 * - Live Track Changes (real-time insertion & deletion interception)
 * - Multi-level nested lists (Tab / Shift+Tab / Enter + Markdown input rules)
 * - Table Tab auto-row & cell commands
 * - Non-intrusive spellcheck wavy decorations
 * - Top-level `data-index` & `data-selected` block decorations
 * - Multi-paragraph selection formatting & word-span comment anchoring
 */

import {
  transformTextCase,
  type Align,
  type Revision,
  type StyleId,
  type TextCaseKind,
} from '@pageforge/model';
import { InputRule, inputRules } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type { MarkType, Node as PMNode } from 'prosemirror-model';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import { addRowAfter, goToNextCell, isInTable } from 'prosemirror-tables';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

import { pageforgeSchema, sanitizeLinkHref } from './schema.js';

/** Strips scripts, styles, dangerous elements, event handlers, and unsafe URLs from pasted HTML. */
export function sanitizePastedHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|meta|link)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|meta|link)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(href|src)\s*=\s*"\s*(?:javascript|vbscript|data:text\/html)[^"]*"/gi, '')
    .replace(/\s+(href|src)\s*=\s*'\s*(?:javascript|vbscript|data:text\/html)[^']*'/gi, '');
}

/** Markdown-like auto-formatting input rules (`# `, `## `, `### `, `- `, `* `, `1. `). */
export function buildPageForgeInputRules(): Plugin {
  const headingRule = (hashes: string, styleId: string): InputRule =>
    new InputRule(new RegExp(`^${hashes}\\s$`), (state, _match, start, end) => {
      const $start = state.doc.resolve(start);
      if ($start.parent.type.name !== 'paragraph') return null;
      const tr = state.tr.delete(start, end);
      const pos = tr.doc.resolve(start).before($start.depth);
      return tr.setNodeMarkup(pos, undefined, {
        ...$start.parent.attrs,
        styleId,
        listType: null,
        listLevel: 0,
      });
    });

  const listRule = (pattern: RegExp, listType: 'bullet' | 'number'): InputRule =>
    new InputRule(pattern, (state, _match, start, end) => {
      const $start = state.doc.resolve(start);
      if ($start.parent.type.name !== 'paragraph') return null;
      const tr = state.tr.delete(start, end);
      const pos = tr.doc.resolve(start).before($start.depth);
      return tr.setNodeMarkup(pos, undefined, {
        ...$start.parent.attrs,
        listType,
        listLevel: 0,
      });
    });

  return inputRules({
    rules: [
      headingRule('###', 'Heading3'),
      headingRule('##', 'Heading2'),
      headingRule('#', 'Heading1'),
      listRule(/^[-*]\s$/, 'bullet'),
      listRule(/^1\.\s$/, 'number'),
    ],
  });
}

/** Keymap for nested multi-level lists (`Tab` indent, `Shift+Tab` outdent, `Enter` exit empty item). */
export function buildNestedListKeymap(): Plugin {
  const indentList = (delta: 1 | -1): Command => (state, dispatch) => {
    if (isInTable(state)) return false;
    const { $from } = state.selection;
    if ($from.parent.type.name !== 'paragraph') return false;
    const listType = $from.parent.attrs.listType;
    if (listType !== 'bullet' && listType !== 'number') return false;

    const currentLevel =
      typeof $from.parent.attrs.listLevel === 'number' ? $from.parent.attrs.listLevel : 0;
    const blockPos = $from.before($from.depth);
    if (delta === -1 && currentLevel === 0) {
      if (dispatch !== undefined) {
        dispatch(
          state.tr.setNodeMarkup(blockPos, undefined, {
            ...$from.parent.attrs,
            listType: null,
            listLevel: 0,
          }),
        );
      }
      return true;
    }
    const nextLevel = Math.max(0, Math.min(5, currentLevel + delta));
    if (nextLevel === currentLevel) return true;
    if (dispatch !== undefined) {
      dispatch(
        state.tr.setNodeMarkup(blockPos, undefined, {
          ...$from.parent.attrs,
          listLevel: nextLevel,
        }),
      );
    }
    return true;
  };

  const enterInList: Command = (state, dispatch) => {
    const { $from, empty } = state.selection;
    if (!empty || $from.parent.type.name !== 'paragraph') return false;
    const listType = $from.parent.attrs.listType;
    if (listType !== 'bullet' && listType !== 'number') return false;
    if ($from.parent.content.size === 0) {
      if (dispatch !== undefined) {
        const blockPos = $from.before($from.depth);
        dispatch(
          state.tr.setNodeMarkup(blockPos, undefined, {
            ...$from.parent.attrs,
            listType: null,
            listLevel: 0,
          }),
        );
      }
      return true;
    }
    return false;
  };

  return keymap({
    Tab: indentList(1),
    'Shift-Tab': indentList(-1),
    Enter: enterInList,
  });
}

/** Table Tab navigation with Word-style auto-row creation at the last cell. */
export function buildTableTabKeymap(): Plugin {
  const tabNext: Command = (state, dispatch, view) => {
    if (!isInTable(state)) return false;
    if (goToNextCell(1)(state, dispatch)) return true;
    // At the very last cell of the table: append a row and focus its first cell.
    if (dispatch !== undefined && view !== undefined) {
      if (addRowAfter(state, dispatch)) {
        goToNextCell(1)(view.state, view.dispatch);
        return true;
      }
    }
    return true;
  };

  const tabPrev: Command = (state, dispatch) => {
    if (!isInTable(state)) return false;
    return goToNextCell(-1)(state, dispatch);
  };

  return keymap({
    Tab: tabNext,
    'Shift-Tab': tabPrev,
  });
}

export const spellDecoPluginKey = new PluginKey<ReadonlySet<string>>('pfSpellDeco');

function buildSpellDecorations(doc: PMNode, words: ReadonlySet<string>): DecorationSet {
  if (words.size === 0) return DecorationSet.empty;
  const decos: Decoration[] = [];
  const wordRe = /[\p{L}]+/gu;
  doc.descendants((node, pos) => {
    if (!node.isText || node.text === undefined) return;
    wordRe.lastIndex = 0;
    let m: RegExpExecArray | null = wordRe.exec(node.text);
    while (m !== null) {
      const token = m[0];
      if (token.length > 0 && words.has(token.toLowerCase())) {
        decos.push(
          Decoration.inline(pos + m.index, pos + m.index + token.length, {
            class: 'pf-misspelled',
            'data-word': token,
          }),
        );
      }
      m = wordRe.exec(node.text);
    }
  });
  return DecorationSet.create(doc, decos);
}

/** Renders wavy red spellcheck underlines via ProseMirror Decorations (zero DOM conflict). */
export function createSpellDecorationsPlugin(): Plugin<ReadonlySet<string>> {
  return new Plugin<ReadonlySet<string>>({
    key: spellDecoPluginKey,
    state: {
      init: () => new Set<string>(),
      apply(tr, prev) {
        const next = tr.getMeta(spellDecoPluginKey) as ReadonlySet<string> | undefined;
        return next !== undefined ? next : prev;
      },
    },
    props: {
      decorations(state) {
        const words = spellDecoPluginKey.getState(state);
        if (words === undefined || words.size === 0) return DecorationSet.empty;
        return buildSpellDecorations(state.doc, words);
      },
    },
  });
}

/** Annotates top-level blocks with `data-index` and marks the active block with `data-selected="true"`. */
export function createBlockIndexPlugin(): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const decos: Decoration[] = [];
        const activeIdx = topLevelBlockIndexAt(state, state.selection.from);
        state.doc.forEach((child, offset, index) => {
          const attrs: Record<string, string> = {
            'data-index': String(index),
          };
          if (index === activeIdx) attrs['data-selected'] = 'true';
          if (child.type.name === 'table') {
            if (typeof child.attrs.borderStyle === 'string') {
              attrs['data-border-style'] = child.attrs.borderStyle;
            }
            const styleBits: string[] = [];
            if (typeof child.attrs.borderColor === 'string' && /^[0-9A-Fa-f]{6}$/.test(child.attrs.borderColor)) {
              attrs['data-border-color'] = child.attrs.borderColor.toUpperCase();
              styleBits.push(`--pf-tbl-border-color:#${child.attrs.borderColor.toUpperCase()}`);
            }
            if (typeof child.attrs.borderKind === 'string') {
              attrs['data-border-kind'] = child.attrs.borderKind;
              styleBits.push(
                `--pf-tbl-border-style:${child.attrs.borderKind === 'single' ? 'solid' : child.attrs.borderKind}`,
              );
            }
            if (typeof child.attrs.borderSizePt === 'number' && child.attrs.borderSizePt > 0) {
              styleBits.push(`--pf-tbl-border-width:${String(child.attrs.borderSizePt)}pt`);
            }
            if (styleBits.length > 0) attrs.style = styleBits.join(';');
          }
          decos.push(Decoration.node(offset, offset + child.nodeSize, attrs));
        });
        return DecorationSet.create(state.doc, decos);
      },
    },
  });
}

/** Returns the 0-based index of the top-level block containing `pos`. */
export function topLevelBlockIndexAt(state: EditorState, pos: number): number {
  const clamped = Math.max(0, Math.min(pos, state.doc.content.size));
  const $pos = state.doc.resolve(clamped);
  if ($pos.depth >= 1) return $pos.index(0);
  return Math.max(0, Math.min($pos.index(0), state.doc.childCount - 1));
}

export interface TrackChangesConfig {
  enabled: boolean;
  author: string;
  allocateRevisionId: (kind: 'insert' | 'delete') => string;
  registerLiveRevision: (rev: Revision) => void;
}

function findAdjacentInsertRevId(
  state: EditorState,
  pos: number,
  author: string,
): string | null {
  const insMarkType = pageforgeSchema.marks.revisionIns!;
  const $pos = state.doc.resolve(pos);
  const before = $pos.nodeBefore;
  if (before !== null && before.isText) {
    const m = insMarkType.isInSet(before.marks);
    if (m !== undefined && m.attrs.author === author && typeof m.attrs.id === 'string') {
      return m.attrs.id;
    }
  }
  return null;
}

/**
 * Live Track Changes plugin: intercepts text input and Backspace/Delete when
 * `trackChanges` is enabled, wrapping insertions in `revisionIns` and turning
 * deletions into visible struck-through `revisionDel` marks instead of removing text.
 */
export function createTrackChangesPlugin(getConfig: () => TrackChangesConfig): Plugin {
  const insType = pageforgeSchema.marks.revisionIns!;
  const delType = pageforgeSchema.marks.revisionDel!;

  const markRangeAsDeleted = (
    state: EditorState,
    tr: Transaction,
    from: number,
    to: number,
    cfg: TrackChangesConfig,
  ): void => {
    if (to <= from) return;
    const revId = cfg.allocateRevisionId('delete');
    const dateIso = new Date().toISOString();
    const deletedText = state.doc.textBetween(from, to, ' ');
    cfg.registerLiveRevision({
      id: revId,
      kind: 'delete',
      author: cfg.author,
      dateIso,
      blockIndex: topLevelBlockIndexAt(state, from),
      text: deletedText,
      status: 'pending',
    });
    tr.addMark(from, to, delType.create({ id: revId, author: cfg.author, dateIso }));
  };

  return new Plugin({
    props: {
      handleTextInput(view: EditorView, from: number, to: number, text: string): boolean {
        const cfg = getConfig();
        if (!cfg.enabled) return false;

        const { state } = view;
        const tr = state.tr;
        const dateIso = new Date().toISOString();

        // When replacing a non-empty selection, keep original text struck-through as `revisionDel`.
        let insertAt = from;
        if (to > from) {
          markRangeAsDeleted(state, tr, from, to, cfg);
          insertAt = to;
        }

        const existingId = findAdjacentInsertRevId(state, insertAt, cfg.author);
        const revId = existingId ?? cfg.allocateRevisionId('insert');
        if (existingId === null) {
          cfg.registerLiveRevision({
            id: revId,
            kind: 'insert',
            author: cfg.author,
            dateIso,
            blockIndex: topLevelBlockIndexAt(state, insertAt),
            text,
            status: 'pending',
          });
        }
        const insMark = insType.create({ id: revId, author: cfg.author, dateIso });
        const inheritedMarks = state.doc
          .resolve(insertAt)
          .marks()
          .filter((m) => m.type !== delType && m.type !== insType);
        const textNode = pageforgeSchema.text(text, [...inheritedMarks, insMark]);
        tr.insert(insertAt, textNode);
        tr.setSelection(TextSelection.create(tr.doc, insertAt + text.length));
        view.dispatch(tr);
        return true;
      },

      handleKeyDown(view: EditorView, event: KeyboardEvent): boolean {
        const cfg = getConfig();
        if (!cfg.enabled) return false;
        if (event.key !== 'Backspace' && event.key !== 'Delete') return false;

        const { state } = view;
        const { from, to, empty } = state.selection;
        let targetFrom = from;
        let targetTo = to;

        if (empty) {
          if (event.key === 'Backspace') {
            if (from <= 1) return false;
            const $from = state.doc.resolve(from);
            if ($from.parentOffset === 0) return false;
            targetFrom = from - 1;
            targetTo = from;
          } else {
            const $from = state.doc.resolve(from);
            if ($from.parentOffset >= $from.parent.content.size) return false;
            targetFrom = from;
            targetTo = from + 1;
          }
        }

        // If the entire target range is already a `revisionIns` by this author, remove it directly.
        let allOwnInsert = true;
        state.doc.nodesBetween(targetFrom, targetTo, (node) => {
          if (node.isText) {
            const m = insType.isInSet(node.marks);
            if (m === undefined || m.attrs.author !== cfg.author) {
              allOwnInsert = false;
            }
          }
        });
        if (allOwnInsert) return false;

        event.preventDefault();
        const tr = state.tr;
        markRangeAsDeleted(state, tr, targetFrom, targetTo, cfg);
        const caretPos = event.key === 'Backspace' ? targetFrom : targetTo;
        tr.setSelection(TextSelection.create(tr.doc, caretPos));
        view.dispatch(tr);
        return true;
      },
    },
  });
}

/** Toggles a boolean mark (`bold`, `italic`, `underline`, `strike`) across selection or whole active paragraph. */
export function toggleMarkInView(view: EditorView, markName: string): boolean {
  const markType = pageforgeSchema.marks[markName];
  if (markType === undefined) return false;
  const { state } = view;
  const { from, to, empty } = state.selection;

  if (!empty) {
    const active = state.doc.rangeHasMark(from, to, markType);
    const tr = active ? state.tr.removeMark(from, to, markType) : state.tr.addMark(from, to, markType.create());
    view.dispatch(tr);
    return true;
  }

  // Collapsed caret: toggle stored marks (Word-style typing) AND if paragraph has text without selection, apply to stored marks or active word/paragraph.
  const $from = state.selection.$from;
  const active = isMarkActiveAtSelection(state, markType);
  if ($from.parent.type.name === 'paragraph' && $from.parent.content.size > 0) {
    const pStart = $from.start($from.depth);
    const pEnd = $from.end($from.depth);
    const tr = active
      ? state.tr.removeMark(pStart, pEnd, markType)
      : state.tr.addMark(pStart, pEnd, markType.create());
    view.dispatch(tr);
    return true;
  }
  const tr = active ? state.tr.removeStoredMark(markType) : state.tr.addStoredMark(markType.create());
  view.dispatch(tr);
  return true;
}

/** Checks whether a mark type is active at the current selection/caret. */
export function isMarkActiveAtSelection(state: EditorState, markType: MarkType): boolean {
  const { from, to, empty, $from } = state.selection;
  if (empty) {
    return markType.isInSet(state.storedMarks ?? $from.marks()) !== undefined;
  }
  return state.doc.rangeHasMark(from, to, markType);
}

/** Applies textStyle (`font`, `sizePt`, `color`, `highlight`) across any multi-paragraph selection. */
export function applyTextStyleInView(
  view: EditorView,
  patch: { font?: string; sizePt?: number; color?: string; highlight?: string | null },
): boolean {
  const tsType = pageforgeSchema.marks.textStyle!;
  const { state } = view;
  const { from, to, empty, $from } = state.selection;

  const targetFrom = empty && $from.parent.type.name === 'paragraph' ? $from.start($from.depth) : from;
  const targetTo = empty && $from.parent.type.name === 'paragraph' ? $from.end($from.depth) : to;

  const currentMark = tsType.isInSet(state.storedMarks ?? $from.marks());
  const nextHighlight =
    patch.highlight === null
      ? null
      : (patch.highlight ?? (currentMark?.attrs.highlight as string | null) ?? null);
  const mergedAttrs = {
    font: patch.font ?? (currentMark?.attrs.font as string | null) ?? null,
    sizePt: patch.sizePt ?? (currentMark?.attrs.sizePt as number | null) ?? null,
    color: patch.color ?? (currentMark?.attrs.color as string | null) ?? null,
    highlight: nextHighlight,
    shading: (currentMark?.attrs.shading as string | null) ?? null,
  };

  if (targetTo > targetFrom) {
    const tr = state.tr.addMark(targetFrom, targetTo, tsType.create(mergedAttrs));
    view.dispatch(tr);
    return true;
  }
  view.dispatch(state.tr.addStoredMark(tsType.create(mergedAttrs)));
  return true;
}

/** Toggles superscript or subscript (`vertAlign` mark) across selection or active paragraph. */
export function toggleVertAlignInView(
  view: EditorView,
  value: 'superscript' | 'subscript',
): boolean {
  const vaType = pageforgeSchema.marks.vertAlign!;
  const { state } = view;
  const { from, to, empty, $from } = state.selection;
  const targetFrom = empty && $from.parent.type.name === 'paragraph' ? $from.start($from.depth) : from;
  const targetTo = empty && $from.parent.type.name === 'paragraph' ? $from.end($from.depth) : to;
  const current = vaType.isInSet(state.storedMarks ?? $from.marks());
  const turningOff = current?.attrs.value === value;

  if (targetTo > targetFrom) {
    const tr = state.tr.removeMark(targetFrom, targetTo, vaType);
    if (!turningOff) tr.addMark(targetFrom, targetTo, vaType.create({ value }));
    view.dispatch(tr);
    return true;
  }
  const tr = turningOff
    ? state.tr.removeStoredMark(vaType)
    : state.tr.addStoredMark(vaType.create({ value }));
  view.dispatch(tr);
  return true;
}

export interface FormatSample {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  vertAlign: 'superscript' | 'subscript' | undefined;
  font: string;
  sizePt: number;
  color: string;
  highlight: string | undefined;
}

/** Applies a captured Format Painter sample onto the current selection or active paragraph. */
export function applyFormatSampleInView(view: EditorView, sample: FormatSample): boolean {
  const { state } = view;
  const { from, to, empty, $from } = state.selection;
  const targetFrom = empty && $from.parent.type.name === 'paragraph' ? $from.start($from.depth) : from;
  const targetTo = empty && $from.parent.type.name === 'paragraph' ? $from.end($from.depth) : to;
  if (targetTo <= targetFrom) return false;

  const s = pageforgeSchema.marks;
  const tr = state.tr;
  const setBoolMark = (markType: MarkType, enabled: boolean) => {
    tr.removeMark(targetFrom, targetTo, markType);
    if (enabled) tr.addMark(targetFrom, targetTo, markType.create());
  };
  setBoolMark(s.bold!, sample.bold);
  setBoolMark(s.italic!, sample.italic);
  setBoolMark(s.underline!, sample.underline);
  setBoolMark(s.strike!, sample.strike);

  tr.removeMark(targetFrom, targetTo, s.vertAlign!);
  if (sample.vertAlign !== undefined) {
    tr.addMark(targetFrom, targetTo, s.vertAlign!.create({ value: sample.vertAlign }));
  }
  tr.removeMark(targetFrom, targetTo, s.textStyle!);
  tr.addMark(
    targetFrom,
    targetTo,
    s.textStyle!.create({
      font: sample.font,
      sizePt: sample.sizePt,
      color: sample.color,
      highlight: sample.highlight ?? null,
      shading: null,
    }),
  );
  view.dispatch(tr);
  return true;
}

/** Applies a hyperlink mark across the current selection (or active paragraph if collapsed). */
export function applyLinkInView(view: EditorView, rawHref: string): boolean {
  const href = sanitizeLinkHref(rawHref);
  if (href === null) return false;
  const linkType = pageforgeSchema.marks.link!;
  const { state } = view;
  const { from, to, empty, $from } = state.selection;
  const targetFrom = empty && $from.parent.type.name === 'paragraph' ? $from.start($from.depth) : from;
  const targetTo = empty && $from.parent.type.name === 'paragraph' ? $from.end($from.depth) : to;
  if (targetTo <= targetFrom) return false;
  view.dispatch(state.tr.addMark(targetFrom, targetTo, linkType.create({ href })));
  return true;
}

/** Applies a paragraph attribute update across EVERY paragraph touched by the selection. */
export function updateSelectedParagraphs(
  view: EditorView,
  updater: (attrs: Record<string, unknown>) => Record<string, unknown>,
): boolean {
  const { state } = view;
  const { from, to } = state.selection;
  const tr = state.tr;
  let touched = false;

  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'paragraph') {
      tr.setNodeMarkup(pos, undefined, updater({ ...node.attrs }));
      touched = true;
      return false;
    }
    return undefined;
  });

  if (!touched) {
    const $from = state.selection.$from;
    if ($from.parent.type.name === 'paragraph') {
      tr.setNodeMarkup($from.before($from.depth), undefined, updater({ ...$from.parent.attrs }));
      touched = true;
    }
  }
  if (touched) view.dispatch(tr);
  return touched;
}

/** Convenience: apply paragraph style across selection. */
export function applyStyleInView(view: EditorView, styleId: StyleId): boolean {
  return updateSelectedParagraphs(view, (attrs) => ({ ...attrs, styleId }));
}

/** Convenience: apply paragraph alignment across selection. */
export function applyAlignInView(view: EditorView, align: Align): boolean {
  return updateSelectedParagraphs(view, (attrs) => ({ ...attrs, align }));
}

/** Convenience: toggle bullet/number list across selection. */
export function toggleListInView(view: EditorView, type: 'bullet' | 'number'): boolean {
  const $from = view.state.selection.$from;
  const turningOff = $from.parent.type.name === 'paragraph' && $from.parent.attrs.listType === type;
  return updateSelectedParagraphs(view, (attrs) => ({
    ...attrs,
    listType: turningOff ? null : type,
    listLevel: turningOff ? 0 : (typeof attrs.listLevel === 'number' ? attrs.listLevel : 0),
  }));
}

/** Applies a word-span `commentAnchor` mark to the current selection (or active paragraph when collapsed). */
export function applyCommentAnchorInView(view: EditorView, commentId: string): {
  startBlock: number;
  endBlock: number;
  excerpt: string;
} {
  const { state } = view;
  const { from, to, empty, $from } = state.selection;
  const anchorMark = pageforgeSchema.marks.commentAnchor!.create({ id: commentId });

  let targetFrom = from;
  let targetTo = to;
  if (empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size > 0) {
    targetFrom = $from.start($from.depth);
    targetTo = $from.end($from.depth);
  }
  const excerpt = targetTo > targetFrom ? state.doc.textBetween(targetFrom, targetTo, ' ') : '';
  if (targetTo > targetFrom) {
    view.dispatch(state.tr.addMark(targetFrom, targetTo, anchorMark));
  }
  return {
    startBlock: topLevelBlockIndexAt(state, targetFrom),
    endBlock: topLevelBlockIndexAt(state, Math.max(targetFrom, targetTo - 1)),
    excerpt,
  };
}

/** Transforms text case across selection (or active paragraph when collapsed), preserving inline marks. */
export function transformSelectionCaseInView(view: EditorView, kind: TextCaseKind): boolean {
  const { state } = view;
  const { from, to, empty, $from } = state.selection;
  const targetFrom = empty && $from.parent.type.name === 'paragraph' ? $from.start($from.depth) : from;
  const targetTo = empty && $from.parent.type.name === 'paragraph' ? $from.end($from.depth) : to;
  if (targetTo <= targetFrom) return false;

  const replacements: Array<{ from: number; to: number; text: string; marks: readonly import('prosemirror-model').Mark[] }> = [];
  state.doc.nodesBetween(targetFrom, targetTo, (node, pos) => {
    if (!node.isText || node.text === undefined) return;
    const segFrom = Math.max(pos, targetFrom);
    const segTo = Math.min(pos + node.nodeSize, targetTo);
    if (segTo <= segFrom) return;
    const slice = node.text.slice(segFrom - pos, segTo - pos);
    const next = transformTextCase(slice, kind);
    if (next !== slice) {
      replacements.push({ from: segFrom, to: segTo, text: next, marks: node.marks });
    }
  });
  if (replacements.length === 0) return false;

  const tr = state.tr;
  for (let i = replacements.length - 1; i >= 0; i -= 1) {
    const rep = replacements[i]!;
    tr.replaceWith(rep.from, rep.to, pageforgeSchema.text(rep.text, rep.marks));
  }
  view.dispatch(tr);
  return true;
}

export const invisiblesPluginKey = new PluginKey<boolean>('pfInvisibles');

function buildInvisiblesDecorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || node.text === undefined) return;
    for (let i = 0; i < node.text.length; i += 1) {
      const ch = node.text[i];
      if (ch === ' ' || ch === '\u00A0') {
        decos.push(
          Decoration.inline(pos + i, pos + i + 1, {
            class: ch === '\u00A0' ? 'pf-inv-nbsp' : 'pf-inv-space',
          }),
        );
      }
    }
  });
  return DecorationSet.create(doc, decos);
}

/** Shows Word-style formatting marks (`·` spaces, `°` nbsp) when `¶` mode is active. */
export function createInvisiblesPlugin(): Plugin<boolean> {
  return new Plugin<boolean>({
    key: invisiblesPluginKey,
    state: {
      init: () => false,
      apply(tr, prev) {
        const next = tr.getMeta(invisiblesPluginKey) as boolean | undefined;
        return next !== undefined ? next : prev;
      },
    },
    props: {
      decorations(state) {
        if (invisiblesPluginKey.getState(state) !== true) return DecorationSet.empty;
        return buildInvisiblesDecorations(state.doc);
      },
    },
  });
}

export const headingNumbersPluginKey = new PluginKey<boolean>('pfHeadingNumbers');

function headingLevelFromStyleId(styleId: unknown): number {
  if (typeof styleId !== 'string') return 0;
  const m = /^(?:Heading|Titre)\s*([1-6])$/i.exec(styleId.trim());
  return m?.[1] !== undefined ? Number.parseInt(m[1], 10) : 0;
}

function buildHeadingNumberDecorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  const counters = [0, 0, 0, 0, 0, 0];
  doc.forEach((child, offset) => {
    if (child.type.name !== 'paragraph') return;
    const level = headingLevelFromStyleId(child.attrs.styleId);
    if (level < 1 || level > 6) return;
    const idx = level - 1;
    counters[idx] = (counters[idx] ?? 0) + 1;
    for (let j = idx + 1; j < counters.length; j += 1) counters[j] = 0;
    const label = `${counters.slice(0, level).join('.')}. `;
    decos.push(
      Decoration.widget(
        offset + 1,
        () => {
          const span = document.createElement('span');
          span.className = 'pf-heading-num';
          span.setAttribute('contenteditable', 'false');
          span.textContent = label;
          return span;
        },
        { side: -1, ignoreSelection: true, key: `hn_${String(offset)}_${label}` },
      ),
    );
  });
  return DecorationSet.create(doc, decos);
}

/** Renders live hierarchical `1. / 1.1. / 1.1.1.` numbering prefixes on heading paragraphs. */
export function createHeadingNumbersPlugin(): Plugin<boolean> {
  return new Plugin<boolean>({
    key: headingNumbersPluginKey,
    state: {
      init: () => false,
      apply(tr, prev) {
        const next = tr.getMeta(headingNumbersPluginKey) as boolean | undefined;
        return next !== undefined ? next : prev;
      },
    },
    props: {
      decorations(state) {
        if (headingNumbersPluginKey.getState(state) !== true) return DecorationSet.empty;
        return buildHeadingNumberDecorations(state.doc);
      },
    },
  });
}

export interface LivePaginationMeta {
  enabled: boolean;
  breakBeforeIndices: number[];
  headerText: string;
  footerText: string;
}

export const livePaginationPluginKey = new PluginKey<LivePaginationMeta>('pfLivePagination');

function buildLivePaginationDecorations(doc: PMNode, meta: LivePaginationMeta): DecorationSet {
  if (!meta.enabled || meta.breakBeforeIndices.length === 0) return DecorationSet.empty;
  const breakSet = new Set(meta.breakBeforeIndices);
  const totalPages = meta.breakBeforeIndices.length + 1;
  const decos: Decoration[] = [];
  let pageNum = 1;

  doc.forEach((_child, offset, index) => {
    if (!breakSet.has(index)) return;
    const endingPage = pageNum;
    const nextPage = pageNum + 1;
    pageNum = nextPage;
    decos.push(
      Decoration.widget(
        offset,
        () => {
          const wrap = document.createElement('div');
          wrap.className = 'pf-live-page-break';
          wrap.setAttribute('contenteditable', 'false');
          wrap.setAttribute('aria-hidden', 'true');
          wrap.setAttribute('data-page-break-after', String(endingPage));

          const foot = document.createElement('div');
          foot.className = 'pf-live-pb-footer';
          foot.textContent =
            meta.footerText !== ''
              ? `${meta.footerText} · Page ${String(endingPage)} / ${String(totalPages)}`
              : `Page ${String(endingPage)} sur ${String(totalPages)}`;

          const gap = document.createElement('div');
          gap.className = 'pf-live-pb-gap';
          const pill = document.createElement('span');
          pill.className = 'pf-live-pb-pill';
          pill.textContent = `Page ${String(nextPage)} / ${String(totalPages)}`;
          gap.appendChild(pill);

          const head = document.createElement('div');
          head.className = 'pf-live-pb-header';
          if (meta.headerText !== '') head.textContent = meta.headerText;

          wrap.appendChild(foot);
          wrap.appendChild(gap);
          wrap.appendChild(head);
          return wrap;
        },
        { side: -1, ignoreSelection: true, key: `lpb_${String(index)}_${String(endingPage)}_${String(totalPages)}` },
      ),
    );
  });
  return DecorationSet.create(doc, decos);
}

/** Inserts non-editable visual sheet gaps between pages directly inside live ProseMirror editing. */
export function createLivePaginationPlugin(): Plugin<LivePaginationMeta> {
  const empty: LivePaginationMeta = {
    enabled: false,
    breakBeforeIndices: [],
    headerText: '',
    footerText: '',
  };
  return new Plugin<LivePaginationMeta>({
    key: livePaginationPluginKey,
    state: {
      init: () => empty,
      apply(tr, prev) {
        const next = tr.getMeta(livePaginationPluginKey) as LivePaginationMeta | undefined;
        return next !== undefined ? next : prev;
      },
    },
    props: {
      decorations(state) {
        const meta = livePaginationPluginKey.getState(state);
        if (meta === undefined || !meta.enabled) return DecorationSet.empty;
        return buildLivePaginationDecorations(state.doc, meta);
      },
    },
  });
}
