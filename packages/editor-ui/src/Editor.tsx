/**
 * Document editor driven by DocumentModel.
 *
 * The model is the source of truth. Structural commands and text edits preserve
 * runs, inline formatting, drawings, notes, comments, bookmarks, and fields.
 */

import {
  acceptAllRevisions,
  addComment,
  addEndnote,
  addFootnote,
  addIndexMark,
  addSection,
  addTableColumn,
  addTableRow,
  canRedo,
  canUndo,
  createDocumentFromTemplate,
  createEmptyDocument,
  createHistory,
  DOCUMENT_TEMPLATES,
  documentPlainText,
  documentStats,
  emptyParagraph,
  emuToPx,
  ensureHeaderFooter,
  findInDocument,
  formatParagraphRange,
  formatParagraphRuns,
  insertBlock,
  insertCaption,
  insertChart,
  insertCrossRef,
  insertEquation,
  insertImage,
  insertIndex,
  insertShape,
  insertTextBox,
  insertToc,
  linearToOmml,
  mergeTableCellsRight,
  ommlToMathMl,
  pushHistory,
  redo,
  rejectAllRevisions,
  removeTableColumn,
  removeTableRow,
  replaceAllInDocument,
  resizeDrawing,
  setColumns,
  setDrawingWrap,
  setHeaderFooterModes,
  setOrientation,
  setParagraphAlign,
  setParagraphStyle,
  setSectionPageSetup,
  setTableCellShading,
  setUniformPageBorder,
  setWatermark,
  splitTableCell,
  undo,
  updateAllFields,
  updateHeaderFooterText,
  updateParagraphTextPreservingRuns,
  updateTableCellText,
  type Align,
  type Block,
  type DocumentModel,
  type DocumentTemplateId,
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
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import { ChartView } from './ChartView.js';
import {
  CommandPalette,
  ShortcutsDialog,
  type PaletteCommand,
  type ShortcutGroup,
} from './CommandPalette.js';
import {
  IconClose,
  IconCommand,
  IconContrast,
  IconFilePlus,
  IconFolderOpen,
  IconKeyboard,
  IconMoon,
  IconPdf,
  IconPrint,
  IconRecent,
  IconSave,
  IconSearch,
  IconSun,
  IconTemplate,
} from './icons.js';
import { NavigationPane } from './NavigationPane.js';
import { PromptDialog, type PromptRequest } from './PromptDialog.js';
import { ReviewsPanel } from './ReviewsPanel.js';
import { Ribbon, type RibbonTab } from './Ribbon.js';
import { ToolsPanel } from './ToolsPanel.js';

export type ForgeThemeMode = 'system' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'forge-theme';
const AUTO_SPELL_DEBOUNCE_MS = 900;
const SUPPORTED_DROP_EXTS = new Set(['docx', 'odt', 'rtf', 'md', 'html', 'htm', 'txt']);

function readStoredTheme(): ForgeThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    return 'system';
  }
  return 'system';
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac/i.test(navigator.platform || navigator.userAgent);
}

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
  openFind: (focusReplace?: boolean) => void;
  toggleNavigation: () => void;
  toggleReviews: () => void;
  toggleTools: () => void;
  runSpellCheck: () => void;
  openCommandPalette: () => void;
  openShortcuts: () => void;
}

export interface DroppedFilePayload {
  name: string;
  bytes: Uint8Array;
}

export interface EditorProps {
  document: DocumentModel;
  onChange: (doc: DocumentModel) => void;
  /** Called immediately when the user types in the page so unsaved state stays accurate. */
  onDirty?: () => void;
  zoom?: number;
  onZoomChange?: (nextZoom: number) => void;
  compatibilitySummary?: string;
  dirty?: boolean;
  fileName?: string;
  /** Optional shell file callbacks surfaced in the unified Forge header. */
  onNew?: () => void;
  onOpen?: () => void;
  onSave?: () => void;
  onSaveAs?: () => void;
  onExportPdf?: () => void;
  onPrint?: () => void;
  onToggleOrientation?: () => void;
  /** Recent file paths persisted by the desktop shell. */
  recentFiles?: readonly string[];
  onOpenRecent?: (filePath: string) => void;
  onClearRecentFiles?: () => void;
  /** Create a new document from a built-in template id. */
  onCreateFromTemplate?: (templateId: DocumentTemplateId) => void;
  /** Handle drag-and-drop import of supported document files. */
  onDropFile?: (payload: DroppedFilePayload) => void;
  /** Optional spell API (IPC from Electron main). Thesaurus stays local. */
  spell?: SpellApi;
  /** Registers imperative hooks for the host shell (e.g. before Cmd+S and menu items). */
  onRegisterActions?: (actions: EditorActions | null) => void;
}

