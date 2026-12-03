/**
 * Document editor driven by DocumentModel.
 *
 * The model is the source of truth. Structural commands and text edits preserve
 * runs, inline formatting, drawings, notes, comments, bookmarks, and fields.
 */

import {
  addTableColumn,
  addTableRow,
  canRedo,
  canUndo,
  createEmptyDocument,
  createHistory,
  documentStats,
  emptyParagraph,
  emuToPx,
  ensureHeaderFooter,
  findInDocument,
  formatParagraphRange,
  formatParagraphRuns,
  insertBlock,
  insertImage,
  insertShape,
  insertTextBox,
  insertToc,
  linearToOmml,
  ommlToMathMl,
  pushHistory,
  redo,
  removeTableColumn,
  removeTableRow,
  replaceAllInDocument,
  resizeDrawing,
  setDrawingWrap,
  setParagraphAlign,
  setParagraphStyle,
  undo,
  updateHeaderFooterText,
  updateParagraphTextPreservingRuns,
  updateTableCellText,
  type Align,
  type Block,
  type DocumentModel,
  type HistoryState,
  type MediaItem,
  type Paragraph,
  type Run,
  type StyleId,
  type WrapMode,
} from '@pageforge/model';
import { lookupSynonyms, type SpellLocale } from '@pageforge/spell/browser';
import {
  createElement,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import { PromptDialog, type PromptRequest } from './PromptDialog.js';
import { ReviewsPanel } from './ReviewsPanel.js';
import { ToolsPanel } from './ToolsPanel.js';

/** Hunspell runs in the main process; the renderer only receives results. */
export interface SpellCheckResult {
  spelling: Array<{ word: string; suggestions: string[] }>;
  grammar: Array<{ message: string }>;
}

export interface SpellApi {
  checkDocument: (
    doc: DocumentModel,
    locale: SpellLocale,
  ) => SpellCheckResult | Promise<SpellCheckResult>;
  addUserWord?: (word: string, locale: SpellLocale) => void | Promise<void>;
}

export interface EditorActions {
  /** Flushes any uncommitted DOM edits into the DocumentModel and returns it. */
  flush: () => DocumentModel;
  undo: () => void;
  redo: () => void;
}

export interface EditorProps {
  document: DocumentModel;
  onChange: (doc: DocumentModel) => void;
  zoom?: number;
  compatibilitySummary?: string;
  dirty?: boolean;
  fileName?: string;
  /** Optional spell API (IPC from Electron main). Thesaurus stays local. */
  spell?: SpellApi;
  /** Registers imperative flush/undo/redo hooks for the host shell (e.g. before Cmd+S). */
  onRegisterActions?: (actions: EditorActions | null) => void;
}

const FONTS = ['Calibri', 'Cambria', 'Georgia', 'Times New Roman', 'Arial', 'Courier New'];
const SIZES = [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

function normalizeHexColor(raw: string | undefined, fallback = '1a1f24'): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned;
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`;
  }
  return fallback;
}

interface ParagraphSelectionRange {
  blockIndex: number;
  start: number;
  end: number;
}

function captureParagraphSelection(
  pageEl: HTMLElement | null,
): { blockIndex: number; range: ParagraphSelectionRange | null } | null {
  if (pageEl === null || typeof window === 'undefined') return null;
  const sel = window.getSelection();
  if (sel === null || sel.rangeCount === 0) return null;
  const anchorNode = sel.anchorNode;
  const el =
    anchorNode instanceof Element
      ? anchorNode
      : anchorNode?.parentElement !== undefined
        ? anchorNode.parentElement
        : null;
  const blockEl = el?.closest?.('[data-index]');
  if (!(blockEl instanceof HTMLElement) || !pageEl.contains(blockEl)) return null;
  const blockIndex = Number.parseInt(blockEl.dataset.index ?? '-1', 10);
  if (!Number.isFinite(blockIndex) || blockIndex < 0) return null;
  if (blockEl.dataset.kind !== 'paragraph' || sel.isCollapsed) {
    return { blockIndex, range: null };
  }
  const domRange = sel.getRangeAt(0);
  if (!blockEl.contains(domRange.startContainer) || !blockEl.contains(domRange.endContainer)) {
    return { blockIndex, range: null };
  }
  const measureOffset = (targetNode: Node, targetOffset: number): number => {
    let total = 0;
    const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node !== null) {
      const parentEl = node.parentElement;
      if (parentEl?.closest('[contenteditable="false"]') !== null) {
        node = walker.nextNode();
        continue;
      }
      if (node === targetNode) {
        return total + Math.min(targetOffset, (node.textContent ?? '').length);
      }
      total += (node.textContent ?? '').length;
      node = walker.nextNode();
    }
    return total;
  };
  const start = measureOffset(domRange.startContainer, domRange.startOffset);
  const end = measureOffset(domRange.endContainer, domRange.endOffset);
  if (end <= start) return { blockIndex, range: null };
  return { blockIndex, range: { blockIndex, start, end } };
}

export function Editor(props: EditorProps): ReactElement {
  const {
    document: doc,
    onChange,
    zoom = 1,
    compatibilitySummary,
    dirty,
    fileName,
    spell,
    onRegisterActions,
  } = props;
  const [history, setHistory] = useState<HistoryState>(() => createHistory(doc));
  const [selected, setSelected] = useState(0);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [spellHint, setSpellHint] = useState('');
  const [spellIssues, setSpellIssues] = useState<SpellCheckResult['spelling']>([]);
  const [liveDomStats, setLiveDomStats] = useState<{ words: number; characters: number } | null>(null);
  const [showReviews, setShowReviews] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [compareBaseline, setCompareBaseline] = useState<DocumentModel | null>(null);
  const [spellLocale, setSpellLocale] = useState<SpellLocale>('fr');
  const [syncKey, setSyncKey] = useState(0);
  const [promptReq, setPromptReq] = useState<PromptRequest | null>(null);

  const pageRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const selectionRangeRef = useRef<ParagraphSelectionRange | null>(null);
  const findId = useId();
  const lastExternal = useRef(doc);
  const historyRef = useRef(history);
  const spellSeqRef = useRef(0);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    if (doc !== lastExternal.current) {
      lastExternal.current = doc;
      const fresh = createHistory(doc);
      historyRef.current = fresh;
      selectionRangeRef.current = null;
      setHistory(fresh);
      setSelected(0);
      setCompareBaseline(null);
      setSpellHint('');
      setSpellIssues([]);
      setLiveDomStats(null);
      setMatchCount(0);
      setSyncKey((k) => k + 1);
    }
  }, [doc]);

  const commit = useCallback(
    (next: DocumentModel, resyncDom = false) => {
      const updated = pushHistory(historyRef.current, next);
      historyRef.current = updated;
      lastExternal.current = updated.present;
      setHistory(updated);
      setLiveDomStats(null);
      if (resyncDom) setSyncKey((k) => k + 1);
      onChange(updated.present);
    },
    [onChange],
  );

  const present = history.present;

  /**
   * Synchronizes only paragraphs whose visible text actually changed in the
   * contentEditable DOM, preserving formatting and non-text runs in every
   * paragraph.
   */
  const flushDomEdits = useCallback((): DocumentModel => {
    const root = pageRef.current;
    const current = historyRef.current.present;
    if (root === null) return current;
    let changed = false;
    const nextBody = [...current.body];
    root
      .querySelectorAll<HTMLElement>('[data-index][data-kind="paragraph"]')
      .forEach((el) => {
        const idx = Number.parseInt(el.dataset.index ?? '-1', 10);
        const block = nextBody[idx];
        if (block === undefined || block.type !== 'paragraph') return;
        const domText = (el.innerText ?? el.textContent ?? '').replace(/\n$/, '');
        const modelText = block.runs.map((r) => r.text).join('');
        if (domText !== modelText) {
          nextBody[idx] = updateParagraphTextPreservingRuns(block, domText);
          changed = true;
        }
      });
    if (!changed) return current;
    const nextDoc: DocumentModel = { ...current, body: nextBody };
    commit(nextDoc);
    return nextDoc;
  }, [commit]);

  const doUndo = useCallback(() => {
    const current = historyRef.current;
    if (!canUndo(current)) return;
    const next = undo(current);
    historyRef.current = next;
    lastExternal.current = next.present;
    setHistory(next);
    setSyncKey((k) => k + 1);
    onChange(next.present);
  }, [onChange]);

  const doRedo = useCallback(() => {
    const current = historyRef.current;
    if (!canRedo(current)) return;
    const next = redo(current);
    historyRef.current = next;
    lastExternal.current = next.present;
    setHistory(next);
    setSyncKey((k) => k + 1);
    onChange(next.present);
  }, [onChange]);

  useEffect(() => {
    if (onRegisterActions === undefined) return;
    onRegisterActions({ flush: flushDomEdits, undo: doUndo, redo: doRedo });
    return () => onRegisterActions(null);
  }, [onRegisterActions, flushDomEdits, doUndo, doRedo]);

  const applyStyle = (styleId: StyleId) => {
    commit(setParagraphStyle(flushDomEdits(), selected, styleId), true);
  };

  const applyAlign = (align: Align) => {
    commit(setParagraphAlign(flushDomEdits(), selected, align));
  };

  const applyRunPatch = useCallback(
    (patch: Omit<Run, 'text'>) => {
      const cur = flushDomEdits();
      const captured = captureParagraphSelection(pageRef.current);
      const activeRange = captured?.range ?? selectionRangeRef.current;
      if (
        activeRange !== null &&
        activeRange.blockIndex === selected &&
        activeRange.end > activeRange.start
      ) {
        selectionRangeRef.current = null;
        commit(
          formatParagraphRange(cur, selected, activeRange.start, activeRange.end, patch),
          true,
        );
        return;
      }
      commit(formatParagraphRuns(cur, selected, patch), true);
    },
    [commit, flushDomEdits, selected],
  );

  const toggleList = (type: 'bullet' | 'number') => {
    const cur = flushDomEdits();
    const block = cur.body[selected];
    if (block === undefined || block.type !== 'paragraph') return;
    const nextList = block.list?.type === type ? undefined : ({ type, level: 0 } as const);
    const nextBody = [...cur.body];
    nextBody[selected] = { ...block, list: nextList, pPrRawXml: undefined };
    commit({ ...cur, body: nextBody });
  };

  const onFind = () => {
    const cur = flushDomEdits();
    const matches = findInDocument(cur, findQuery, { caseSensitive: false });
    setMatchCount(matches.length);
    const first = matches[0];
    if (first !== undefined) setSelected(first.blockIndex);
  };

  const onReplaceAll = () => {
    const cur = flushDomEdits();
    const result = replaceAllInDocument(cur, findQuery, replaceQuery, {
      caseSensitive: false,
    });
    if (result.count > 0) commit(result.document, true);
    setMatchCount(result.count);
  };

  const insertTable = () => {
    const cur = flushDomEdits();
    const table: Block = {
      type: 'table',
      rows: [
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
          ],
        },
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
          ],
        },
      ],
    };
    commit(insertBlock(cur, selected + 1, table), true);
  };

  const insertPageBreak = () => {
    commit(insertBlock(flushDomEdits(), selected + 1, { type: 'pageBreak' }), true);
  };

  const insertTocBlock = () => {
    commit(insertToc(flushDomEdits(), selected + 1, 3), true);
  };

  const insertLink = () => {
    setPromptReq({
      title: 'URL du lien',
      defaultValue: 'https://',
      placeholder: 'https://exemple.fr',
      onSubmit: (href) => applyRunPatch({ link: href }),
    });
  };

  const onImageFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file === undefined) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      if (comma < 0) return;
      const dataBase64 = result.slice(comma + 1);
      const cur = flushDomEdits();
      commit(
        insertImage(cur, {
          at: selected + 1,
          dataBase64,
          contentType: file.type || 'image/png',
          alt: file.name,
        }),
        true,
      );
    };
    reader.readAsDataURL(file);
  };

  const checkSpelling = useCallback(
    (overrideDoc?: DocumentModel) => {
      const reqId = spellSeqRef.current + 1;
      spellSeqRef.current = reqId;
      const cur = overrideDoc ?? flushDomEdits();
      void (async () => {
        try {
          const parts: string[] = [];
          if (spell === undefined) {
            parts.push('Correcteur indisponible (hors process main)');
            if (spellSeqRef.current === reqId) setSpellIssues([]);
          } else {
            const result = await spell.checkDocument(cur, spellLocale);
            if (spellSeqRef.current !== reqId) return;
            setSpellIssues(result.spelling);
            if (result.spelling.length === 0 && result.grammar.length === 0) {
              parts.push(`Correcteur (${spellLocale}) : OK`);
            } else {
              parts.push(
                `Ortho ${String(result.spelling.length)} · Gram ${String(result.grammar.length)}`,
              );
              const first = result.spelling[0];
              if (first !== undefined) {
                parts.push(`${first.word} → ${first.suggestions.slice(0, 3).join(', ') || '—'}`);
              }
            }
          }
          const syn = lookupSynonyms(selectedParagraphWord(cur, selected), spellLocale);
          if (syn.length > 0) parts.push(`Syn: ${syn.slice(0, 4).join(', ')}`);
          if (spellSeqRef.current === reqId) setSpellHint(parts.join(' — '));
        } catch (err) {
          if (spellSeqRef.current === reqId) {
            const msg = err instanceof Error ? err.message : String(err);
            setSpellHint(`Erreur correcteur : ${msg}`);
          }
        }
      })();
    },
    [flushDomEdits, selected, spell, spellLocale],
  );

  const applySpellSuggestion = useCallback(
    (wrongWord: string, suggestion: string) => {
      const cur = flushDomEdits();
      const replaced = replaceAllInDocument(cur, wrongWord, suggestion, { caseSensitive: true });
      if (replaced.count > 0) {
        commit(replaced.document, true);
        setSpellIssues((prev) => prev.filter((item) => item.word !== wrongWord));
      }
    },
    [commit, flushDomEdits],
  );

  const addWordToUserDict = useCallback(
    (word: string) => {
      void (async () => {
        try {
          await spell?.addUserWord?.(word, spellLocale);
          setSpellIssues((prev) => prev.filter((item) => item.word.toLowerCase() !== word.toLowerCase()));
          checkSpelling(historyRef.current.present);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setSpellHint(`Erreur dictionnaire : ${msg}`);
        }
      })();
    },
    [checkSpelling, spell, spellLocale],
  );

  const onUpdateTableCell = useCallback(
    (blockIndex: number, rowIndex: number, cellIndex: number, text: string) => {
      const cur = historyRef.current.present;
      const next = updateTableCellText(cur, blockIndex, rowIndex, cellIndex, text);
      if (next !== cur) commit(next);
    },
    [commit],
  );

  const onTableAction = useCallback(
    (blockIndex: number, action: 'addRow' | 'delRow' | 'addCol' | 'delCol') => {
      const cur = flushDomEdits();
      const tbl = cur.body[blockIndex];
      if (tbl?.type !== 'table') return;
      const next =
        action === 'addRow'
          ? addTableRow(cur, blockIndex)
          : action === 'delRow'
            ? removeTableRow(cur, blockIndex, tbl.rows.length - 1)
            : action === 'addCol'
              ? addTableColumn(cur, blockIndex)
              : removeTableColumn(cur, blockIndex, (tbl.rows[0]?.cells.length ?? 1) - 1);
      if (next !== cur) commit(next, true);
    },
    [commit, flushDomEdits],
  );

  const onDrawingWrapChange = useCallback(
    (blockIndex: number, wrap: WrapMode) => {
      commit(setDrawingWrap(flushDomEdits(), blockIndex, wrap), true);
    },
    [commit, flushDomEdits],
  );

  const onDrawingResize = useCallback(
    (blockIndex: number, scaleDelta: number) => {
      const cur = flushDomEdits();
      const block = cur.body[blockIndex];
      if (block === undefined) return;
      let w: number;
      let h: number;
      if (block.type === 'image') {
        w = block.widthPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.widthEmu) : 240);
        h = block.heightPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.heightEmu) : 160);
      } else if (block.type === 'shape' || block.type === 'textBox') {
        w = emuToPx(block.geometry.widthEmu);
        h = emuToPx(block.geometry.heightEmu);
      } else {
        return;
      }
      commit(resizeDrawing(cur, blockIndex, Math.round(w * scaleDelta), Math.round(h * scaleDelta)), true);
    },
    [commit, flushDomEdits],
  );

  const onUpdateHeaderFooter = useCallback(
    (slot: 'header' | 'footer', text: string) => {
      const cur = historyRef.current.present;
      const next = updateHeaderFooterText(cur, 0, slot, text);
      if (next !== cur) commit(next);
    },
    [commit],
  );

  const handlePageKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const targetEl = e.target instanceof HTMLElement ? e.target : null;
    const inSubEditor =
      targetEl?.closest('td, .pf-header-edit, .pf-footer-edit') !== null;

    if (e.metaKey || e.ctrlKey) {
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if (key === 'b' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ bold: !(selectedParagraph?.runs[0]?.bold === true) });
        return;
      }
      if (key === 'i' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ italic: !(selectedParagraph?.runs[0]?.italic === true) });
        return;
      }
      if (key === 'u' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ underline: !(selectedParagraph?.runs[0]?.underline === true) });
        return;
      }
      if (key === 'k' && !inSubEditor) {
        e.preventDefault();
        insertLink();
        return;
      }
      if (key === 'f') {
        e.preventDefault();
        findInputRef.current?.focus();
        findInputRef.current?.select();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !inSubEditor) {
      e.preventDefault();
      const cur = flushDomEdits();
      const nextDoc = insertBlock(cur, selected + 1, emptyParagraph());
      commit(nextDoc, true);
      setSelected(selected + 1);
    }
  };

  const selectedBlock = present.body[selected];
  const selectedParagraph = selectedBlock?.type === 'paragraph' ? selectedBlock : undefined;

  const styleOptions = useMemo(() => {
    const items: Array<{ id: string; label: string }> = [
      { id: 'Normal', label: 'Normal' },
      { id: 'Heading1', label: 'Titre 1' },
      { id: 'Heading2', label: 'Titre 2' },
      { id: 'Heading3', label: 'Titre 3' },
    ];
    const seen = new Set(items.map((x) => x.id));
    for (const s of present.styles) {
      if ((s.kind ?? 'paragraph') !== 'paragraph') continue;
      if (!seen.has(s.id)) {
        seen.add(s.id);
        items.push({ id: s.id, label: s.name });
      }
    }
    if (selectedParagraph?.styleId !== undefined && !seen.has(selectedParagraph.styleId)) {
      items.push({ id: selectedParagraph.styleId, label: selectedParagraph.styleId });
    }
    return items;
  }, [present.styles, selectedParagraph?.styleId]);

  const mediaById = useMemo(
    () => new Map(present.media.map((m) => [m.id, m])),
    [present.media],
  );

  const stats = useMemo(() => documentStats(present), [present]);
  const displayStats = liveDomStats ?? stats;

  const updateLiveStatsFromDom = useCallback(() => {
    const root = pageRef.current;
    if (root === null) return;
    const chunks: string[] = [];
    root
      .querySelectorAll<HTMLElement>('[data-index][data-kind="paragraph"], [data-kind="table"] td')
      .forEach((el) => {
        chunks.push((el.innerText ?? el.textContent ?? '').replace(/\n$/, ''));
      });
    const text = chunks.join('\n');
    const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    setLiveDomStats({ words, characters: text.length });
  }, []);

  const misspelledSet = useMemo(
    () => new Set(spellIssues.map((s) => s.word.toLowerCase())),
    [spellIssues],
  );

  const pageSetup = present.sections[0]?.pageSetup;
  const watermark =
    pageSetup?.watermark?.kind === 'text' && (pageSetup.watermark.text ?? '').trim() !== ''
      ? pageSetup.watermark
      : undefined;
  const padStyle: CSSProperties = {
    ['--pf-pad-top' as string]: `${String((pageSetup?.margins.top ?? 1440) / 15)}px`,
    ['--pf-pad-right' as string]: `${String((pageSetup?.margins.right ?? 1440) / 15)}px`,
    ['--pf-pad-bottom' as string]: `${String((pageSetup?.margins.bottom ?? 1440) / 15)}px`,
    ['--pf-pad-left' as string]: `${String((pageSetup?.margins.left ?? 1440) / 15)}px`,
    transform: `scale(${String(zoom)})`,
  };

  const currentColor = normalizeHexColor(selectedParagraph?.runs[0]?.color);

  return (
    <div className="pf-shell">
      <div className="pf-toolbar" role="toolbar" aria-label="Mise en forme">
        <button type="button" disabled={!canUndo(history)} onClick={doUndo} title="Annuler">
          Annuler
        </button>
        <button type="button" disabled={!canRedo(history)} onClick={doRedo} title="Rétablir">
          Rétablir
        </button>
        <span className="pf-sep" />
        <select
          aria-label="Style"
          value={selectedParagraph?.styleId ?? 'Normal'}
          onChange={(e) => applyStyle(e.target.value)}
        >
          {styleOptions.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Police"
          value={selectedParagraph?.runs[0]?.font ?? 'Calibri'}
          onChange={(e) => applyRunPatch({ font: e.target.value })}
        >
          {FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select
          aria-label="Taille"
          value={String(selectedParagraph?.runs[0]?.sizePt ?? 11)}
          onChange={(e) => applyRunPatch({ sizePt: Number(e.target.value) })}
        >
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          type="color"
          aria-label="Couleur"
          value={`#${currentColor}`}
          onChange={(e) => applyRunPatch({ color: e.target.value.slice(1).toUpperCase() })}
        />
        <span className="pf-sep" />
        <button
          type="button"
          className={selectedParagraph?.runs[0]?.bold === true ? 'active' : ''}
          title="Gras (Cmd/Ctrl+B)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyRunPatch({ bold: !(selectedParagraph?.runs[0]?.bold === true) })}
        >
          G
        </button>
        <button
          type="button"
          className={selectedParagraph?.runs[0]?.italic === true ? 'active' : ''}
          title="Italique (Cmd/Ctrl+I)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyRunPatch({ italic: !(selectedParagraph?.runs[0]?.italic === true) })}
        >
          I
        </button>
        <button
          type="button"
          className={selectedParagraph?.runs[0]?.underline === true ? 'active' : ''}
          title="Souligné (Cmd/Ctrl+U)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            applyRunPatch({ underline: !(selectedParagraph?.runs[0]?.underline === true) })
          }
        >
          S
        </button>
        <span className="pf-sep" />
        <button type="button" onClick={() => applyAlign('left')}>
          Gauche
        </button>
        <button type="button" onClick={() => applyAlign('center')}>
          Centre
        </button>
        <button type="button" onClick={() => applyAlign('right')}>
          Droite
        </button>
        <button type="button" onClick={() => applyAlign('justify')}>
          Justifier
        </button>
        <span className="pf-sep" />
        <button type="button" onClick={() => toggleList('bullet')}>
          Puces
        </button>
        <button type="button" onClick={() => toggleList('number')}>
          Numéros
        </button>
        <button
          type="button"
          onClick={() => {
            const cur = flushDomEdits();
            const block = cur.body[selected];
            if (block?.type !== 'paragraph') return;
            const indent = { ...(block.indent ?? {}), left: (block.indent?.left ?? 0) + 720 };
            const nextBody = [...cur.body];
            nextBody[selected] = { ...block, indent, pPrRawXml: undefined };
            commit({ ...cur, body: nextBody });
          }}
        >
          Retrait+
        </button>
        <button
          type="button"
          onClick={() => {
            const cur = flushDomEdits();
            const block = cur.body[selected];
            if (block?.type !== 'paragraph') return;
            const nextBody = [...cur.body];
            nextBody[selected] = {
              ...block,
              spacing: { ...(block.spacing ?? {}), line: 480, lineRule: 'auto' },
              pPrRawXml: undefined,
            };
            commit({ ...cur, body: nextBody });
          }}
        >
          Interligne
        </button>
        <span className="pf-sep" />
        <button type="button" onClick={insertTable}>
          Tableau
        </button>
        <button type="button" onClick={insertLink}>
          Lien
        </button>
        <button type="button" onClick={insertPageBreak}>
          Saut de page
        </button>
        <button type="button" onClick={insertTocBlock}>
          TdM
        </button>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
          style={{ display: 'none' }}
          onChange={onImageFilePicked}
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
        >
          Image
        </button>
        <button
          type="button"
          onClick={() => commit(insertShape(flushDomEdits(), { at: selected + 1 }), true)}
        >
          Forme
        </button>
        <button
          type="button"
          onClick={() =>
            commit(insertTextBox(flushDomEdits(), { at: selected + 1, text: 'Zone' }), true)
          }
        >
          Zone
        </button>
        <button type="button" onClick={() => commit(ensureHeaderFooter(flushDomEdits()))}>
          En-tête
        </button>
        <select
          aria-label="Langue correcteur"
          value={spellLocale}
          onChange={(e) => setSpellLocale(e.target.value as SpellLocale)}
        >
          <option value="fr">FR</option>
          <option value="en">EN</option>
          <option value="de">DE</option>
        </select>
        <button type="button" onClick={() => checkSpelling()}>
          Orthographe
        </button>
        <button
          type="button"
          className={showReviews ? 'active' : ''}
          onClick={() => setShowReviews((v) => !v)}
        >
          Révisions
        </button>
        <button
          type="button"
          className={showTools ? 'active' : ''}
          onClick={() => setShowTools((v) => !v)}
        >
          Outils
        </button>
        <span className="pf-sep" />
        <div className="pf-find">
          <label htmlFor={findId}>Rechercher</label>
          <input
            ref={findInputRef}
            id={findId}
            type="text"
            placeholder="Rechercher"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
          />
          <input
            type="text"
            placeholder="Remplacer"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
          />
          <button type="button" onClick={onFind}>
            Chercher
          </button>
          <button type="button" onClick={onReplaceAll}>
            Remplacer tout
          </button>
          {matchCount > 0 ? <span>{matchCount}</span> : null}
        </div>
      </div>
      <div className="pf-status">
        <span>
          {fileName ?? 'Sans titre'}
          {dirty === true ? ' •' : ''}
          {` — ${String(displayStats.words)} mot${displayStats.words > 1 ? 's' : ''} · ${String(displayStats.characters)} car.`}
          {spellHint !== '' ? ` — ${spellHint}` : ''}
        </span>
        <span className={compatibilitySummary !== undefined ? 'pf-report' : undefined}>
          {compatibilitySummary ?? `Zoom ${String(Math.round(zoom * 100))} %`}
        </span>
      </div>
      {spellIssues.length > 0 ? (
        <div className="pf-spell-bar" role="region" aria-label="Suggestions orthographiques">
          {spellIssues.slice(0, 6).map((item) => (
            <span key={item.word} className="pf-spell-chip">
              <strong>{item.word}</strong>
              {item.suggestions.slice(0, 3).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => applySpellSuggestion(item.word, sug)}
                >
                  {sug}
                </button>
              ))}
              {spell?.addUserWord !== undefined ? (
                <button
                  type="button"
                  title="Ajouter au dictionnaire personnel"
                  onClick={() => addWordToUserDict(item.word)}
                >
                  + Dico
                </button>
              ) : null}
            </span>
          ))}
          <button type="button" onClick={() => setSpellIssues([])} aria-label="Fermer suggestions">
            ×
          </button>
        </div>
      ) : null}
      <div className="pf-workspace">
        <div className="pf-canvas">
          <div
            key={syncKey}
            className="pf-page"
            ref={pageRef}
            style={padStyle}
            contentEditable
            suppressContentEditableWarning
            spellCheck
            role="textbox"
            aria-multiline="true"
            aria-label="Document"
            onKeyDown={handlePageKeyDown}
            onInput={updateLiveStatsFromDom}
            onMouseUp={() => {
              const captured = captureParagraphSelection(pageRef.current);
              if (captured !== null) {
                setSelected(captured.blockIndex);
                selectionRangeRef.current = captured.range;
              }
            }}
            onKeyUp={() => {
              const captured = captureParagraphSelection(pageRef.current);
              if (captured !== null) {
                setSelected(captured.blockIndex);
                selectionRangeRef.current = captured.range;
              }
            }}
            onBlur={() => {
              flushDomEdits();
            }}
          >
            {watermark !== undefined ? (
              <div
                className="pf-watermark"
                aria-hidden="true"
                contentEditable={false}
                style={{
                  color: `#${normalizeHexColor(watermark.color, 'C0C0C0')}`,
                  opacity: watermark.opacity ?? 0.3,
                  transform: `translate(-50%, -50%) rotate(${String(watermark.rotationDeg ?? -45)}deg)`,
                  fontFamily: watermark.font,
                }}
              >
                {watermark.text}
              </div>
            ) : null}
            {present.sections[0]?.header !== undefined ? (
              <header className="pf-header" contentEditable={false}>
                <div
                  className="pf-header-edit"
                  contentEditable
                  suppressContentEditableWarning
                  aria-label="En-tête"
                  onBlur={(e) =>
                    onUpdateHeaderFooter('header', e.currentTarget.innerText.replace(/\n$/, ''))
                  }
                >
                  {present.sections[0].header.blocks
                    .filter((b): b is Paragraph => b.type === 'paragraph')
                    .map((p) => p.runs.map((r) => r.field?.result ?? r.text).join(''))
                    .join('\n')}
                </div>
              </header>
            ) : null}
            {present.body.map((block, index) => (
              <BlockItemView
                key={`b-${String(index)}`}
                block={block}
                index={index}
                selected={selected === index}
                onSelect={setSelected}
                mediaById={mediaById}
                misspelledSet={misspelledSet}
                onUpdateTableCell={onUpdateTableCell}
                onTableAction={onTableAction}
                onDrawingWrapChange={onDrawingWrapChange}
                onDrawingResize={onDrawingResize}
              />
            ))}
            <footer className="pf-footer" contentEditable={false}>
              {present.sections[0]?.footer !== undefined ? (
                <div
                  className="pf-footer-edit pf-pagenum"
                  contentEditable
                  suppressContentEditableWarning
                  aria-label="Pied de page"
                  onBlur={(e) =>
                    onUpdateHeaderFooter('footer', e.currentTarget.innerText.replace(/\n$/, ''))
                  }
                >
                  {present.sections[0].footer.blocks
                    .filter((b): b is Paragraph => b.type === 'paragraph')
                    .map((p) => p.runs.map((r) => r.field?.result ?? r.text).join(''))
                    .join(' ') || 'Page 1'}
                </div>
              ) : (
                <div className="pf-pagenum">Page 1</div>
              )}
            </footer>
          </div>
        </div>
        {showReviews ? (
          <ReviewsPanel
            document={present}
            onChange={(next) => commit(next, true)}
            selectedBlock={selected}
            onRequestPrompt={setPromptReq}
          />
        ) : null}
        {showTools ? (
          <ToolsPanel
            document={present}
            onChange={(next) => commit(next, true)}
            selectedBlock={selected}
            compareBaseline={compareBaseline}
            onSetBaseline={setCompareBaseline}
            onRequestPrompt={setPromptReq}
          />
        ) : null}
      </div>
      <PromptDialog request={promptReq} onClose={() => setPromptReq(null)} />
    </div>
  );
}

function selectedParagraphWord(doc: DocumentModel, index: number): string {
  const block = doc.body[index];
  if (block?.type !== 'paragraph') return '';
  const text = block.runs.map((r) => r.text).join('');
  return text.trim().split(/\s+/)[0] ?? '';
}

function renderMediaImage(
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

interface BlockItemProps {
  block: Block;
  index: number;
  selected: boolean;
  onSelect: (i: number) => void;
  mediaById: Map<string, MediaItem>;
  misspelledSet: ReadonlySet<string>;
  onUpdateTableCell: (blockIndex: number, rowIndex: number, cellIndex: number, text: string) => void;
  onTableAction: (blockIndex: number, action: 'addRow' | 'delRow' | 'addCol' | 'delCol') => void;
  onDrawingWrapChange: (blockIndex: number, wrap: WrapMode) => void;
  onDrawingResize: (blockIndex: number, scaleDelta: number) => void;
}

const WRAP_OPTIONS: ReadonlyArray<{ value: WrapMode; label: string }> = [
  { value: 'inline', label: 'Aligné' },
  { value: 'square', label: 'Carré' },
  { value: 'tight', label: 'Rapproché' },
  { value: 'topAndBottom', label: 'Haut/Bas' },
];

const BlockItemView = memo(function BlockItemView(props: BlockItemProps): ReactElement {
  const {
    block,
    index,
    selected,
    onSelect,
    mediaById,
    misspelledSet,
    onUpdateTableCell,
    onTableAction,
    onDrawingWrapChange,
    onDrawingResize,
  } = props;

  if (block.type === 'paragraph') {
    return (
      <ParagraphView
        block={block}
        index={index}
        selected={selected}
        onSelect={onSelect}
        mediaById={mediaById}
        misspelledSet={misspelledSet}
      />
    );
  }
  if (block.type === 'table') {
    return (
      <div
        data-index={index}
        data-kind="table"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Actions tableau">
            <button type="button" onClick={() => onTableAction(index, 'addRow')}>
              + Ligne
            </button>
            <button type="button" onClick={() => onTableAction(index, 'delRow')}>
              − Ligne
            </button>
            <button type="button" onClick={() => onTableAction(index, 'addCol')}>
              + Col
            </button>
            <button type="button" onClick={() => onTableAction(index, 'delCol')}>
              − Col
            </button>
          </div>
        ) : null}
        <table>
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri}>
                {row.cells.map((cell, ci) => {
                  const cellText = cell.blocks
                    .filter((b): b is Paragraph => b.type === 'paragraph')
                    .map((p) => p.runs.map((r) => r.text).join(''))
                    .join('\n');
                  return (
                    <td
                      key={ci}
                      colSpan={cell.colSpan}
                      contentEditable
                      suppressContentEditableWarning
                      onFocus={() => onSelect(index)}
                      onBlur={(e) =>
                        onUpdateTableCell(
                          index,
                          ri,
                          ci,
                          (e.currentTarget.innerText ?? e.currentTarget.textContent ?? '').replace(
                            /\n$/,
                            '',
                          ),
                        )
                      }
                    >
                      {cellText}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (block.type === 'pageBreak') {
    return (
      <hr
        className="pf-pagebreak"
        data-index={index}
        contentEditable={false}
        onClick={() => onSelect(index)}
      />
    );
  }
  if (block.type === 'sectionBreak') {
    return (
      <div
        className="pf-section-break"
        data-index={index}
        data-kind="sectionBreak"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        Saut de section {String(block.sectionIndex + 1)}
      </div>
    );
  }
  if (block.type === 'toc') {
    return (
      <nav
        data-index={index}
        data-kind="toc"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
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
      <section
        className="pf-index"
        data-index={index}
        data-kind="index"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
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
        data-index={index}
        data-kind="equation"
        className="pf-equation"
        contentEditable={false}
        title={block.linear}
        onClick={() => onSelect(index)}
        dangerouslySetInnerHTML={{ __html: mathMl }}
      />
    ) : (
      <div
        data-index={index}
        data-kind="equation"
        className="pf-equation"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        {block.linear}
      </div>
    );
  }
  if (block.type === 'chart') {
    return (
      <div
        data-index={index}
        data-kind="chart"
        className="pf-chart"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        <strong>
          {block.title ?? block.chartType} ({block.chartType})
        </strong>
        <ul>
          {block.categories.map((c, i) => (
            <li key={i}>
              {c}: {block.series.map((s) => `${s.name}=${String(s.values[i] ?? 0)}`).join(', ')}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (block.type === 'formField') {
    return (
      <div
        data-index={index}
        data-kind="form"
        className="pf-form"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        [{block.kind}:{block.name}={String(block.value ?? '')}]
      </div>
    );
  }
  if (block.type === 'crossRef') {
    return (
      <span
        data-index={index}
        data-kind="xref"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        {block.result ?? block.target}
      </span>
    );
  }
  if (block.type === 'image') {
    const media = mediaById.get(block.mediaId);
    const w = block.widthPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.widthEmu) : undefined);
    const h = block.heightPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.heightEmu) : undefined);
    const currentWrap = block.geometry?.wrap ?? 'inline';
    return (
      <figure
        data-index={index}
        data-kind="image"
        contentEditable={false}
        className={`pf-wrap-${currentWrap}`}
        onClick={() => onSelect(index)}
      >
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Mise en forme image">
            {WRAP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={currentWrap === opt.value ? 'active' : ''}
                onClick={() => onDrawingWrapChange(index, opt.value)}
              >
                {opt.label}
              </button>
            ))}
            <button type="button" onClick={() => onDrawingResize(index, 0.85)} title="Réduire">
              −
            </button>
            <button type="button" onClick={() => onDrawingResize(index, 1.15)} title="Agrandir">
              +
            </button>
          </div>
        ) : null}
        {renderMediaImage(media, block.alt ?? block.mediaId, w, h)}
        <figcaption>
          Image · {block.alt ?? block.mediaId} · {currentWrap}
        </figcaption>
      </figure>
    );
  }
  if (block.type === 'shape') {
    const currentWrap = block.geometry.wrap;
    return (
      <div
        data-index={index}
        data-kind="shape"
        contentEditable={false}
        onClick={() => onSelect(index)}
      >
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Mise en forme forme">
            {WRAP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={currentWrap === opt.value ? 'active' : ''}
                onClick={() => onDrawingWrapChange(index, opt.value)}
              >
                {opt.label}
              </button>
            ))}
            <button type="button" onClick={() => onDrawingResize(index, 0.85)} title="Réduire">
              −
            </button>
            <button type="button" onClick={() => onDrawingResize(index, 1.15)} title="Agrandir">
              +
            </button>
          </div>
        ) : null}
        <div
          className={`pf-shape pf-wrap-${currentWrap}`}
          style={{
            width: `${String(emuToPx(block.geometry.widthEmu))}px`,
            height: `${String(emuToPx(block.geometry.heightEmu))}px`,
            background: block.fill !== undefined ? `#${block.fill}` : undefined,
            border:
              block.stroke !== undefined ? `1px solid #${block.stroke}` : '1px solid #1a1f24',
            borderRadius: block.shapeType === 'ellipse' ? '50%' : undefined,
          }}
        />
      </div>
    );
  }
  if (block.type === 'textBox') {
    const currentWrap = block.geometry.wrap;
    return (
      <aside
        data-index={index}
        data-kind="textbox"
        contentEditable={false}
        className={`pf-textbox pf-wrap-${currentWrap}`}
        onClick={() => onSelect(index)}
      >
        {selected ? (
          <div className="pf-inline-controls" role="toolbar" aria-label="Mise en forme zone">
            {WRAP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={currentWrap === opt.value ? 'active' : ''}
                onClick={() => onDrawingWrapChange(index, opt.value)}
              >
                {opt.label}
              </button>
            ))}
            <button type="button" onClick={() => onDrawingResize(index, 0.85)} title="Réduire">
              −
            </button>
            <button type="button" onClick={() => onDrawingResize(index, 1.15)} title="Agrandir">
              +
            </button>
          </div>
        ) : null}
        {block.blocks
          .filter((b): b is Paragraph => b.type === 'paragraph')
          .map((p, i) => (
            <p key={i}>{p.runs.map((r) => r.text).join('')}</p>
          ))}
      </aside>
    );
  }
  return <div />;
});