function normalizeHexColor(raw: string | undefined, fallback = '1a1f24'): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned;
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`;
  }
  return fallback;
}

function baseNameOf(filePath: string): string {
  return filePath.split(/[/\\]/).pop() ?? filePath;
}

interface ParagraphSelectionRange {
  blockIndex: number;
  start: number;
  end: number;
}

interface ActiveTableCell {
  blockIndex: number;
  rowIndex: number;
  cellIndex: number;
}

interface SpellContextMenuState {
  x: number;
  y: number;
  word: string;
  suggestions: string[];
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

function placeCaretInBlock(
  pageEl: HTMLElement | null,
  blockIndex: number,
  edge: 'start' | 'end',
): void {
  if (pageEl === null || typeof window === 'undefined') return;
  const blockEl = pageEl.querySelector<HTMLElement>(`[data-index="${String(blockIndex)}"]`);
  if (blockEl === null) return;
  pageEl.focus();
  const sel = window.getSelection();
  if (sel === null) return;
  const range = document.createRange();
  if (edge === 'start') {
    const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
    const firstText = walker.nextNode();
    if (firstText !== null) {
      range.setStart(firstText, 0);
    } else {
      range.setStart(blockEl, 0);
    }
    range.collapse(true);
  } else {
    const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
    let lastText: Node | null = null;
    let node = walker.nextNode();
    while (node !== null) {
      if (node.parentElement?.closest('[contenteditable="false"]') === null) {
        lastText = node;
      }
      node = walker.nextNode();
    }
    if (lastText !== null) {
      range.setStart(lastText, (lastText.textContent ?? '').length);
    } else {
      range.setStart(blockEl, blockEl.childNodes.length);
    }
    range.collapse(true);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function focusTableCell(pageEl: HTMLElement | null, target: ActiveTableCell): void {
  if (pageEl === null) return;
  const td = pageEl.querySelector<HTMLElement>(
    `[data-index="${String(target.blockIndex)}"] td[data-row="${String(target.rowIndex)}"][data-col="${String(target.cellIndex)}"]`,
  );
  if (td !== null) {
    td.focus();
  }
}

export function Editor(props: EditorProps): ReactElement {
  const {
    document: doc,
    onChange,
    onDirty,
    zoom = 1,
    onZoomChange,
    compatibilitySummary,
    dirty,
    fileName,
    onNew,
    onOpen,
    onSave,
    onSaveAs,
    onExportPdf,
    onPrint,
    onToggleOrientation,
    recentFiles,
    onOpenRecent,
    onClearRecentFiles,
    onCreateFromTemplate,
    onDropFile,
    spell,
    onRegisterActions,
  } = props;

  const [history, setHistory] = useState<HistoryState>(() => createHistory(doc));
  const [selected, setSelected] = useState(0);
  const [activeTab, setActiveTab] = useState<RibbonTab>('home');
  const [activeCell, setActiveCell] = useState<ActiveTableCell | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [spellHint, setSpellHint] = useState('');
  const [spellIssues, setSpellIssues] = useState<SpellCheckResult['spelling']>([]);
  const [autoSpell, setAutoSpell] = useState(true);
  const [contextMenu, setContextMenu] = useState<SpellContextMenuState | null>(null);
  const [liveDomStats, setLiveDomStats] = useState<{ words: number; characters: number } | null>(null);
  const [showNav, setShowNav] = useState(false);
  const [showReviews, setShowReviews] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [recentsOpen, setRecentsOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ForgeThemeMode>(() => readStoredTheme());
  const [compareBaseline, setCompareBaseline] = useState<DocumentModel | null>(null);
  const [spellLocale, setSpellLocale] = useState<SpellLocale>('fr');
  const [syncKey, setSyncKey] = useState(0);
  const [promptReq, setPromptReq] = useState<PromptRequest | null>(null);

  const pageRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const selectionRangeRef = useRef<ParagraphSelectionRange | null>(null);
  const pendingCaretRef = useRef<{ blockIndex: number; edge: 'start' | 'end' } | null>(null);
  const pendingCellFocusRef = useRef<ActiveTableCell | null>(null);
  const selectedRef = useRef(selected);
  const dragDepthRef = useRef(0);
  const findId = useId();
  const lastExternal = useRef(doc);
  const historyRef = useRef(history);
  const spellSeqRef = useRef(0);
  const isMac = useMemo(() => isMacPlatform(), []);
  const mod = isMac ? '⌘' : 'Ctrl+';

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // Restore focus and caret/table cell after a contentEditable DOM resync.
  useEffect(() => {
    const pendingCell = pendingCellFocusRef.current;
    if (pendingCell !== null) {
      pendingCellFocusRef.current = null;
      focusTableCell(pageRef.current, pendingCell);
      return;
    }
    const pending = pendingCaretRef.current;
    if (pending === null) return;
    pendingCaretRef.current = null;
    placeCaretInBlock(pageRef.current, pending.blockIndex, pending.edge);
  }, [syncKey]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (themeMode === 'system') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', themeMode);
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }, [themeMode]);

  // Dismiss popovers & context menu on outside click or Escape.
  useEffect(() => {
    if (!templatesOpen && !recentsOpen && contextMenu === null) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.pf-dropdown, .pf-context-menu') === null) {
        setTemplatesOpen(false);
        setRecentsOpen(false);
        setContextMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTemplatesOpen(false);
        setRecentsOpen(false);
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu, recentsOpen, templatesOpen]);

  const cycleTheme = useCallback(() => {
    setThemeMode((prev) => (prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system'));
  }, []);

  const openFindBar = useCallback((focusReplace = false) => {
    setFindOpen(true);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const input = focusReplace ? replaceInputRef.current : findInputRef.current;
        input?.focus();
        input?.select();
      });
    }
  }, []);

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
      setActiveCell(null);
      setCompareBaseline(null);
      setSpellHint('');
      setSpellIssues([]);
      setContextMenu(null);
      setLiveDomStats(null);
      setMatchCount(0);
      setSyncKey((k) => k + 1);
    }
  }, [doc]);

  const preservePageFocusIfActive = useCallback(() => {
    if (
      pendingCaretRef.current === null &&
      pendingCellFocusRef.current === null &&
      typeof document !== 'undefined' &&
      pageRef.current !== null &&
      pageRef.current.contains(document.activeElement)
    ) {
      pendingCaretRef.current = { blockIndex: selectedRef.current, edge: 'end' };
    }
  }, []);

  const commit = useCallback(
    (next: DocumentModel, resyncDom = false) => {
      if (resyncDom) preservePageFocusIfActive();
      const updated = pushHistory(historyRef.current, next);
      historyRef.current = updated;
      lastExternal.current = updated.present;
      setHistory(updated);
      setLiveDomStats(null);
      if (resyncDom) setSyncKey((k) => k + 1);
      onChange(updated.present);
    },
    [onChange, preservePageFocusIfActive],
  );

  const present = history.present;

  // Debounced background as-you-type spellcheck.
  useEffect(() => {
    if (!autoSpell || spell === undefined) return;
    const plain = documentPlainText(present).trim();
    if (plain.length < 3) return;
    const timer = window.setTimeout(() => {
      const reqId = spellSeqRef.current + 1;
      spellSeqRef.current = reqId;
      void (async () => {
        try {
          const result = await spell.checkDocument(present, spellLocale);
          if (spellSeqRef.current !== reqId) return;
          setSpellIssues(result.spelling);
        } catch {
          // Background auto-spellcheck errors are non-blocking.
        }
      })();
    }, AUTO_SPELL_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [autoSpell, present, spell, spellLocale]);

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
    preservePageFocusIfActive();
    const next = undo(current);
    historyRef.current = next;
    lastExternal.current = next.present;
    setHistory(next);
    setSyncKey((k) => k + 1);
    onChange(next.present);
  }, [onChange, preservePageFocusIfActive]);

  const doRedo = useCallback(() => {
    const current = historyRef.current;
    if (!canRedo(current)) return;
    preservePageFocusIfActive();
    const next = redo(current);
    historyRef.current = next;
    lastExternal.current = next.present;
    setHistory(next);
    setSyncKey((k) => k + 1);
    onChange(next.present);
  }, [onChange, preservePageFocusIfActive]);

  const applyStyle = useCallback(
    (styleId: StyleId) => {
      commit(setParagraphStyle(flushDomEdits(), selected, styleId), true);
    },
    [commit, flushDomEdits, selected],
  );

  const applyAlign = useCallback(
    (align: Align) => {
      commit(setParagraphAlign(flushDomEdits(), selected, align));
    },
    [commit, flushDomEdits, selected],
  );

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

  const toggleList = useCallback(
    (type: 'bullet' | 'number') => {
      const cur = flushDomEdits();
      const block = cur.body[selected];
      if (block === undefined || block.type !== 'paragraph') return;
      const nextList = block.list?.type === type ? undefined : ({ type, level: 0 } as const);
      const nextBody = [...cur.body];
      nextBody[selected] = { ...block, list: nextList, pPrRawXml: undefined };
      commit({ ...cur, body: nextBody });
    },
    [commit, flushDomEdits, selected],
  );

  const increaseIndent = useCallback(() => {
    const cur = flushDomEdits();
    const block = cur.body[selected];
    if (block?.type !== 'paragraph') return;
    const indent = { ...(block.indent ?? {}), left: (block.indent?.left ?? 0) + 720 };
    const nextBody = [...cur.body];
    nextBody[selected] = { ...block, indent, pPrRawXml: undefined };
    commit({ ...cur, body: nextBody });
  }, [commit, flushDomEdits, selected]);

  const applyDoubleLineSpacing = useCallback(() => {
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
  }, [commit, flushDomEdits, selected]);

  const onFind = useCallback(() => {
    const cur = flushDomEdits();
    const matches = findInDocument(cur, findQuery, { caseSensitive: false });
    setMatchCount(matches.length);
    const first = matches[0];
    if (first !== undefined) setSelected(first.blockIndex);
  }, [findQuery, flushDomEdits]);

  const onReplaceAll = useCallback(() => {
    const cur = flushDomEdits();
    const result = replaceAllInDocument(cur, findQuery, replaceQuery, {
      caseSensitive: false,
    });
    if (result.count > 0) commit(result.document, true);
    setMatchCount(result.count);
  }, [commit, findQuery, flushDomEdits, replaceQuery]);

  const insertTable = useCallback(() => {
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
  }, [commit, flushDomEdits, selected]);

  const insertPageBreak = useCallback(() => {
    commit(insertBlock(flushDomEdits(), selected + 1, { type: 'pageBreak' }), true);
  }, [commit, flushDomEdits, selected]);

  const insertTocBlock = useCallback(() => {
    commit(updateAllFields(insertToc(flushDomEdits(), selected + 1, 3)), true);
  }, [commit, flushDomEdits, selected]);

  const insertLink = useCallback(() => {
    setPromptReq({
      title: 'URL du lien',
      defaultValue: 'https://',
      placeholder: 'https://exemple.fr',
      onSubmit: (href) => applyRunPatch({ link: href }),
    });
  }, [applyRunPatch]);

  const insertFootnotePrompt = useCallback(() => {
    setPromptReq({
      title: 'Note de bas de page',
      placeholder: 'Texte de la note…',
      onSubmit: (text) => commit(addFootnote(flushDomEdits(), text, selected).document, true),
    });
  }, [commit, flushDomEdits, selected]);

  const insertEndnotePrompt = useCallback(() => {
    setPromptReq({
      title: 'Note de fin',
      placeholder: 'Texte de la note de fin…',
      onSubmit: (text) => commit(addEndnote(flushDomEdits(), text, selected).document, true),
    });
  }, [commit, flushDomEdits, selected]);

  const insertCommentPrompt = useCallback(() => {
    setPromptReq({
      title: 'Nouveau commentaire',
      placeholder: 'Votre commentaire…',
      onSubmit: (text) => {
        const cur = flushDomEdits();
        commit(
          addComment(cur, {
            author: cur.meta.author ?? 'Auteur',
            text,
            startBlock: selected,
            endBlock: selected,
          }).document,
          true,
        );
        setShowReviews(true);
      },
    });
  }, [commit, flushDomEdits, selected]);

  const quickEquationPrompt = useCallback(() => {
    setPromptReq({
      title: 'Équation mathématique (OMML)',
      defaultValue: 'E = mc^2',
      placeholder: 'Ex: a/b, sqrt(x), E = mc^2',
      onSubmit: (linear) => commit(insertEquation(flushDomEdits(), selected + 1, linear), true),
    });
  }, [commit, flushDomEdits, selected]);

  const quickInsertChart = useCallback(() => {
    commit(
      insertChart(flushDomEdits(), selected + 1, {
        title: 'Synthèse',
        chartType: 'bar',
        categories: ['T1', 'T2', 'T3', 'T4'],
        series: [{ name: 'Valeurs', values: [14, 22, 18, 29] }],
      }),
      true,
    );
  }, [commit, flushDomEdits, selected]);

  const setColumnsCount = useCallback(
    (count: number, separator = false) => {
      commit(
        setColumns(flushDomEdits(), 0, {
          count,
          spaceTwips: 720,
          equalWidth: true,
          separator,
        }),
      );
    },
    [commit, flushDomEdits],
  );

  const setMarginsPreset = useCallback(
    (preset: 'normal' | 'narrow' | 'wide') => {
      const value = preset === 'narrow' ? 720 : preset === 'wide' ? 1800 : 1440;
      commit(
        setSectionPageSetup(flushDomEdits(), 0, {
          margins: { top: value, right: value, bottom: value, left: value },
        }),
      );
    },
    [commit, flushDomEdits],
  );

  const setWatermarkPrompt = useCallback(() => {
    setPromptReq({
      title: 'Texte du filigrane',
      defaultValue: present.sections[0]?.pageSetup.watermark?.text ?? 'CONFIDENTIEL',
      placeholder: 'Laisser vide ou saisir le texte…',
      onSubmit: (text) =>
        commit(
          setWatermark(flushDomEdits(), 0, {
            kind: 'text',
            text,
            opacity: 0.3,
            rotationDeg: -45,
            color: 'C0C0C0',
          }),
        ),
    });
  }, [commit, flushDomEdits, present.sections]);

  const togglePageBorder = useCallback(() => {
    const cur = flushDomEdits();
    const existing = cur.sections[0]?.pageSetup.pageBorders;
    if (existing !== undefined) {
      commit(setSectionPageSetup(cur, 0, { pageBorders: undefined }));
      return;
    }
    commit(
      setUniformPageBorder(cur, 0, {
        style: 'single',
        size: 16,
        color: '1A1F24',
        space: 24,
      }),
    );
  }, [commit, flushDomEdits]);

  const toggleHeaderFooterMode = useCallback(
    (mode: 'titlePage' | 'differentOddEven') => {
      const cur = ensureHeaderFooter(flushDomEdits(), 0);
      const sec = cur.sections[0];
      if (sec === undefined) return;
      commit(setHeaderFooterModes(cur, 0, { [mode]: !(sec[mode] === true) }));
    },
    [commit, flushDomEdits],
  );

  const toggleOrientation = useCallback(() => {
    if (onToggleOrientation !== undefined) {
      onToggleOrientation();
      return;
    }
    const cur = flushDomEdits();
    const current = cur.sections[0]?.pageSetup.orientation ?? 'portrait';
    commit(setOrientation(cur, 0, current === 'portrait' ? 'landscape' : 'portrait'));
  }, [commit, flushDomEdits, onToggleOrientation]);

  const insertCaptionPrompt = useCallback(() => {
    setPromptReq({
      title: 'Texte de la légende (Figure)',
      defaultValue: 'Illustration',
      onSubmit: (text) => commit(insertCaption(flushDomEdits(), selected + 1, 'Figure', text), true),
    });
  }, [commit, flushDomEdits, selected]);

  const insertCrossRefPrompt = useCallback(() => {
    const cur = flushDomEdits();
    const firstBm = cur.body.find((b) => b.type === 'paragraph' && b.bookmark !== undefined);
    const defaultTarget =
      firstBm?.type === 'paragraph' && firstBm.bookmark !== undefined ? firstBm.bookmark : '_Toc1';
    setPromptReq({
      title: 'Signet cible du renvoi',
      defaultValue: defaultTarget,
      onSubmit: (target) =>
        commit(
          updateAllFields(
            insertCrossRef(flushDomEdits(), selected + 1, {
              target,
              kind: 'bookmark',
              display: 'text',
            }),
          ),
          true,
        ),
    });
  }, [commit, flushDomEdits, selected]);

  const addIndexTermPrompt = useCallback(() => {
    setPromptReq({
      title: 'Terme à indexer',
      placeholder: 'Mot-clé…',
      onSubmit: (term) => commit(addIndexMark(flushDomEdits(), { term, blockIndex: selected })),
    });
  }, [commit, flushDomEdits, selected]);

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
      setContextMenu(null);
    },
    [commit, flushDomEdits],
  );

  const addWordToUserDict = useCallback(
    (word: string) => {
      setContextMenu(null);
      void (async () => {
        try {
          await spell?.addUserWord?.(word, spellLocale);
          setSpellIssues((prev) =>
            prev.filter((item) => item.word.toLowerCase() !== word.toLowerCase()),
          );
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
    (
      blockIndex: number,
      action: 'addRow' | 'delRow' | 'addCol' | 'delCol' | 'mergeRight' | 'splitCell',
    ) => {
      const cur = flushDomEdits();
      const tbl = cur.body[blockIndex];
      if (tbl?.type !== 'table') return;
      const cellTarget =
        activeCell !== null && activeCell.blockIndex === blockIndex
          ? activeCell
          : { blockIndex, rowIndex: 0, cellIndex: 0 };
      const next =
        action === 'addRow'
          ? addTableRow(cur, blockIndex)
          : action === 'delRow'
            ? removeTableRow(cur, blockIndex, tbl.rows.length - 1)
            : action === 'addCol'
              ? addTableColumn(cur, blockIndex)
              : action === 'delCol'
                ? removeTableColumn(cur, blockIndex, (tbl.rows[0]?.cells.length ?? 1) - 1)
                : action === 'mergeRight'
                  ? mergeTableCellsRight(cur, blockIndex, cellTarget.rowIndex, cellTarget.cellIndex)
                  : splitTableCell(cur, blockIndex, cellTarget.rowIndex, cellTarget.cellIndex);
      if (next !== cur) commit(next, true);
    },
    [activeCell, commit, flushDomEdits],
  );

  const onCellShading = useCallback(
    (blockIndex: number, rowIndex: number, cellIndex: number, hex: string | undefined) => {
      const cur = flushDomEdits();
      const next = setTableCellShading(cur, blockIndex, rowIndex, cellIndex, hex);
      if (next !== cur) commit(next, true);
    },
    [commit, flushDomEdits],
  );

  const onTableTab = useCallback(
    (blockIndex: number, rowIndex: number, cellIndex: number, backwards: boolean) => {
      const cur = historyRef.current.present;
      const tbl = cur.body[blockIndex];
      if (tbl?.type !== 'table') return;
      const row = tbl.rows[rowIndex];
      if (row === undefined) return;
      if (backwards) {
        if (cellIndex > 0) {
          const target = { blockIndex, rowIndex, cellIndex: cellIndex - 1 };
          setActiveCell(target);
          focusTableCell(pageRef.current, target);
        } else if (rowIndex > 0) {
          const prevRow = tbl.rows[rowIndex - 1]!;
          const target = {
            blockIndex,
            rowIndex: rowIndex - 1,
            cellIndex: Math.max(0, prevRow.cells.length - 1),
          };
          setActiveCell(target);
          focusTableCell(pageRef.current, target);
        }
        return;
      }
      if (cellIndex + 1 < row.cells.length) {
        const target = { blockIndex, rowIndex, cellIndex: cellIndex + 1 };
        setActiveCell(target);
        focusTableCell(pageRef.current, target);
      } else if (rowIndex + 1 < tbl.rows.length) {
        const target = { blockIndex, rowIndex: rowIndex + 1, cellIndex: 0 };
        setActiveCell(target);
        focusTableCell(pageRef.current, target);
      } else {
        const target = { blockIndex, rowIndex: tbl.rows.length, cellIndex: 0 };
        pendingCellFocusRef.current = target;
        setActiveCell(target);
        commit(addTableRow(cur, blockIndex), true);
      }
    },
    [commit],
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
      commit(
        resizeDrawing(cur, blockIndex, Math.round(w * scaleDelta), Math.round(h * scaleDelta)),
        true,
      );
    },
    [commit, flushDomEdits],
  );

  const onDrawingSetSize = useCallback(
    (blockIndex: number, widthPx: number, heightPx: number) => {
      const cur = flushDomEdits();
      commit(
        resizeDrawing(cur, blockIndex, Math.max(24, Math.round(widthPx)), Math.max(24, Math.round(heightPx))),
        true,
      );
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

  const onSelectHeading = useCallback((blockIndex: number) => {
    setSelected(blockIndex);
    const el = pageRef.current?.querySelector<HTMLElement>(
      `[data-index="${String(blockIndex)}"]`,
    );
    el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, []);

  const handleTemplateSelect = useCallback(
    (templateId: DocumentTemplateId) => {
      setTemplatesOpen(false);
      if (onCreateFromTemplate !== undefined) {
        onCreateFromTemplate(templateId);
        return;
      }
      commit(createDocumentFromTemplate(templateId), true);
      setSelected(0);
    },
    [commit, onCreateFromTemplate],
  );

  const handlePageContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      const target = e.target instanceof Element ? e.target : null;
      const markEl = target?.closest('mark.pf-misspelled');
      if (markEl === null || markEl === undefined) {
        setContextMenu(null);
        return;
      }
      const word = (markEl.textContent ?? '').trim();
      if (word === '') return;
      e.preventDefault();
      const issue = spellIssues.find((s) => s.word.toLowerCase() === word.toLowerCase());
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        word,
        suggestions: issue?.suggestions.slice(0, 5) ?? [],
      });
    },
    [spellIssues],
  );

  const handleShellDragEnter = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      if (onDropFile === undefined) return;
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragOver(true);
    },
    [onDropFile],
  );

  const handleShellDragOver = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      if (onDropFile === undefined) return;
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    [onDropFile],
  );

  const handleShellDragLeave = useCallback(() => {
    if (onDropFile === undefined) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  }, [onDropFile]);

  const handleShellDrop = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      if (onDropFile === undefined) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file === undefined) return;
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!SUPPORTED_DROP_EXTS.has(ext)) return;
      void file.arrayBuffer().then((buf) => {
        onDropFile({ name: file.name, bytes: new Uint8Array(buf) });
      });
    },
    [onDropFile],
  );

  useEffect(() => {
    if (onRegisterActions === undefined) return;
    onRegisterActions({
      flush: flushDomEdits,
      undo: doUndo,
      redo: doRedo,
      openFind: openFindBar,
      toggleNavigation: () => setShowNav((v) => !v),
      toggleReviews: () => setShowReviews((v) => !v),
      toggleTools: () => setShowTools((v) => !v),
      runSpellCheck: () => checkSpelling(),
      openCommandPalette: () => setPaletteOpen(true),
      openShortcuts: () => setShortcutsOpen(true),
    });
    return () => onRegisterActions(null);
  }, [onRegisterActions, flushDomEdits, doUndo, doRedo, openFindBar, checkSpelling]);

  const selectedBlock = present.body[selected];
  const selectedParagraph = selectedBlock?.type === 'paragraph' ? selectedBlock : undefined;

  // Global keyboard shortcuts (works inside Electron and standalone webview).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'F7') {
        e.preventDefault();
        checkSpelling();
        return;
      }
      if (e.key === 'Escape' && findOpen && !paletteOpen && !shortcutsOpen && promptReq === null) {
        e.preventDefault();
        setFindOpen(false);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (e.shiftKey && key === 'p') {
        e.preventDefault();
        setShortcutsOpen(false);
        setPaletteOpen((open) => !open);
        return;
      }
      if (!e.shiftKey && !e.altKey && (key === '/' || e.code === 'Slash')) {
        e.preventDefault();
        setPaletteOpen(false);
        setShortcutsOpen((open) => !open);
        return;
      }
      if (!e.shiftKey && !e.altKey && key === 'f') {
        e.preventDefault();
        openFindBar(false);
        return;
      }
      if (!e.shiftKey && !e.altKey && key === 'h') {
        e.preventDefault();
        openFindBar(true);
        return;
      }
      if (e.shiftKey && !e.altKey && key === 'n') {
        e.preventDefault();
        setShowNav((v) => !v);
        return;
      }
      if (e.altKey && !e.shiftKey && key === 'm') {
        e.preventDefault();
        setShowReviews((v) => !v);
        return;
      }
      if (e.shiftKey && !e.altKey && key === 'o') {
        e.preventDefault();
        setShowTools((v) => !v);
        return;
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [checkSpelling, findOpen, openFindBar, paletteOpen, promptReq, shortcutsOpen]);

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
      if (key === 'y' && !e.shiftKey) {
        e.preventDefault();
        doRedo();
        return;
      }
      if (!e.shiftKey && !e.altKey && key === 'b' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ bold: !(selectedParagraph?.runs[0]?.bold === true) });
        return;
      }
      if (!e.shiftKey && !e.altKey && key === 'i' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ italic: !(selectedParagraph?.runs[0]?.italic === true) });
        return;
      }
      if (!e.shiftKey && !e.altKey && key === 'u' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ underline: !(selectedParagraph?.runs[0]?.underline === true) });
        return;
      }
      if (e.shiftKey && !e.altKey && key === 'x' && !inSubEditor) {
        e.preventDefault();
        applyRunPatch({ strike: !(selectedParagraph?.runs[0]?.strike === true) });
        return;
      }
      if (!e.shiftKey && !e.altKey && key === 'k' && !inSubEditor) {
        e.preventDefault();
        insertLink();
        return;
      }
      if (e.altKey && !e.shiftKey && !inSubEditor) {
        if (e.code === 'Digit0' || key === '0') {
          e.preventDefault();
          applyStyle('Normal');
          return;
        }
        if (e.code === 'Digit1' || key === '1') {
          e.preventDefault();
          applyStyle('Heading1');
          return;
        }
        if (e.code === 'Digit2' || key === '2') {
          e.preventDefault();
          applyStyle('Heading2');
          return;
        }
        if (e.code === 'Digit3' || key === '3') {
          e.preventDefault();
          applyStyle('Heading3');
          return;
        }
      }
      if (e.shiftKey && !e.altKey && !inSubEditor) {
        if (key === 'l') {
          e.preventDefault();
          applyAlign('left');
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          applyAlign('center');
          return;
        }
        if (key === 'r') {
          e.preventDefault();
          applyAlign('right');
          return;
        }
        if (key === 'j') {
          e.preventDefault();
          applyAlign('justify');
          return;
        }
        if (e.code === 'Digit7' || key === '7') {
          e.preventDefault();
          toggleList('number');
          return;
        }
        if (e.code === 'Digit8' || key === '8') {
          e.preventDefault();
          toggleList('bullet');
          return;
        }
        if (key === 't') {
          e.preventDefault();
          insertTable();
          return;
        }
      }
      if (e.key === 'Enter' && !e.shiftKey && !inSubEditor) {
        e.preventDefault();
        insertPageBreak();
        return;
      }
      if (key === 'f') {
        e.preventDefault();
        openFindBar(false);
        return;
      }
      if (key === 'h') {
        e.preventDefault();
        openFindBar(true);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !inSubEditor) {
      e.preventDefault();
      const cur = flushDomEdits();
      const nextIndex = selected + 1;
      const nextDoc = insertBlock(cur, nextIndex, emptyParagraph());
      pendingCaretRef.current = { blockIndex: nextIndex, edge: 'start' };
      commit(nextDoc, true);
      setSelected(nextIndex);
      return;
    }
    if (e.key === 'Backspace' && !inSubEditor && selected > 0) {
      const cur = flushDomEdits();
      const block = cur.body[selected];
      const text = block?.type === 'paragraph' ? block.runs.map((r) => r.text).join('') : null;
      if (text === '' && cur.body.length > 1) {
        e.preventDefault();
        const prevIndex = selected - 1;
        const nextBody = cur.body.filter((_b, idx) => idx !== selected);
        pendingCaretRef.current = { blockIndex: prevIndex, edge: 'end' };
        commit({ ...cur, body: nextBody }, true);
        setSelected(prevIndex);
      }
    }
  };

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
    onDirty?.();
  }, [onDirty]);

  const misspelledSet = useMemo(
    () => new Set(spellIssues.map((s) => s.word.toLowerCase())),
    [spellIssues],
  );

  const section0 = present.sections[0];
  const pageSetup = section0?.pageSetup;
  const watermark =
    pageSetup?.watermark?.kind === 'text' && (pageSetup.watermark.text ?? '').trim() !== ''
      ? pageSetup.watermark
      : undefined;
  const isLandscape = pageSetup?.orientation === 'landscape';
  const pageBorderTop = pageSetup?.pageBorders?.top;
  const pageBorderCss =
    pageBorderTop !== undefined && pageBorderTop.style !== 'none'
      ? `1px ${pageBorderTop.style === 'dashed' ? 'dashed' : pageBorderTop.style === 'dotted' ? 'dotted' : pageBorderTop.style === 'double' ? 'double' : 'solid'} #${normalizeHexColor(pageBorderTop.color, '1a1f24')}`
      : undefined;

  const padStyle: CSSProperties = {
    ['--pf-pad-top' as string]: `${String((pageSetup?.margins.top ?? 1440) / 15)}px`,
    ['--pf-pad-right' as string]: `${String((pageSetup?.margins.right ?? 1440) / 15)}px`,
    ['--pf-pad-bottom' as string]: `${String((pageSetup?.margins.bottom ?? 1440) / 15)}px`,
    ['--pf-pad-left' as string]: `${String((pageSetup?.margins.left ?? 1440) / 15)}px`,
    width: isLandscape ? 'min(1056px, 100%)' : undefined,
    minHeight: isLandscape ? '816px' : undefined,
    outline: pageBorderCss,
    outlineOffset: pageBorderCss !== undefined ? '-24px' : undefined,
    transform: `scale(${String(zoom)})`,
  };

  const colCount = pageSetup?.columns?.count ?? 1;
  const bodyColumnsStyle: CSSProperties | undefined =
    colCount > 1
      ? {
          columnCount: colCount,
          columnGap: `${String((pageSetup?.columns?.spaceTwips ?? 720) / 15)}px`,
          columnRule: pageSetup?.columns?.separator === true ? '1px solid #d5cfc4' : undefined,
        }
      : undefined;

  const currentColor = normalizeHexColor(selectedParagraph?.runs[0]?.color);
  const altKey = isMac ? '⌥' : 'Alt+';
  const shiftKey = isMac ? '⇧' : 'Maj+';

  const shortcutGroups = useMemo<readonly ShortcutGroup[]>(
    () => [
      {
        title: 'Document',
        items: [
          { label: 'Nouveau document', keys: `${mod}N` },
          { label: 'Ouvrir…', keys: `${mod}O` },
          { label: 'Enregistrer', keys: `${mod}S` },
          { label: 'Enregistrer sous…', keys: `${mod}${shiftKey}S` },
          { label: 'Exporter en PDF…', keys: `${mod}${altKey}P` },
          { label: 'Imprimer…', keys: `${mod}P` },
        ],
      },
      {
        title: 'Mise en forme',
        items: [
          { label: 'Gras / Italique / Souligné', keys: `${mod}B / I / U` },
          { label: 'Barré', keys: `${mod}${shiftKey}X` },
          { label: 'Styles Normal / Titre 1–3', keys: `${mod}${altKey}0–3` },
          { label: 'Aligner G / C / D / J', keys: `${mod}${shiftKey}L / E / R / J` },
          { label: 'Listes (puces / numéros)', keys: `${mod}${shiftKey}8 / 7` },
          { label: 'Insérer un lien', keys: `${mod}K` },
        ],
      },
      {
        title: 'Insertion & Édition',
        items: [
          { label: 'Annuler / Rétablir', keys: `${mod}Z / ${mod}${shiftKey}Z` },
          { label: 'Rechercher', keys: `${mod}F` },
          { label: 'Rechercher et remplacer', keys: `${mod}H` },
          { label: 'Insérer un tableau', keys: `${mod}${shiftKey}T` },
          { label: 'Cellule suivante / précédente', keys: 'Tab / ⇧Tab' },
          { label: 'Insérer un saut de page', keys: `${mod}↵` },
          { label: 'Vérifier l’orthographe', keys: 'F7' },
        ],
      },
      {
        title: 'Navigation & Interface',
        items: [
          { label: 'Palette de commandes', keys: `${mod}${shiftKey}P` },
          { label: 'Afficher les raccourcis', keys: `${mod}/` },
          { label: 'Volet Navigation (Plan)', keys: `${mod}${shiftKey}N` },
          { label: 'Volet Révisions', keys: `${mod}${altKey}M` },
          { label: 'Volet Outils avancés', keys: `${mod}${shiftKey}O` },
          { label: 'Zoom avant / arrière / 100 %', keys: `${mod}+ / - / 0` },
        ],
      },
    ],
    [altKey, mod, shiftKey],
  );

  const paletteCommands = useMemo<readonly PaletteCommand[]>(() => {
    const items: PaletteCommand[] = [];
    if (onNew !== undefined) {
      items.push({ id: 'new', category: 'Fichier', label: 'Nouveau document', shortcut: `${mod}N`, run: onNew });
    }
    for (const tpl of DOCUMENT_TEMPLATES) {
      if (tpl.id === 'blank') continue;
      items.push({
        id: `tpl-${tpl.id}`,
        category: 'Modèles',
        label: `Nouveau : ${tpl.label}`,
        run: () => handleTemplateSelect(tpl.id),
      });
    }
    if (onOpen !== undefined) {
      items.push({ id: 'open', category: 'Fichier', label: 'Ouvrir un document…', shortcut: `${mod}O`, run: onOpen });
    }
    if (onSave !== undefined) {
      items.push({ id: 'save', category: 'Fichier', label: 'Enregistrer', shortcut: `${mod}S`, run: onSave });
    }
    if (onSaveAs !== undefined) {
      items.push({
        id: 'save-as',
        category: 'Fichier',
        label: 'Enregistrer sous…',
        shortcut: `${mod}${shiftKey}S`,
        run: onSaveAs,
      });
    }
    if (onExportPdf !== undefined) {
      items.push({
        id: 'pdf',
        category: 'Fichier',
        label: 'Exporter en PDF…',
        shortcut: `${mod}${altKey}P`,
        run: onExportPdf,
      });
    }
    if (onPrint !== undefined) {
      items.push({ id: 'print', category: 'Fichier', label: 'Imprimer…', shortcut: `${mod}P`, run: onPrint });
    }
    items.push(
      { id: 'undo', category: 'Édition', label: 'Annuler', shortcut: `${mod}Z`, run: doUndo },
      { id: 'redo', category: 'Édition', label: 'Rétablir', shortcut: `${mod}${shiftKey}Z`, run: doRedo },
      { id: 'find', category: 'Édition', label: 'Rechercher dans le document', shortcut: `${mod}F`, run: () => openFindBar(false) },
      {
        id: 'replace',
        category: 'Édition',
        label: 'Rechercher et remplacer',
        shortcut: `${mod}H`,
        run: () => openFindBar(true),
      },
      {
        id: 'bold',
        category: 'Format',
        label: 'Basculer le gras',
        shortcut: `${mod}B`,
        run: () => applyRunPatch({ bold: !(selectedParagraph?.runs[0]?.bold === true) }),
      },
      {
        id: 'italic',
        category: 'Format',
        label: 'Basculer l’italique',
        shortcut: `${mod}I`,
        run: () => applyRunPatch({ italic: !(selectedParagraph?.runs[0]?.italic === true) }),
      },
      {
        id: 'underline',
        category: 'Format',
        label: 'Basculer le souligné',
        shortcut: `${mod}U`,
        run: () => applyRunPatch({ underline: !(selectedParagraph?.runs[0]?.underline === true) }),
      },
      {
        id: 'strike',
        category: 'Format',
        label: 'Basculer le texte barré',
        shortcut: `${mod}${shiftKey}X`,
        run: () => applyRunPatch({ strike: !(selectedParagraph?.runs[0]?.strike === true) }),
      },
      { id: 'style-normal', category: 'Style', label: 'Appliquer le style Normal', shortcut: `${mod}${altKey}0`, run: () => applyStyle('Normal') },
      { id: 'style-h1', category: 'Style', label: 'Appliquer Titre 1', shortcut: `${mod}${altKey}1`, run: () => applyStyle('Heading1') },
      { id: 'style-h2', category: 'Style', label: 'Appliquer Titre 2', shortcut: `${mod}${altKey}2`, run: () => applyStyle('Heading2') },
      { id: 'style-h3', category: 'Style', label: 'Appliquer Titre 3', shortcut: `${mod}${altKey}3`, run: () => applyStyle('Heading3') },
      { id: 'align-l', category: 'Alignement', label: 'Aligner à gauche', shortcut: `${mod}${shiftKey}L`, run: () => applyAlign('left') },
      { id: 'align-c', category: 'Alignement', label: 'Centrer le paragraphe', shortcut: `${mod}${shiftKey}E`, run: () => applyAlign('center') },
      { id: 'align-r', category: 'Alignement', label: 'Aligner à droite', shortcut: `${mod}${shiftKey}R`, run: () => applyAlign('right') },
      { id: 'align-j', category: 'Alignement', label: 'Justifier le paragraphe', shortcut: `${mod}${shiftKey}J`, run: () => applyAlign('justify') },
      { id: 'list-b', category: 'Paragraphe', label: 'Liste à puces', shortcut: `${mod}${shiftKey}8`, run: () => toggleList('bullet') },
      { id: 'list-n', category: 'Paragraphe', label: 'Liste numérotée', shortcut: `${mod}${shiftKey}7`, run: () => toggleList('number') },
      { id: 'table', category: 'Insertion', label: 'Insérer un tableau 2×2', shortcut: `${mod}${shiftKey}T`, run: insertTable },
      { id: 'link', category: 'Insertion', label: 'Insérer un lien hypertexte', shortcut: `${mod}K`, run: insertLink },
      { id: 'pagebreak', category: 'Insertion', label: 'Insérer un saut de page', shortcut: `${mod}↵`, run: insertPageBreak },
      { id: 'toc', category: 'Insertion', label: 'Insérer une table des matières', run: insertTocBlock },
      { id: 'image', category: 'Insertion', label: 'Insérer une image…', run: () => imageInputRef.current?.click() },
      {
        id: 'shape',
        category: 'Insertion',
        label: 'Insérer une forme',
        run: () => commit(insertShape(flushDomEdits(), { at: selected + 1 }), true),
      },
      {
        id: 'textbox',
        category: 'Insertion',
        label: 'Insérer une zone de texte',
        run: () => commit(insertTextBox(flushDomEdits(), { at: selected + 1, text: 'Zone' }), true),
      },
      {
        id: 'header',
        category: 'Insertion',
        label: 'Créer en-tête et pied de page',
        run: () => commit(ensureHeaderFooter(flushDomEdits())),
      },
      { id: 'footnote', category: 'Références', label: 'Insérer une note de bas de page', run: insertFootnotePrompt },
      { id: 'equation', category: 'Insertion', label: 'Insérer une équation', run: quickEquationPrompt },
      { id: 'chart', category: 'Insertion', label: 'Insérer un graphique', run: quickInsertChart },
      { id: 'spell', category: 'Révision', label: 'Vérifier l’orthographe et la grammaire', shortcut: 'F7', run: () => checkSpelling() },
      { id: 'nav', category: 'Affichage', label: 'Basculer le volet Navigation (Plan)', shortcut: `${mod}${shiftKey}N`, run: () => setShowNav((v) => !v) },
      { id: 'reviews', category: 'Affichage', label: 'Basculer le volet Révisions', shortcut: `${mod}${altKey}M`, run: () => setShowReviews((v) => !v) },
      { id: 'tools', category: 'Affichage', label: 'Basculer le volet Outils avancés', shortcut: `${mod}${shiftKey}O`, run: () => setShowTools((v) => !v) },
      { id: 'orientation', category: 'Mise en page', label: 'Basculer l’orientation portrait / paysage', run: toggleOrientation },
      { id: 'cols-2', category: 'Mise en page', label: 'Passer en 2 colonnes', run: () => setColumnsCount(2, true) },
      { id: 'cols-1', category: 'Mise en page', label: 'Revenir à 1 colonne', run: () => setColumnsCount(1, false) },
      {
        id: 'theme',
        category: 'Affichage',
        label: 'Changer de thème (Système / Clair / Sombre)',
        keywords: 'dark light mode theme clair sombre apparence',
        run: cycleTheme,
      },
      { id: 'shortcuts', category: 'Aide', label: 'Afficher tous les raccourcis clavier', shortcut: `${mod}/`, run: () => setShortcutsOpen(true) },
    );
    if (onZoomChange !== undefined) {
      items.push(
        {
          id: 'zoom-in',
          category: 'Affichage',
          label: 'Zoom avant',
          shortcut: `${mod}+`,
          run: () => onZoomChange(Math.min(2, Number((zoom + 0.1).toFixed(2)))),
        },
        {
          id: 'zoom-out',
          category: 'Affichage',
          label: 'Zoom arrière',
          shortcut: `${mod}-`,
          run: () => onZoomChange(Math.max(0.5, Number((zoom - 0.1).toFixed(2)))),
        },
        {
          id: 'zoom-reset',
          category: 'Affichage',
          label: 'Réinitialiser le zoom à 100 %',
          shortcut: `${mod}0`,
          run: () => onZoomChange(1),
        },
      );
    }
    return items;
  }, [
    altKey,
    applyAlign,
    applyRunPatch,
    applyStyle,
    checkSpelling,
    commit,
    cycleTheme,
    doRedo,
    doUndo,
    flushDomEdits,
    handleTemplateSelect,
    insertFootnotePrompt,
    insertLink,
    insertPageBreak,
    insertTable,
    insertTocBlock,
    mod,
    onExportPdf,
    onNew,
    onOpen,
    onPrint,
    onSave,
    onSaveAs,
    onZoomChange,
    openFindBar,
    quickEquationPrompt,
    quickInsertChart,
    selected,
    selectedParagraph?.runs,
    setColumnsCount,
    shiftKey,
    toggleList,
    toggleOrientation,
    zoom,
  ]);

  const themeLabel =
    themeMode === 'dark' ? 'Thème : Sombre' : themeMode === 'light' ? 'Thème : Clair' : 'Thème : Système';

  const activeStyleLabel =
    styleOptions.find((opt) => opt.id === (selectedParagraph?.styleId ?? 'Normal'))?.label ?? 'Normal';

  return (
    <div
      className="pf-shell"
      data-theme={themeMode === 'system' ? undefined : themeMode}
      onDragEnter={handleShellDragEnter}
      onDragOver={handleShellDragOver}
      onDragLeave={handleShellDragLeave}
      onDrop={handleShellDrop}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
        style={{ display: 'none' }}
        onChange={onImageFilePicked}
        aria-hidden="true"
      />

      <header className="pf-app-header">
        <div className="pf-identity">
          <span className="pf-logo" aria-hidden="true">
            PF
          </span>
          <span className="pf-document">
            <span className="pf-document-name">{fileName ?? 'Sans titre'}</span>
            {dirty === true ? (
              <span className="pf-dirty" title="Modifications non enregistrées" />
            ) : null}
          </span>
        </div>
        <nav className="pf-app-actions" aria-label="Actions du document">
          <div className="pf-action-group">
            {onNew !== undefined ? (
              <button
                type="button"
                className="pf-header-btn"
                onClick={onNew}
                title={`Nouveau document (${mod}N)`}
              >
                <IconFilePlus />
                <span>Nouveau</span>
              </button>
            ) : null}
            <div className="pf-dropdown">
              <button
                type="button"
                className={`pf-header-btn${templatesOpen ? ' active' : ''}`}
                aria-expanded={templatesOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setRecentsOpen(false);
                  setTemplatesOpen((v) => !v);
                }}
                title="Créer depuis un modèle"
              >
                <IconTemplate />
                <span>Modèles</span>
              </button>
              {templatesOpen ? (
                <div className="pf-dropdown-menu" role="menu" aria-label="Modèles de document">
                  {DOCUMENT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      role="menuitem"
                      className="pf-dropdown-item"
                      onClick={() => handleTemplateSelect(tpl.id)}
                    >
                      <strong>{tpl.label}</strong>
                      <span>{tpl.description}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {onOpen !== undefined ? (
              <button
                type="button"
                className="pf-header-btn"
                onClick={onOpen}
                title={`Ouvrir (${mod}O)`}
              >
                <IconFolderOpen />
                <span>Ouvrir</span>
              </button>
            ) : null}
            {recentFiles !== undefined && recentFiles.length > 0 && onOpenRecent !== undefined ? (
              <div className="pf-dropdown">
                <button
                  type="button"
                  className={`pf-header-btn${recentsOpen ? ' active' : ''}`}
                  aria-expanded={recentsOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    setTemplatesOpen(false);
                    setRecentsOpen((v) => !v);
                  }}
                  title="Documents récents"
                >
                  <IconRecent />
                  <span>Récents</span>
                </button>
                {recentsOpen ? (
                  <div className="pf-dropdown-menu" role="menu" aria-label="Documents récents">
                    {recentFiles.map((filePath) => (
                      <button
                        key={filePath}
                        type="button"
                        role="menuitem"
                        className="pf-dropdown-item"
                        title={filePath}
                        onClick={() => {
                          setRecentsOpen(false);
                          onOpenRecent(filePath);
                        }}
                      >
                        <strong>{baseNameOf(filePath)}</strong>
                        <span>{filePath}</span>
                      </button>
                    ))}
                    {onClearRecentFiles !== undefined ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="pf-dropdown-item pf-dropdown-danger"
                        onClick={() => {
                          setRecentsOpen(false);
                          onClearRecentFiles();
                        }}
                      >
                        <strong>Effacer la liste</strong>
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {onSave !== undefined ? (
              <button
                type="button"
                className="pf-header-btn pf-btn-primary"
                onClick={onSave}
                title={`Enregistrer (${mod}S)`}
              >
                <IconSave />
                <span>Enregistrer</span>
              </button>
            ) : null}
            {onExportPdf !== undefined ? (
              <button
                type="button"
                className="pf-header-btn"
                onClick={onExportPdf}
                title={`Exporter en PDF (${mod}${altKey}P)`}
              >
                <IconPdf />
                <span>PDF</span>
              </button>
            ) : null}
            {onPrint !== undefined ? (
              <button
                type="button"
                className="pf-header-btn pf-icon-only"
                onClick={onPrint}
                aria-label="Imprimer"
                title={`Imprimer (${mod}P)`}
              >
                <IconPrint />
              </button>
            ) : null}
          </div>
          <div className="pf-action-group">
            <button
              type="button"
              className={`pf-header-btn pf-icon-only${findOpen ? ' active' : ''}`}
              onClick={() => (findOpen ? setFindOpen(false) : openFindBar(false))}
              aria-label="Rechercher et remplacer"
              title={`Rechercher (${mod}F) · Remplacer (${mod}H)`}
            >
              <IconSearch />
            </button>
            <button
              type="button"
              className="pf-palette-trigger"
              onClick={() => setPaletteOpen(true)}
              title={`Ouvrir la palette de commandes (${mod}${shiftKey}P)`}
            >
              <IconCommand size={13} />
              <span>Commandes</span>
              <kbd className="pf-kbd">{`${mod}${shiftKey}P`}</kbd>
            </button>
            <button
              type="button"
              className="pf-header-btn pf-icon-only"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Raccourcis clavier"
              title={`Raccourcis clavier (${mod}/)`}
            >
              <IconKeyboard />
            </button>
            <button
              type="button"
              className="pf-header-btn pf-icon-only"
              onClick={cycleTheme}
              aria-label={themeLabel}
              title={`${themeLabel} — cliquer pour changer`}
            >
              {themeMode === 'dark' ? (
                <IconMoon />
              ) : themeMode === 'light' ? (
                <IconSun />
              ) : (
                <IconContrast />
              )}
            </button>
          </div>
        </nav>
      </header>

      <Ribbon
        activeTab={activeTab}
        onTabChange={setActiveTab}
        mod={mod}
        altKey={altKey}
        shiftKey={shiftKey}
        canUndo={canUndo(history)}
        canRedo={canRedo(history)}
        onUndo={doUndo}
        onRedo={doRedo}
        selectedParagraph={selectedParagraph}
        styleOptions={styleOptions}
        currentColor={currentColor}
        onApplyStyle={applyStyle}
        onApplyRunPatch={applyRunPatch}
        onApplyAlign={applyAlign}
        onToggleList={toggleList}
        onIncreaseIndent={increaseIndent}
        onDoubleLineSpacing={applyDoubleLineSpacing}
        onInsertTable={insertTable}
        onInsertLink={insertLink}
        onInsertPageBreak={insertPageBreak}
        onInsertToc={insertTocBlock}
        onPickImage={() => imageInputRef.current?.click()}
        onInsertShape={() => commit(insertShape(flushDomEdits(), { at: selected + 1 }), true)}
        onInsertTextBox={() =>
          commit(insertTextBox(flushDomEdits(), { at: selected + 1, text: 'Zone' }), true)
        }
        onEnsureHeaderFooter={() => commit(ensureHeaderFooter(flushDomEdits()))}
        onInsertFootnote={insertFootnotePrompt}
        onInsertEndnote={insertEndnotePrompt}
        onQuickEquation={quickEquationPrompt}
        onQuickChart={quickInsertChart}
        section0={section0}
        onToggleOrientation={toggleOrientation}
        onSetColumns={setColumnsCount}
        onSetMarginsPreset={setMarginsPreset}
        onSetWatermarkPrompt={setWatermarkPrompt}
        onTogglePageBorder={togglePageBorder}
        onAddSectionBreak={() => commit(addSection(flushDomEdits()), true)}
        onToggleHeaderFooterMode={toggleHeaderFooterMode}
        onUpdateAllFields={() => commit(updateAllFields(flushDomEdits()), true)}
        onInsertCaption={insertCaptionPrompt}
        onInsertCrossRef={insertCrossRefPrompt}
        onAddIndexTerm={addIndexTermPrompt}
        onInsertIndex={() => commit(updateAllFields(insertIndex(flushDomEdits(), selected + 1)), true)}
        spellLocale={spellLocale}
        onSpellLocaleChange={setSpellLocale}
        autoSpell={autoSpell}
        onToggleAutoSpell={() => setAutoSpell((v) => !v)}
        onCheckSpelling={() => checkSpelling()}
        trackChanges={present.trackChanges === true}
        onToggleTrackChanges={() => {
          const cur = flushDomEdits();
          commit({ ...cur, trackChanges: !(cur.trackChanges === true) });
        }}
        onAddComment={insertCommentPrompt}
        onAcceptAllRevisions={() => commit(acceptAllRevisions(flushDomEdits()), true)}
        onRejectAllRevisions={() => commit(rejectAllRevisions(flushDomEdits()), true)}
        showNav={showNav}
        onToggleNav={() => setShowNav((v) => !v)}
        showReviews={showReviews}
        onToggleReviews={() => setShowReviews((v) => !v)}
        showTools={showTools}
        onToggleTools={() => setShowTools((v) => !v)}
        zoom={zoom}
        onZoomChange={onZoomChange}
        themeLabel={themeLabel}
        onCycleTheme={cycleTheme}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {findOpen ? (
        <div className="pf-find-bar" role="search" aria-label="Rechercher et remplacer">
          <IconSearch size={14} />
          <label className="pf-sr-only" htmlFor={findId}>
            Rechercher
          </label>
          <input
            ref={findInputRef}
            id={findId}
            type="text"
            placeholder="Rechercher dans le document…"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onFind();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
              }
            }}
          />
          <input
            ref={replaceInputRef}
            type="text"
            placeholder="Remplacer par…"
            aria-label="Remplacer par"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onReplaceAll();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
              }
            }}
          />
          <button type="button" className="pf-find-btn" onClick={onFind}>
            Chercher
          </button>
          <button type="button" className="pf-find-btn" onClick={onReplaceAll}>
            Remplacer tout
          </button>
          {matchCount > 0 ? <span className="pf-find-badge">{String(matchCount)}</span> : null}
          <button
            type="button"
            className="pf-icon-btn pf-find-close"
            onClick={() => setFindOpen(false)}
            aria-label="Fermer la recherche"
          >
            <IconClose size={14} />
          </button>
        </div>
      ) : null}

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
          <button
            type="button"
            className="pf-spell-close"
            onClick={() => setSpellIssues([])}
            aria-label="Fermer suggestions"
          >
            ×
          </button>
        </div>
      ) : null}

      <div className="pf-workspace">
        {showNav ? (
          <NavigationPane
            document={present}
            selectedBlock={selected}
            onSelectHeading={onSelectHeading}
            onClose={() => setShowNav(false)}
          />
        ) : null}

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
            onContextMenu={handlePageContextMenu}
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

            {section0?.header !== undefined ? (
              <header className="pf-header" contentEditable={false}>
                {section0.titlePage === true || section0.differentOddEven === true ? (
                  <div className="pf-hf-badges">
                    {section0.titlePage === true ? (
                      <span className="pf-hf-badge">1re page différente</span>
                    ) : null}
                    {section0.differentOddEven === true ? (
                      <span className="pf-hf-badge">Paires / Impaires</span>
                    ) : null}
                  </div>
                ) : null}
                <div
                  className="pf-header-edit"
                  contentEditable
                  suppressContentEditableWarning
                  aria-label="En-tête"
                  onBlur={(e) =>
                    onUpdateHeaderFooter('header', e.currentTarget.innerText.replace(/\n$/, ''))
                  }
                >
                  {section0.header.blocks
                    .filter((b): b is Paragraph => b.type === 'paragraph')
                    .map((p) => p.runs.map((r) => r.field?.result ?? r.text).join(''))
                    .join('\n')}
                </div>
              </header>
            ) : null}

            <div className="pf-page-body" style={bodyColumnsStyle}>
              {present.body.map((block, index) => (
                <BlockItemView
                  key={`b-${String(index)}`}
                  block={block}
                  index={index}
                  selected={selected === index}
                  activeCell={activeCell?.blockIndex === index ? activeCell : null}
                  onSelect={setSelected}
                  onFocusCell={setActiveCell}
                  mediaById={mediaById}
                  misspelledSet={misspelledSet}
                  onUpdateTableCell={onUpdateTableCell}
                  onTableAction={onTableAction}
                  onCellShading={onCellShading}
                  onTableTab={onTableTab}
                  onDrawingWrapChange={onDrawingWrapChange}
                  onDrawingResize={onDrawingResize}
                  onDrawingSetSize={onDrawingSetSize}
                />
              ))}
            </div>

            {present.footnotes.length > 0 ? (
              <section
                className="pf-footnotes-area"
                contentEditable={false}
                aria-label="Notes de bas de page"
              >
                <ol className="pf-footnotes-list">
                  {present.footnotes.map((note, idx) => (
                    <li key={note.id} data-note-id={note.id}>
                      <span className="pf-footnote-num">{`${String(idx + 1)}.`}</span>{' '}
                      <span>
                        {note.blocks
                          .filter((b): b is Paragraph => b.type === 'paragraph')
                          .map((p) => p.runs.map((r) => r.text).join(''))
                          .join(' ')}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            <footer className="pf-footer" contentEditable={false}>
              {section0?.footer !== undefined ? (
                <div
                  className="pf-footer-edit pf-pagenum"
                  contentEditable
                  suppressContentEditableWarning
                  aria-label="Pied de page"
                  onBlur={(e) =>
                    onUpdateHeaderFooter('footer', e.currentTarget.innerText.replace(/\n$/, ''))
                  }
                >
                  {section0.footer.blocks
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
            onClose={() => setShowReviews(false)}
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
            onClose={() => setShowTools(false)}
          />
        ) : null}
      </div>

      <footer className="pf-status">
        <span className="pf-status-left">
          <span className="pf-status-pill">{activeStyleLabel}</span>
          <span>
            {`${String(displayStats.words)} mot${displayStats.words > 1 ? 's' : ''} · ${String(displayStats.characters)} car.`}
          </span>
          {colCount > 1 ? <span className="pf-status-meta">{`${String(colCount)} colonnes`}</span> : null}
          {present.trackChanges === true ? (
            <span className="pf-status-pill">Suivi actif</span>
          ) : null}
          {spellHint !== '' ? <span className="pf-status-hint">{spellHint}</span> : null}
        </span>
        <span className="pf-status-right">
          {compatibilitySummary !== undefined ? (
            <span className="pf-report">{compatibilitySummary}</span>
          ) : null}
          <span className="pf-zoom-control" role="group" aria-label="Zoom">
            {onZoomChange !== undefined ? (
              <button
                type="button"
                className="pf-zoom-btn"
                onClick={() => onZoomChange(Math.max(0.5, Number((zoom - 0.1).toFixed(2))))}
                aria-label="Zoom arrière"
                title={`Zoom arrière (${mod}-)`}
              >
                −
              </button>
            ) : null}
            <button
              type="button"
              className="pf-zoom-value"
              onClick={() => onZoomChange?.(1)}
              title={`Zoom 100 % (${mod}0)`}
            >
              {`Zoom ${String(Math.round(zoom * 100))} %`}
            </button>
            {onZoomChange !== undefined ? (
              <button
                type="button"
                className="pf-zoom-btn"
                onClick={() => onZoomChange(Math.min(2, Number((zoom + 0.1).toFixed(2))))}
                aria-label="Zoom avant"
                title={`Zoom avant (${mod}+)`}
              >
                +
              </button>
            ) : null}
          </span>
        </span>
      </footer>

      {contextMenu !== null ? (
        <div
          className="pf-context-menu"
          role="menu"
          aria-label={`Suggestions pour ${contextMenu.word}`}
          style={{ left: `${String(contextMenu.x)}px`, top: `${String(contextMenu.y)}px` }}
        >
          <div className="pf-context-title">{contextMenu.word}</div>
          {contextMenu.suggestions.length > 0 ? (
            contextMenu.suggestions.map((sug) => (
              <button
                key={sug}
                type="button"
                role="menuitem"
                className="pf-context-item"
                onClick={() => applySpellSuggestion(contextMenu.word, sug)}
              >
                {sug}
              </button>
            ))
          ) : (
            <div className="pf-context-empty">Aucune suggestion</div>
          )}
          <hr className="pf-context-sep" />
          {spell?.addUserWord !== undefined ? (
            <button
              type="button"
              role="menuitem"
              className="pf-context-item"
              onClick={() => addWordToUserDict(contextMenu.word)}
            >
              Ajouter au dictionnaire
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="pf-context-item"
            onClick={() => {
              setSpellIssues((prev) =>
                prev.filter((i) => i.word.toLowerCase() !== contextMenu.word.toLowerCase()),
              );
              setContextMenu(null);
            }}
          >
            Ignorer
          </button>
        </div>
      ) : null}

      {dragOver ? (
        <div className="pf-drop-overlay" aria-live="polite">
          <div className="pf-drop-card">
            <strong>Déposer pour ouvrir dans PageForge</strong>
            <span>Formats pris en charge : .docx, .odt, .rtf, .md, .html, .txt</span>
          </div>
        </div>
      ) : null}

      <PromptDialog request={promptReq} onClose={() => setPromptReq(null)} />
      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />
      <ShortcutsDialog
        open={shortcutsOpen}
        groups={shortcutGroups}
        onClose={() => setShortcutsOpen(false)}
      />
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

interface BlockItemProps {
  block: Block;
  index: number;
  selected: boolean;
  activeCell: ActiveTableCell | null;
  onSelect: (i: number) => void;
  onFocusCell: (cell: ActiveTableCell) => void;
  mediaById: Map<string, MediaItem>;
  misspelledSet: ReadonlySet<string>;
  onUpdateTableCell: (blockIndex: number, rowIndex: number, cellIndex: number, text: string) => void;
  onTableAction: (
    blockIndex: number,
    action: 'addRow' | 'delRow' | 'addCol' | 'delCol' | 'mergeRight' | 'splitCell',
  ) => void;
  onCellShading: (blockIndex: number, rowIndex: number, cellIndex: number, hex: string | undefined) => void;
  onTableTab: (blockIndex: number, rowIndex: number, cellIndex: number, backwards: boolean) => void;
  onDrawingWrapChange: (blockIndex: number, wrap: WrapMode) => void;
  onDrawingResize: (blockIndex: number, scaleDelta: number) => void;
  onDrawingSetSize: (blockIndex: number, widthPx: number, heightPx: number) => void;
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
    activeCell,
    onSelect,
    onFocusCell,
    mediaById,
    misspelledSet,
    onUpdateTableCell,
    onTableAction,
    onCellShading,
    onTableTab,
    onDrawingWrapChange,
    onDrawingResize,
    onDrawingSetSize,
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
    const targetRow = activeCell?.rowIndex ?? 0;
    const targetCol = activeCell?.cellIndex ?? 0;
    const currentCell = block.rows[targetRow]?.cells[targetCol];
    const currentCellShading = normalizeHexColor(currentCell?.shading, 'E8F1EE');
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
            <button
              type="button"
              title="Fusionner la cellule active avec sa voisine de droite"
              onClick={() => onTableAction(index, 'mergeRight')}
            >
              Fusionner →
            </button>
            <button
              type="button"
              title="Scinder une cellule fusionnée"
              onClick={() => onTableAction(index, 'splitCell')}
            >
              Scinder
            </button>
            <input
              type="color"
              className="pf-cell-color"
              aria-label="Trame de cellule"
              title="Couleur de fond de la cellule active"
              value={`#${currentCellShading}`}
              onChange={(e) =>
                onCellShading(index, targetRow, targetCol, e.target.value.slice(1).toUpperCase())
              }
            />
            <button
              type="button"
              title="Effacer la couleur de fond de la cellule"
              onClick={() => onCellShading(index, targetRow, targetCol, undefined)}
            >
              Sans trame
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
                  const isActiveCell =
                    activeCell?.rowIndex === ri && activeCell?.cellIndex === ci;
                  return (
                    <td
                      key={ci}
                      data-row={ri}
                      data-col={ci}
                      data-active-cell={isActiveCell ? 'true' : undefined}
                      colSpan={cell.colSpan}
                      style={{
                        backgroundColor:
                          cell.shading !== undefined
                            ? `#${normalizeHexColor(cell.shading, 'ffffff')}`
                            : undefined,
                      }}
                      contentEditable
                      suppressContentEditableWarning
                      onFocus={() => {
                        onSelect(index);
                        onFocusCell({ blockIndex: index, rowIndex: ri, cellIndex: ci });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          onUpdateTableCell(
                            index,
                            ri,
                            ci,
                            (e.currentTarget.innerText ?? e.currentTarget.textContent ?? '').replace(
                              /\n$/,
                              '',
                            ),
                          );
                          onTableTab(index, ri, ci, e.shiftKey);
                        }
                      }}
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
        <ChartView chart={block} />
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
    const w = block.widthPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.widthEmu) : 240);
    const h = block.heightPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.heightEmu) : 160);
    const currentWrap = block.geometry?.wrap ?? 'inline';
    return (
      <figure
        data-index={index}
        data-kind="image"
        contentEditable={false}
        className={`pf-resizable pf-wrap-${currentWrap}`}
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
        <div className="pf-resize-box" style={{ display: 'inline-block', position: 'relative' }}>
          {renderMediaImage(media, block.alt ?? block.mediaId, w, h)}
          {selected ? (
            <ResizeHandle
              widthPx={w}
              heightPx={h}
              onResizeEnd={(nw, nh) => onDrawingSetSize(index, nw, nh)}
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
      <div
        data-index={index}
        data-kind="shape"
        contentEditable={false}
        className="pf-resizable"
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
              onResizeEnd={(nw, nh) => onDrawingSetSize(index, nw, nh)}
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
        data-index={index}
        data-kind="textbox"
        contentEditable={false}
        className={`pf-textbox pf-resizable pf-wrap-${currentWrap}`}
        style={{ position: 'relative', maxWidth: '100%', width: `${String(w)}px`, minHeight: `${String(h)}px` }}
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
        {selected ? (
          <ResizeHandle
            widthPx={w}
            heightPx={h}
            onResizeEnd={(nw, nh) => onDrawingSetSize(index, nw, nh)}
          />
        ) : null}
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
  };
  const children = block.runs.map((run, ri) => {
    if (run.drawing !== undefined) {
      if (run.drawing.type === 'image') {
        const media = mediaById.get(run.drawing.mediaId);
        const w =
          run.drawing.geometry !== undefined
            ? emuToPx(run.drawing.geometry.widthEmu)
            : run.drawing.widthPx;
        const h =
          run.drawing.geometry !== undefined
            ? emuToPx(run.drawing.geometry.heightEmu)
            : run.drawing.heightPx;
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
      'data-selected': selected ? 'true' : undefined,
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