function highlightMisspelledText(
  text: string,
  misspelledSet: ReadonlySet<string>,
): ReactNode {
  if (misspelledSet.size === 0 || text.length === 0) return text;
  const parts = text.split(/([\p{L}]+)/u);
  let found = false;
  const nodes = parts.map((part, idx) => {
    if (part.length > 0 && misspelledSet.has(part.toLowerCase())) {
      found = true;
      return (
        <mark key={idx} className="pf-misspelled">
          {part}
        </mark>
      );
    }
    return part;
  });
  return found ? nodes : text;
}

const ParagraphView = memo(function ParagraphView(props: {
  block: Paragraph;
  index: number;
  selected: boolean;
  onSelect: (i: number) => void;
  mediaById: Map<string, MediaItem>;
  misspelledSet: ReadonlySet<string>;
}): ReactElement {
  const { block, index, selected, onSelect, mediaById, misspelledSet } = props;
  const tag =
    block.styleId === 'Heading1'
      ? 'h1'
      : block.styleId === 'Heading2'
        ? 'h2'
        : block.styleId === 'Heading3'
          ? 'h3'
          : 'p';
  const style: CSSProperties = {
    textAlign: block.align,
    marginLeft:
      block.indent?.left !== undefined ? `${String(block.indent.left / 20)}pt` : undefined,
    lineHeight:
      block.spacing?.line !== undefined && block.spacing.lineRule === 'auto'
        ? block.spacing.line / 240
        : undefined,
    listStyle:
      block.list?.type === 'bullet' ? 'disc' : block.list?.type === 'number' ? 'decimal' : undefined,
    display: block.list !== undefined ? 'list-item' : undefined,
    marginInlineStart: block.list !== undefined ? '1.5em' : undefined,
    outline: selected ? '1px solid color-mix(in srgb, #0b6e4f 35%, transparent)' : undefined,
  };
  const children = block.runs.map((run, ri) => {
    if (run.drawing !== undefined) {
      if (run.drawing.type === 'image') {
        const media = mediaById.get(run.drawing.mediaId);
        const w = run.drawing.geometry !== undefined ? emuToPx(run.drawing.geometry.widthEmu) : run.drawing.widthPx;
        const h = run.drawing.geometry !== undefined ? emuToPx(run.drawing.geometry.heightEmu) : run.drawing.heightPx;
        return (
          <span key={ri} contentEditable={false}>
            {renderMediaImage(media, run.drawing.alt ?? run.drawing.mediaId, w, h) ??
              `[image:${run.drawing.alt ?? run.drawing.mediaId}]`}
          </span>
        );
      }
      return (
        <span key={ri} contentEditable={false}>
          [{run.drawing.type}]
        </span>
      );
    }
    if (run.noteRef !== undefined) {
      return (
        <sup key={ri} className="pf-note-ref" contentEditable={false}>
          [{run.noteRef.id}]
        </sup>
      );
    }
    if (run.tab === true) {
      return <span key={ri}>{'\t'}</span>;
    }
    if (run.break === 'line') {
      return <br key={ri} />;
    }
    const decorations: string[] = [];
    if (run.underline === true) decorations.push('underline');
    if (run.strike === true || run.doubleStrike === true) decorations.push('line-through');
    const runStyle: CSSProperties = {
      fontWeight: run.bold === true ? 700 : undefined,
      fontStyle: run.italic === true ? 'italic' : undefined,
      textDecoration: decorations.length > 0 ? decorations.join(' ') : undefined,
      fontFamily: run.font,
      fontSize: run.sizePt !== undefined ? `${String(run.sizePt)}pt` : undefined,
      color: run.color !== undefined ? `#${normalizeHexColor(run.color)}` : undefined,
      backgroundColor:
        run.shading !== undefined
          ? `#${normalizeHexColor(run.shading, 'ffff00')}`
          : run.highlight !== undefined
            ? run.highlight
            : undefined,
      fontVariant: run.smallCaps === true ? 'small-caps' : undefined,
      textTransform: run.caps === true ? 'uppercase' : undefined,
      verticalAlign:
        run.vertAlign === 'superscript'
          ? 'super'
          : run.vertAlign === 'subscript'
            ? 'sub'
            : undefined,
    };
    const revClass =
      run.revisionId !== undefined
        ? run.revisionId.startsWith('del')
          ? 'pf-rev-del'
          : 'pf-rev-ins'
        : undefined;
    const displayText = run.text.length > 0 ? run.text : (run.field?.result ?? '');
    const content = highlightMisspelledText(displayText, misspelledSet);
    if (run.link !== undefined) {
      return createElement(
        'a',
        {
          key: ri,
          href: run.link,
          className: revClass,
          style: runStyle,
          onClick: (e: ReactMouseEvent) => e.preventDefault(),
        },
        content,
      );
    }
    return createElement('span', { key: ri, className: revClass, style: runStyle }, content);
  });
  return createElement(
    tag,
    {
      'data-block': true,
      'data-index': index,
      'data-kind': 'paragraph',
      'data-style': block.styleId ?? 'Normal',
      style,
      onMouseDown: () => onSelect(index),
    },
    children,
  );
});

/** Convenience empty document for the shell. */
export function newDocument(title?: string): DocumentModel {
  return createEmptyDocument(title);
}
