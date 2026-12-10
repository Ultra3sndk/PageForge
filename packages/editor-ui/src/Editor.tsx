/**
 * Document editor driven by DocumentModel and backed by ProseMirror.
 *
 * `DocumentModel` remains the sole source of truth. ProseMirror powers rich
 * multi-paragraph editing, fine-grained history, sanitized rich paste,
 * multi-level nested lists, `prosemirror-tables`, real-time Track Changes,
 * and word-span anchored comments via a lossless bidirectional bridge.
 */

import {
  acceptAllRevisions,
  addEndnote,
  addFootnote,
  addIndexMark,
  addSection,
  applyDocumentTheme,
  applyTablePreset,
  canRedo,
  canUndo,
  createDocumentFromTemplate,
  createEmptyDocument,
  createHistory,
  DEFAULT_PAGE_SETUP,
  DOCUMENT_TEMPLATES,
  documentPlainText,
  documentStats,
  emuToPx,
  ensureHeaderFooter,
  findInDocument,
  insertBlock,
  insertCaption,
  insertChart,
  insertCrossRef,
  insertEquation,
  insertHeaderFooterField,
  insertImage,
  insertIndex,
  insertShape,
  insertTextBox,
  insertToc,
  paginateDocument,
  pushHistory,
  redo,
  rejectAllRevisions,
  renderHeaderFooterText,
  replaceAllInDocument,
  replaceMatchInDocument,
  resizeDrawing,
  resolveStyleChain,
  setColumns,
  setDrawingWrap,
  setHeaderFooterModes,
  setOrientation,
  setSectionPageSetup,
  setUniformPageBorder,
  setWatermark,
  sortTableByColumn,
  undo,
  updateAllFields,
  updateChart,
  updateFootnoteText,
  updateHeaderFooterText,
  type Align,
  type Block,
  type ChartBlock,
  type Comment,
  type DocumentModel,
  type DocumentTemplateId,
  type DocumentThemeId,
  type HistoryState,
  type Paragraph,
  type ParagraphBorder,
  type StyleId,
  type TableBorderKind,
  type TableBorderStyle,
  type TablePresetId,
  type TabStop,
  type TextCaseKind,
  type WrapMode,
} from '@pageforge/model';
import { lookupSynonyms, type SpellLocale } from '@pageforge/spell/browser';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type ReactElement,
} from 'react';

import {
  CommandPalette,
  ShortcutsDialog,
  type PaletteCommand,
  type ShortcutGroup,
} from './CommandPalette.js';
import { CommentMargin } from './CommentMargin.js';
import { DocumentStatsDialog } from './DocumentStatsDialog.js';
import { EquationPalette } from './EquationPalette.js';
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
import { MultiPagePreview } from './MultiPagePreview.js';
import { NavigationPane } from './NavigationPane.js';
import {
  ProseMirrorEditor,
  type PmSelectionState,
  type ProseMirrorHandle,
} from './pm/ProseMirrorEditor.js';
import type { FormatSample } from './pm/plugins.js';
import { PromptDialog, type PromptRequest } from './PromptDialog.js';
import { ReviewsPanel } from './ReviewsPanel.js';
import { Ribbon, type RibbonTab } from './Ribbon.js';
import { Ruler } from './Ruler.js';
import { StyleEditorDialog } from './StyleEditorDialog.js';
import { ToolsPanel } from './ToolsPanel.js';

export type ForgeThemeMode = 'system' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'forge-theme';
const AUTO_SPELL_DEBOUNCE_MS = 900;
const SUPPORTED_DROP_EXTS = new Set(['docx', 'odt', 'rtf', 'md', 'html', 'htm', 'txt']);
const SUPPORTED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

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
  /** Flushes any uncommitted editor state into the DocumentModel and returns it. */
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

export interface UpdateBadgeInfo {
  label: string;
  tone: 'neutral' | 'ok' | 'available' | 'busy';
  title: string;
  onClick: () => void;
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
  /** Export all mail-merge records in batch (.docx or .pdf) via desktop shell. */
  onBatchMailMerge?: (format: 'docx' | 'pdf') => void;
  /** Optional SwissNews-style colored update badge in the Forge header. */
  updateBadge?: UpdateBadgeInfo;
  /** Optional spell API (IPC from Electron main). Thesaurus stays local. */
  spell?: SpellApi;
  /** Registers imperative hooks for the host shell (e.g. before Cmd+S and menu items). */
  onRegisterActions?: (actions: EditorActions | null) => void;
}

function normalizeHexColor(raw: string | undefined, fallback = '1A1F24'): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toUpperCase();
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`.toUpperCase();
  }
  return fallback;
}

function baseNameOf(filePath: string): string {
  return filePath.split(/[/\\]/).pop() ?? filePath;
}

function nextCommentId(existing: readonly Comment[]): string {
  const used = new Set(existing.map((c) => c.id));
  let maxNum = 0;
  for (const c of existing) {
    const digits = c.id.replace(/\D/g, '');
    if (digits.length > 0) {
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`c${String(candidate)}`)) candidate += 1;
  return `c${String(candidate)}`;
}

interface SpellContextMenuState {
  x: number;
  y: number;
  word: string;
  suggestions: string[];
}

const DEFAULT_SELECTION_STATE: PmSelectionState = {
  selectedBlockIndex: 0,
  styleId: 'Normal',
  align: undefined,
  listType: undefined,
  listLevel: 0,
  indentLeftTwips: 0,
  indentFirstLineTwips: 0,
  lineSpacing: 1.15,
  spacingBeforePt: 0,
  spacingAfterPt: 6,
  keepNext: false,
  keepLines: false,
  paraBorder: undefined,
  paraShading: undefined,
  tabs: [],
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  vertAlign: undefined,
  font: 'Calibri',
  sizePt: 11,
  color: '1A1F24',
  highlight: undefined,
  inTable: false,
  activeCellShading: undefined,
  activeTableBorderStyle: undefined,
  activeTableBorderColor: undefined,
  activeTableBorderKind: undefined,
  activeRowIsHeader: false,
  activeRowCantSplit: false,
  activeTableRowIndex: 0,
  activeTableColIndex: 0,
  canUndo: false,
  canRedo: false,
};

function sanitizeCssFont(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const cleaned = raw.replace(/[^A-Za-z0-9\s-]/g, '').trim();
  return cleaned !== '' ? `"${cleaned}", var(--pf-font-doc)` : null;
}

/** Builds strictly sanitized dynamic CSS rules from `doc.styles` & `doc.docDefaults`. */
function buildDocumentStylesCss(doc: DocumentModel): string {
  const rules: string[] = [];
  const defaultFont = sanitizeCssFont(doc.docDefaults?.run?.font);
  const defaultColor =
    doc.docDefaults?.run?.color !== undefined && /^[0-9A-Fa-f]{6}$/.test(doc.docDefaults.run.color)
      ? `#${doc.docDefaults.run.color.toUpperCase()}`
      : null;
  if (defaultFont !== null || defaultColor !== null) {
    const decls: string[] = [];
    if (defaultFont !== null) decls.push(`font-family:${defaultFont}`);
    if (defaultColor !== null) decls.push(`color:${defaultColor}`);
    rules.push(`.pf-page{${decls.join(';')}}`);
  }

  for (const s of doc.styles) {
    if ((s.kind ?? 'paragraph') !== 'paragraph') continue;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(s.id)) continue;
    const resolved = resolveStyleChain(doc, s.id);
    const decls: string[] = [];
    const font = sanitizeCssFont(resolved.run?.font);
    if (font !== null) decls.push(`font-family:${font}`);
    if (typeof resolved.run?.sizePt === 'number' && resolved.run.sizePt >= 6 && resolved.run.sizePt <= 72) {
      decls.push(`font-size:${String(resolved.run.sizePt)}pt`);
    }
    if (resolved.run?.color !== undefined && /^[0-9A-Fa-f]{6}$/.test(resolved.run.color)) {
      decls.push(`color:#${resolved.run.color.toUpperCase()}`);
    }
    if (resolved.run?.bold === true) decls.push('font-weight:700');
    if (resolved.run?.italic === true) decls.push('font-style:italic');
    if (resolved.align !== undefined) decls.push(`text-align:${resolved.align}`);
    if (typeof resolved.spacing?.before === 'number' && resolved.spacing.before > 0) {
      decls.push(`margin-top:${String(resolved.spacing.before / 20)}pt`);
    }
    if (typeof resolved.spacing?.after === 'number' && resolved.spacing.after > 0) {
      decls.push(`margin-bottom:${String(resolved.spacing.after / 20)}pt`);
    }
    if (decls.length > 0) {
      rules.push(`.pf-page [data-style="${s.id}"]{${decls.join(';')}}`);
    }
  }
  return rules.join('\n');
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
    onBatchMailMerge,
    updateBadge,
    spell,
    onRegisterActions,
  } = props;

  const [history, setHistory] = useState<HistoryState>(() => createHistory(doc));
  const [docResetKey, setDocResetKey] = useState(0);
  const [pmSel, setPmSel] = useState<PmSelectionState>(DEFAULT_SELECTION_STATE);
  const [activeTab, setActiveTab] = useState<RibbonTab>('home');
  const [viewMode, setViewMode] = useState<'edit' | 'pages'>('edit');
  const [showRuler, setShowRuler] = useState(true);
  const [styleEditorOpen, setStyleEditorOpen] = useState(false);
  const [eqPaletteOpen, setEqPaletteOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [hyphenate, setHyphenate] = useState(false);
  const [formatPainter, setFormatPainter] = useState<FormatSample | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [matchCount, setMatchCount] = useState(0);
  const [matchIndex, setMatchIndex] = useState(-1);
  const [spellHint, setSpellHint] = useState('');
  const [spellIssues, setSpellIssues] = useState<SpellCheckResult['spelling']>([]);
  const [autoSpell, setAutoSpell] = useState(true);
  const [contextMenu, setContextMenu] = useState<SpellContextMenuState | null>(null);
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
  const [promptReq, setPromptReq] = useState<PromptRequest | null>(null);
  const [showInvisibles, setShowInvisibles] = useState(false);
  const [livePageMode, setLivePageMode] = useState(true);
  const [editingHfSlot, setEditingHfSlot] = useState<'header' | 'footer' | null>(null);

  const pmRef = useRef<ProseMirrorHandle>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const findId = useId();
  const lastExternal = useRef(doc);
  const historyRef = useRef(history);
  const spellSeqRef = useRef(0);
  const isMac = useMemo(() => isMacPlatform(), []);
  const mod = isMac ? '⌘' : 'Ctrl+';

  const selected = pmSel.selectedBlockIndex;

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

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

  // External document replacement (Open / New / Template / Recovery).
  useEffect(() => {
    if (doc !== lastExternal.current) {
      lastExternal.current = doc;
      const fresh = createHistory(doc);
      historyRef.current = fresh;
      setHistory(fresh);
      setDocResetKey((k) => k + 1);
      setActiveCommentId(null);
      setCompareBaseline(null);
      setSpellHint('');
      setSpellIssues([]);
      setContextMenu(null);
      setMatchCount(0);
    }
  }, [doc]);

  /** Commits an external/structural model mutation (panels, layout, insertions). */
  const commit = useCallback(
    (next: DocumentModel) => {
      const updated = pushHistory(historyRef.current, next);
      historyRef.current = updated;
      lastExternal.current = updated.present;
      setHistory(updated);
      onChange(updated.present);
    },
    [onChange],
  );

  /** Handles live edits emitted by ProseMirror without pushing duplicate history snapshots. */
  const handlePmModelChange = useCallback(
    (next: DocumentModel) => {
      const updated: HistoryState = { ...historyRef.current, present: next };
      historyRef.current = updated;
      lastExternal.current = next;
      setHistory(updated);
      onChange(next);
    },
    [onChange],
  );

  const present = history.present;

  const flushModel = useCallback((): DocumentModel => {
    return pmRef.current?.flush() ?? historyRef.current.present;
  }, []);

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

  const doUndo = useCallback(() => {
    if (pmRef.current?.undo() === true) return;
    const current = historyRef.current;
    if (!canUndo(current)) return;
    const next = undo(current);
    historyRef.current = next;
    lastExternal.current = next.present;
    setHistory(next);
    onChange(next.present);
  }, [onChange]);

  const doRedo = useCallback(() => {
    if (pmRef.current?.redo() === true) return;
    const current = historyRef.current;
    if (!canRedo(current)) return;
    const next = redo(current);
    historyRef.current = next;
    lastExternal.current = next.present;
    setHistory(next);
    onChange(next.present);
  }, [onChange]);

  const applyStyle = useCallback((styleId: StyleId) => {
    pmRef.current?.applyStyle(styleId);
  }, []);

  const applyAlign = useCallback((align: Align) => {
    pmRef.current?.applyAlign(align);
  }, []);

  const applyRunPatch = useCallback(
    (patch: {
      font?: string;
      sizePt?: number;
      color?: string;
      highlight?: string | null;
      bold?: boolean;
      italic?: boolean;
      underline?: boolean;
      strike?: boolean;
      vertAlign?: 'superscript' | 'subscript';
    }) => {
      if (patch.bold !== undefined) pmRef.current?.toggleMark('bold');
      if (patch.italic !== undefined) pmRef.current?.toggleMark('italic');
      if (patch.underline !== undefined) pmRef.current?.toggleMark('underline');
      if (patch.strike !== undefined) pmRef.current?.toggleMark('strike');
      if (patch.vertAlign !== undefined) pmRef.current?.toggleVertAlign(patch.vertAlign);
      if (
        patch.font !== undefined ||
        patch.sizePt !== undefined ||
        patch.color !== undefined ||
        patch.highlight !== undefined
      ) {
        pmRef.current?.applyTextStyle({
          font: patch.font,
          sizePt: patch.sizePt,
          color: patch.color,
          highlight: patch.highlight,
        });
      }
    },
    [],
  );

  const toggleFormatPainter = useCallback(() => {
    setFormatPainter((prev) =>
      prev !== null
        ? null
        : {
            bold: pmSel.bold,
            italic: pmSel.italic,
            underline: pmSel.underline,
            strike: pmSel.strike,
            vertAlign: pmSel.vertAlign,
            font: pmSel.font,
            sizePt: pmSel.sizePt,
            color: pmSel.color,
            highlight: pmSel.highlight,
          },
    );
  }, [pmSel]);

  const handlePainterClick = useCallback(() => {
    if (formatPainter === null) return;
    pmRef.current?.applyFormatSample(formatPainter);
    setFormatPainter(null);
  }, [formatPainter]);

  const toggleList = useCallback((type: 'bullet' | 'number') => {
    pmRef.current?.toggleList(type);
  }, []);

  const increaseIndent = useCallback(() => {
    pmRef.current?.increaseIndent();
  }, []);

  const decreaseIndent = useCallback(() => {
    pmRef.current?.decreaseIndent();
  }, []);

  const setLineSpacing = useCallback((multiplier: number) => {
    pmRef.current?.setLineSpacing(multiplier);
  }, []);

  const stepFind = useCallback(
    (delta: number) => {
      const cur = flushModel();
      const matches = findInDocument(cur, findQuery, { caseSensitive: findCaseSensitive });
      setMatchCount(matches.length);
      if (matches.length === 0) {
        setMatchIndex(-1);
        return;
      }
      const nextIdx =
        matchIndex < 0
          ? delta >= 0
            ? 0
            : matches.length - 1
          : (matchIndex + delta + matches.length) % matches.length;
      setMatchIndex(nextIdx);
      const hit = matches[nextIdx];
      if (hit !== undefined) pmRef.current?.selectBlock(hit.blockIndex);
    },
    [findCaseSensitive, findQuery, flushModel, matchIndex],
  );

  const onFind = useCallback(() => {
    stepFind(1);
  }, [stepFind]);

  const onReplaceOne = useCallback(() => {
    const cur = flushModel();
    const matches = findInDocument(cur, findQuery, { caseSensitive: findCaseSensitive });
    if (matches.length === 0) {
      setMatchCount(0);
      setMatchIndex(-1);
      return;
    }
    const idx = matchIndex >= 0 && matchIndex < matches.length ? matchIndex : 0;
    const hit = matches[idx];
    if (hit === undefined) return;
    const nextDoc = replaceMatchInDocument(cur, hit, replaceQuery);
    commit(nextDoc);
    const remaining = findInDocument(nextDoc, findQuery, { caseSensitive: findCaseSensitive });
    setMatchCount(remaining.length);
    setMatchIndex(remaining.length > 0 ? Math.min(idx, remaining.length - 1) : -1);
  }, [commit, findCaseSensitive, findQuery, flushModel, matchIndex, replaceQuery]);

  const onReplaceAll = useCallback(() => {
    const cur = flushModel();
    const result = replaceAllInDocument(cur, findQuery, replaceQuery, {
      caseSensitive: findCaseSensitive,
    });
    if (result.count > 0) commit(result.document);
    setMatchCount(result.count);
    setMatchIndex(-1);
  }, [commit, findCaseSensitive, findQuery, flushModel, replaceQuery]);

  const insertTable = useCallback(() => {
    const cur = flushModel();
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
    commit(insertBlock(cur, selected + 1, table));
  }, [commit, flushModel, selected]);

  const insertPageBreak = useCallback(() => {
    commit(insertBlock(flushModel(), selected + 1, { type: 'pageBreak' }));
  }, [commit, flushModel, selected]);

  const insertTocBlock = useCallback(() => {
    commit(updateAllFields(insertToc(flushModel(), selected + 1, 3)));
  }, [commit, flushModel, selected]);

  const insertLink = useCallback(() => {
    setPromptReq({
      title: 'URL du lien',
      defaultValue: 'https://',
      placeholder: 'https://exemple.fr',
      onSubmit: (href) => pmRef.current?.applyLink(href),
    });
  }, []);

  const insertFootnotePrompt = useCallback(() => {
    setPromptReq({
      title: 'Note de bas de page',
      placeholder: 'Texte de la note…',
      onSubmit: (text) => commit(addFootnote(flushModel(), text, selected).document),
    });
  }, [commit, flushModel, selected]);

  const insertEndnotePrompt = useCallback(() => {
    setPromptReq({
      title: 'Note de fin',
      placeholder: 'Texte de la note de fin…',
      onSubmit: (text) => commit(addEndnote(flushModel(), text, selected).document),
    });
  }, [commit, flushModel, selected]);

  /** Anchors a new comment directly to the active ProseMirror word selection (or current paragraph). */
  const addAnchoredComment = useCallback(
    (text: string) => {
      const cur = flushModel();
      const id = nextCommentId(cur.comments);
      const anchored = pmRef.current?.anchorComment(id) ?? {
        startBlock: selected,
        endBlock: selected,
        excerpt: '',
      };
      const flushed = flushModel();
      const comment: Comment = {
        id,
        author: flushed.meta.author ?? 'Auteur',
        dateIso: new Date().toISOString(),
        blocks: [{ type: 'paragraph', runs: [{ text }] }],
        startBlock: anchored.startBlock,
        endBlock: anchored.endBlock,
      };
      commit({ ...flushed, comments: [...flushed.comments, comment] });
      setActiveCommentId(id);
    },
    [commit, flushModel, selected],
  );

  const insertCommentPrompt = useCallback(() => {
    setPromptReq({
      title: 'Nouveau commentaire',
      placeholder: 'Votre commentaire…',
      onSubmit: (text) => addAnchoredComment(text),
    });
  }, [addAnchoredComment]);

  const quickEquationPrompt = useCallback(() => {
    setEqPaletteOpen(true);
  }, []);

  const handleApplyTheme = useCallback(
    (themeId: DocumentThemeId) => {
      commit(applyDocumentTheme(flushModel(), themeId));
    },
    [commit, flushModel],
  );

  const handleRulerMargins = useCallback(
    (patch: { left?: number; right?: number }) => {
      const cur = flushModel();
      const sec = cur.sections[0];
      if (sec === undefined) return;
      commit(
        setSectionPageSetup(cur, 0, {
          margins: { ...sec.pageSetup.margins, ...patch },
        }),
      );
    },
    [commit, flushModel],
  );

  const handleRulerIndent = useCallback((patch: { left?: number; firstLine?: number }) => {
    pmRef.current?.setIndent(patch);
  }, []);

  const handleRulerTabs = useCallback((nextTabs: TabStop[]) => {
    pmRef.current?.setTabs(nextTabs);
  }, []);

  const quickInsertChart = useCallback(() => {
    commit(
      insertChart(flushModel(), selected + 1, {
        title: 'Synthèse',
        chartType: 'bar',
        categories: ['T1', 'T2', 'T3', 'T4'],
        series: [{ name: 'Valeurs', values: [14, 22, 18, 29] }],
      }),
    );
  }, [commit, flushModel, selected]);

  const setColumnsCount = useCallback(
    (count: number, separator = false) => {
      commit(
        setColumns(flushModel(), 0, {
          count,
          spaceTwips: 720,
          equalWidth: true,
          separator,
        }),
      );
    },
    [commit, flushModel],
  );

  const setMarginsPreset = useCallback(
    (preset: 'normal' | 'narrow' | 'wide') => {
      const value = preset === 'narrow' ? 720 : preset === 'wide' ? 1800 : 1440;
      commit(
        setSectionPageSetup(flushModel(), 0, {
          margins: { top: value, right: value, bottom: value, left: value },
        }),
      );
    },
    [commit, flushModel],
  );

  const setWatermarkPrompt = useCallback(() => {
    setPromptReq({
      title: 'Texte du filigrane',
      defaultValue: present.sections[0]?.pageSetup.watermark?.text ?? 'CONFIDENTIEL',
      placeholder: 'Saisir le texte du filigrane…',
      onSubmit: (text) =>
        commit(
          setWatermark(flushModel(), 0, {
            kind: 'text',
            text,
            opacity: 0.3,
            rotationDeg: -45,
            color: 'C0C0C0',
          }),
        ),
    });
  }, [commit, flushModel, present.sections]);

  const togglePageBorder = useCallback(() => {
    const cur = flushModel();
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
  }, [commit, flushModel]);

  const toggleHeaderFooterMode = useCallback(
    (mode: 'titlePage' | 'differentOddEven') => {
      const cur = ensureHeaderFooter(flushModel(), 0);
      const sec = cur.sections[0];
      if (sec === undefined) return;
      commit(setHeaderFooterModes(cur, 0, { [mode]: !(sec[mode] === true) }));
    },
    [commit, flushModel],
  );

  const toggleOrientation = useCallback(() => {
    if (onToggleOrientation !== undefined) {
      onToggleOrientation();
      return;
    }
    const cur = flushModel();
    const current = cur.sections[0]?.pageSetup.orientation ?? 'portrait';
    commit(setOrientation(cur, 0, current === 'portrait' ? 'landscape' : 'portrait'));
  }, [commit, flushModel, onToggleOrientation]);

  const insertCaptionPrompt = useCallback(() => {
    setPromptReq({
      title: 'Texte de la légende (Figure)',
      defaultValue: 'Illustration',
      onSubmit: (text) => commit(insertCaption(flushModel(), selected + 1, 'Figure', text)),
    });
  }, [commit, flushModel, selected]);

  const insertCrossRefPrompt = useCallback(() => {
    const cur = flushModel();
    const firstBm = cur.body.find((b) => b.type === 'paragraph' && b.bookmark !== undefined);
    const defaultTarget =
      firstBm?.type === 'paragraph' && firstBm.bookmark !== undefined ? firstBm.bookmark : '_Toc1';
    setPromptReq({
      title: 'Signet cible du renvoi',
      defaultValue: defaultTarget,
      onSubmit: (target) =>
        commit(
          updateAllFields(
            insertCrossRef(flushModel(), selected + 1, {
              target,
              kind: 'bookmark',
              display: 'text',
            }),
          ),
        ),
    });
  }, [commit, flushModel, selected]);

  const addIndexTermPrompt = useCallback(() => {
    setPromptReq({
      title: 'Terme à indexer',
      placeholder: 'Mot-clé…',
      onSubmit: (term) => commit(addIndexMark(flushModel(), { term, blockIndex: selected })),
    });
  }, [commit, flushModel, selected]);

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
      const cur = flushModel();
      commit(
        insertImage(cur, {
          at: selected + 1,
          dataBase64,
          contentType: file.type || 'image/png',
          alt: file.name,
        }),
      );
    };
    reader.readAsDataURL(file);
  };

  const checkSpelling = useCallback(
    (overrideDoc?: DocumentModel) => {
      const reqId = spellSeqRef.current + 1;
      spellSeqRef.current = reqId;
      const cur = overrideDoc ?? flushModel();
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
    [flushModel, selected, spell, spellLocale],
  );

  const applySpellSuggestion = useCallback(
    (wrongWord: string, suggestion: string) => {
      const cur = flushModel();
      const replaced = replaceAllInDocument(cur, wrongWord, suggestion, { caseSensitive: true });
      if (replaced.count > 0) {
        commit(replaced.document);
        setSpellIssues((prev) => prev.filter((item) => item.word !== wrongWord));
      }
      setContextMenu(null);
    },
    [commit, flushModel],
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
          checkSpelling(flushModel());
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setSpellHint(`Erreur dictionnaire : ${msg}`);
        }
      })();
    },
    [checkSpelling, flushModel, spell, spellLocale],
  );

  const handleSpellContextMenu = useCallback(
    (word: string, x: number, y: number) => {
      const issue = spellIssues.find((s) => s.word.toLowerCase() === word.toLowerCase());
      setContextMenu({
        x,
        y,
        word,
        suggestions: issue?.suggestions.slice(0, 5) ?? [],
      });
    },
    [spellIssues],
  );

  const onDrawingWrapChange = useCallback(
    (blockIndex: number, wrap: WrapMode) => {
      commit(setDrawingWrap(flushModel(), blockIndex, wrap));
    },
    [commit, flushModel],
  );

  const onDrawingResize = useCallback(
    (blockIndex: number, scaleDelta: number) => {
      const cur = flushModel();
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
      commit(resizeDrawing(cur, blockIndex, Math.round(w * scaleDelta), Math.round(h * scaleDelta)));
    },
    [commit, flushModel],
  );

  const onDrawingSetSize = useCallback(
    (blockIndex: number, widthPx: number, heightPx: number) => {
      commit(
        resizeDrawing(
          flushModel(),
          blockIndex,
          Math.max(24, Math.round(widthPx)),
          Math.max(24, Math.round(heightPx)),
        ),
      );
    },
    [commit, flushModel],
  );

  const onChartUpdate = useCallback(
    (blockIndex: number, patch: Partial<Omit<ChartBlock, 'type'>>) => {
      commit(updateChart(flushModel(), blockIndex, patch));
    },
    [commit, flushModel],
  );

  const onRequestRenameChart = useCallback(
    (blockIndex: number, currentTitle: string) => {
      setPromptReq({
        title: 'Titre du graphique',
        defaultValue: currentTitle,
        placeholder: 'Nouveau titre…',
        onSubmit: (title) => commit(updateChart(flushModel(), blockIndex, { title })),
      });
    },
    [commit, flushModel],
  );

  const onUpdateHeaderFooter = useCallback(
    (slot: 'header' | 'footer', text: string) => {
      const cur = flushModel();
      const next = updateHeaderFooterText(cur, 0, slot, text);
      if (next !== cur) commit(next);
    },
    [commit, flushModel],
  );

  const onSelectHeading = useCallback((blockIndex: number) => {
    pmRef.current?.selectBlock(blockIndex);
  }, []);

  const handleTemplateSelect = useCallback(
    (templateId: DocumentTemplateId) => {
      setTemplatesOpen(false);
      if (onCreateFromTemplate !== undefined) {
        onCreateFromTemplate(templateId);
        return;
      }
      const next = createDocumentFromTemplate(templateId);
      setDocResetKey((k) => k + 1);
      commit(next);
    },
    [commit, onCreateFromTemplate],
  );

  const handleShellDragEnter = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  }, []);

  const handleShellDragOver = useCallback((e: ReactDragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleShellDragLeave = useCallback(() => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  }, []);

  const handleShellDrop = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file === undefined) return;
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (SUPPORTED_IMAGE_EXTS.has(ext)) {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const comma = result.indexOf(',');
          if (comma < 0) return;
          const dataBase64 = result.slice(comma + 1);
          const contentType =
            file.type !== ''
              ? file.type
              : ext === 'svg'
                ? 'image/svg+xml'
                : ext === 'jpg' || ext === 'jpeg'
                  ? 'image/jpeg'
                  : `image/${ext}`;
          commit(
            insertImage(flushModel(), {
              at: selected + 1,
              dataBase64,
              contentType,
              alt: file.name,
            }),
          );
        };
        reader.readAsDataURL(file);
        return;
      }
      if (onDropFile !== undefined && SUPPORTED_DROP_EXTS.has(ext)) {
        void file.arrayBuffer().then((buf) => {
          onDropFile({ name: file.name, bytes: new Uint8Array(buf) });
        });
      }
    },
    [commit, flushModel, onDropFile, selected],
  );

  useEffect(() => {
    if (onRegisterActions === undefined) return;
    onRegisterActions({
      flush: flushModel,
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
  }, [onRegisterActions, flushModel, doUndo, doRedo, openFindBar, checkSpelling]);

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
      if (e.shiftKey && !e.altKey && (e.key === '.' || e.code === 'Period')) {
        e.preventDefault();
        setShowInvisibles((v) => !v);
        return;
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [checkSpelling, findOpen, openFindBar, paletteOpen, promptReq, shortcutsOpen]);

  const styleOptions = useMemo(() => {
    const labelFor = (id: string, fallback: string): string => {
      if (id === 'Heading1') return 'Titre 1';
      if (id === 'Heading2') return 'Titre 2';
      if (id === 'Heading3') return 'Titre 3';
      return fallback;
    };
    const items: Array<{ id: string; label: string; color?: string; bold?: boolean }> = [];
    const seen = new Set<string>();
    for (const s of present.styles) {
      if ((s.kind ?? 'paragraph') !== 'paragraph') continue;
      if (!seen.has(s.id)) {
        seen.add(s.id);
        const resolved = resolveStyleChain(present, s.id);
        items.push({
          id: s.id,
          label: labelFor(s.id, s.name),
          color: resolved.run?.color,
          bold: resolved.run?.bold,
        });
      }
    }
    if (!seen.has(pmSel.styleId)) {
      items.push({ id: pmSel.styleId, label: pmSel.styleId });
    }
    return items;
  }, [present, pmSel.styleId]);

  const dynamicStyleCss = useMemo(() => buildDocumentStylesCss(present), [present]);
  const pageSlices = useMemo(() => paginateDocument(present), [present]);
  const currentPageNum = useMemo(() => {
    const found = pageSlices.find((p) => p.blockIndices.includes(selected));
    return found?.pageNumber ?? 1;
  }, [pageSlices, selected]);

  const mediaById = useMemo(
    () => new Map(present.media.map((m) => [m.id, m])),
    [present.media],
  );

  const stats = useMemo(() => documentStats(present), [present]);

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
      ? `1px ${pageBorderTop.style === 'dashed' ? 'dashed' : pageBorderTop.style === 'dotted' ? 'dotted' : pageBorderTop.style === 'double' ? 'double' : 'solid'} #${normalizeHexColor(pageBorderTop.color, '1A1F24')}`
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
          { label: 'Marques de mise en forme ¶', keys: `${mod}${shiftKey}.` },
          { label: 'Styles Normal / Titre 1–3', keys: `${mod}${altKey}0–3` },
          { label: 'Aligner G / C / D / J', keys: `${mod}${shiftKey}L / E / R / J` },
          { label: 'Listes & imbrication', keys: `${mod}${shiftKey}8 / 7 · Tab` },
          { label: 'Insérer un lien', keys: `${mod}K` },
        ],
      },
      {
        title: 'Insertion & Édition',
        items: [
          { label: 'Annuler / Rétablir', keys: `${mod}Z / ${mod}${shiftKey}Z` },
          { label: 'Rechercher / Remplacer', keys: `${mod}F / ${mod}H` },
          { label: 'Insérer un tableau', keys: `${mod}${shiftKey}T` },
          { label: 'Cellule suivante / précédente', keys: 'Tab / ⇧Tab' },
          { label: 'Règles auto (# , - , 1. )', keys: 'Markdown' },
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
      { id: 'bold', category: 'Format', label: 'Basculer le gras', shortcut: `${mod}B`, run: () => applyRunPatch({ bold: !pmSel.bold }) },
      { id: 'italic', category: 'Format', label: 'Basculer l’italique', shortcut: `${mod}I`, run: () => applyRunPatch({ italic: !pmSel.italic }) },
      { id: 'underline', category: 'Format', label: 'Basculer le souligné', shortcut: `${mod}U`, run: () => applyRunPatch({ underline: !pmSel.underline }) },
      { id: 'strike', category: 'Format', label: 'Basculer le texte barré', shortcut: `${mod}${shiftKey}X`, run: () => applyRunPatch({ strike: !pmSel.strike }) },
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
      { id: 'shape', category: 'Insertion', label: 'Insérer une forme', run: () => commit(insertShape(flushModel(), { at: selected + 1 })) },
      { id: 'textbox', category: 'Insertion', label: 'Insérer une zone de texte', run: () => commit(insertTextBox(flushModel(), { at: selected + 1, text: 'Zone' })) },
      { id: 'header', category: 'Insertion', label: 'Créer en-tête et pied de page', run: () => commit(ensureHeaderFooter(flushModel())) },
      { id: 'footnote', category: 'Références', label: 'Insérer une note de bas de page', run: insertFootnotePrompt },
      { id: 'equation', category: 'Insertion', label: 'Insérer une équation', run: quickEquationPrompt },
      { id: 'chart', category: 'Insertion', label: 'Insérer un graphique', run: quickInsertChart },
      { id: 'comment', category: 'Révision', label: 'Ajouter un commentaire sur la sélection', run: insertCommentPrompt },
      {
        id: 'track-changes',
        category: 'Révision',
        label: 'Activer / désactiver le suivi des modifications',
        run: () => {
          const cur = flushModel();
          commit({ ...cur, trackChanges: !(cur.trackChanges === true) });
        },
      },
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
      {
        id: 'toggle-invisibles',
        category: 'Affichage',
        label: 'Afficher / masquer les marques de mise en forme (¶)',
        shortcut: `${mod}${shiftKey}.`,
        run: () => setShowInvisibles((v) => !v),
      },
      {
        id: 'toggle-live-page',
        category: 'Affichage',
        label: 'Basculer Mode Page en direct / continu',
        run: () => setLivePageMode((v) => !v),
      },
      {
        id: 'toggle-heading-nums',
        category: 'Mise en forme',
        label: 'Numérotation hiérarchique automatique des titres (1.1.1)',
        run: () => {
          const cur = flushModel();
          commit({ ...cur, autoNumberHeadings: !(cur.autoNumberHeadings === true) });
        },
      },
      {
        id: 'case-upper',
        category: 'Mise en forme',
        label: 'Transformer la casse : MAJUSCULES',
        run: () => pmRef.current?.transformCase('upper'),
      },
      {
        id: 'case-title',
        category: 'Mise en forme',
        label: 'Transformer la casse : Nom Propre',
        run: () => pmRef.current?.transformCase('title'),
      },
    );
    if (onZoomChange !== undefined) {
      items.push(
        { id: 'zoom-in', category: 'Affichage', label: 'Zoom avant', shortcut: `${mod}+`, run: () => onZoomChange(Math.min(2, Number((zoom + 0.1).toFixed(2)))) },
        { id: 'zoom-out', category: 'Affichage', label: 'Zoom arrière', shortcut: `${mod}-`, run: () => onZoomChange(Math.max(0.5, Number((zoom - 0.1).toFixed(2)))) },
        { id: 'zoom-reset', category: 'Affichage', label: 'Réinitialiser le zoom à 100 %', shortcut: `${mod}0`, run: () => onZoomChange(1) },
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
    flushModel,
    handleTemplateSelect,
    insertCommentPrompt,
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
    pmSel.bold,
    pmSel.italic,
    pmSel.strike,
    pmSel.underline,
    quickEquationPrompt,
    quickInsertChart,
    selected,
    setColumnsCount,
    shiftKey,
    toggleList,
    toggleOrientation,
    zoom,
  ]);

  const themeLabel =
    themeMode === 'dark' ? 'Thème : Sombre' : themeMode === 'light' ? 'Thème : Clair' : 'Thème : Système';

  const activeStyleLabel =
    styleOptions.find((opt) => opt.id === pmSel.styleId)?.label ?? 'Normal';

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
      {dynamicStyleCss !== '' ? <style>{dynamicStyleCss}</style> : null}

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
            {updateBadge !== undefined ? (
              <button
                type="button"
                className={`pf-update-pill pf-update-${updateBadge.tone}`}
                onClick={updateBadge.onClick}
                title={updateBadge.title}
              >
                {updateBadge.label}
              </button>
            ) : null}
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
        canUndo={pmSel.canUndo || canUndo(history)}
        canRedo={pmSel.canRedo || canRedo(history)}
        onUndo={doUndo}
        onRedo={doRedo}
        activeFormat={{
          styleId: pmSel.styleId,
          align: pmSel.align,
          listType: pmSel.listType,
          lineSpacing: pmSel.lineSpacing,
          spacingBeforePt: pmSel.spacingBeforePt,
          spacingAfterPt: pmSel.spacingAfterPt,
          keepNext: pmSel.keepNext,
          keepLines: pmSel.keepLines,
          paraBorder: pmSel.paraBorder,
          paraShading: pmSel.paraShading,
          bold: pmSel.bold,
          italic: pmSel.italic,
          underline: pmSel.underline,
          strike: pmSel.strike,
          vertAlign: pmSel.vertAlign,
          font: pmSel.font,
          sizePt: pmSel.sizePt,
          color: pmSel.color,
          highlight: pmSel.highlight,
        }}
        styleOptions={styleOptions}
        onApplyStyle={applyStyle}
        onOpenStyleEditor={() => setStyleEditorOpen(true)}
        onApplyTheme={handleApplyTheme}
        viewMode={viewMode}
        pageCount={pageSlices.length}
        onToggleViewMode={() => setViewMode((m) => (m === 'edit' ? 'pages' : 'edit'))}
        livePageMode={livePageMode}
        onToggleLivePageMode={() => setLivePageMode((v) => !v)}
        showInvisibles={showInvisibles}
        onToggleInvisibles={() => setShowInvisibles((v) => !v)}
        autoNumberHeadings={present.autoNumberHeadings === true}
        onToggleAutoNumberHeadings={() => {
          const cur = flushModel();
          commit({ ...cur, autoNumberHeadings: !(cur.autoNumberHeadings === true) });
        }}
        onTransformCase={(kind: TextCaseKind) => pmRef.current?.transformCase(kind)}
        onSetParagraphSpacing={(patch) => pmRef.current?.setParagraphSpacing(patch)}
        onToggleParagraphKeep={(flag) => pmRef.current?.toggleParagraphKeep(flag)}
        onSetParagraphBorder={(border: ParagraphBorder) => pmRef.current?.setParagraphBorder(border)}
        onSetParagraphShading={(hex) => pmRef.current?.setParagraphShading(hex)}
        showRuler={showRuler}
        onToggleRuler={() => setShowRuler((v) => !v)}
        onApplyRunPatch={applyRunPatch}
        formatPainterActive={formatPainter !== null}
        onToggleFormatPainter={toggleFormatPainter}
        onApplyAlign={applyAlign}
        onToggleList={toggleList}
        onIncreaseIndent={increaseIndent}
        onDecreaseIndent={decreaseIndent}
        onSetLineSpacing={setLineSpacing}
        hyphenate={hyphenate}
        onToggleHyphenate={() => setHyphenate((v) => !v)}
        onInsertTable={insertTable}
        onInsertLink={insertLink}
        onInsertPageBreak={insertPageBreak}
        onInsertToc={insertTocBlock}
        onPickImage={() => imageInputRef.current?.click()}
        onInsertShape={() => commit(insertShape(flushModel(), { at: selected + 1 }))}
        onInsertTextBox={() =>
          commit(insertTextBox(flushModel(), { at: selected + 1, text: 'Zone' }))
        }
        onEnsureHeaderFooter={() => commit(ensureHeaderFooter(flushModel()))}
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
        onAddSectionBreak={() => commit(addSection(flushModel()))}
        onToggleHeaderFooterMode={toggleHeaderFooterMode}
        onUpdateAllFields={() => commit(updateAllFields(flushModel()))}
        onInsertCaption={insertCaptionPrompt}
        onInsertCrossRef={insertCrossRefPrompt}
        onAddIndexTerm={addIndexTermPrompt}
        onInsertIndex={() => commit(updateAllFields(insertIndex(flushModel(), selected + 1)))}
        spellLocale={spellLocale}
        onSpellLocaleChange={setSpellLocale}
        autoSpell={autoSpell}
        onToggleAutoSpell={() => setAutoSpell((v) => !v)}
        onCheckSpelling={() => checkSpelling()}
        trackChanges={present.trackChanges === true}
        onToggleTrackChanges={() => {
          const cur = flushModel();
          commit({ ...cur, trackChanges: !(cur.trackChanges === true) });
        }}
        onAddComment={insertCommentPrompt}
        onAcceptAllRevisions={() => commit(acceptAllRevisions(flushModel()))}
        onRejectAllRevisions={() => commit(rejectAllRevisions(flushModel()))}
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
            onChange={(e) => {
              setFindQuery(e.target.value);
              setMatchIndex(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                stepFind(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
              }
            }}
          />
          <button
            type="button"
            className={`pf-find-btn pf-find-toggle${findCaseSensitive ? ' active' : ''}`}
            title="Respecter la casse"
            aria-pressed={findCaseSensitive}
            onClick={() => {
              setFindCaseSensitive((v) => !v);
              setMatchIndex(-1);
            }}
          >
            Aa
          </button>
          <button
            type="button"
            className="pf-find-btn"
            aria-label="Occurrence précédente"
            title="Occurrence précédente (Shift+Entrée)"
            onClick={() => stepFind(-1)}
          >
            ◀
          </button>
          <button
            type="button"
            className="pf-find-btn"
            aria-label="Occurrence suivante"
            title="Occurrence suivante (Entrée)"
            onClick={onFind}
          >
            ▶
          </button>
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
                onReplaceOne();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
              }
            }}
          />
          <button type="button" className="pf-find-btn" onClick={onReplaceOne}>
            Remplacer
          </button>
          <button type="button" className="pf-find-btn" onClick={onReplaceAll}>
            Remplacer tout
          </button>
          {matchCount > 0 ? (
            <span className="pf-find-badge">
              {matchIndex >= 0
                ? `${String(matchIndex + 1)} / ${String(matchCount)}`
                : String(matchCount)}
            </span>
          ) : null}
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
          {viewMode === 'pages' ? (
            <MultiPagePreview
              document={present}
              mediaById={mediaById}
              zoom={zoom}
              onJumpToBlock={(blockIndex) => {
                setViewMode('edit');
                window.requestAnimationFrame(() => {
                  pmRef.current?.selectBlock(blockIndex);
                });
              }}
            />
          ) : (
            <div className="pf-canvas-stage">
              <div className="pf-page-column">
                {showRuler ? (
                  <Ruler
                    pageSetup={pageSetup ?? DEFAULT_PAGE_SETUP}
                    indentLeftTwips={pmSel.indentLeftTwips}
                    indentFirstLineTwips={pmSel.indentFirstLineTwips}
                    tabs={pmSel.tabs}
                    zoom={zoom}
                    onChangeMargins={handleRulerMargins}
                    onChangeIndent={handleRulerIndent}
                    onChangeTabs={handleRulerTabs}
                  />
                ) : null}
                <div className="pf-page" style={padStyle}>
              {watermark !== undefined ? (
                <div
                  className="pf-watermark"
                  aria-hidden="true"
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
                <header
                  className={`pf-header${editingHfSlot === 'header' ? ' pf-hf-active' : ''}`}
                  onDoubleClick={() => setEditingHfSlot('header')}
                >
                  {editingHfSlot === 'header' ? (
                    <div className="pf-hf-toolbar" role="toolbar" aria-label="Outils d’en-tête">
                      <span className="pf-hf-toolbar-label">En-tête</span>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => commit(insertHeaderFooterField(flushModel(), 0, 'header', 'page'))}
                      >
                        + Page
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => commit(insertHeaderFooterField(flushModel(), 0, 'header', 'numpages'))}
                      >
                        + Nb pages
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => commit(insertHeaderFooterField(flushModel(), 0, 'header', 'date'))}
                      >
                        + Date
                      </button>
                      <button
                        type="button"
                        className={section0.titlePage === true ? 'active' : ''}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => toggleHeaderFooterMode('titlePage')}
                      >
                        1re page diff.
                      </button>
                      <button
                        type="button"
                        className={section0.differentOddEven === true ? 'active' : ''}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => toggleHeaderFooterMode('differentOddEven')}
                      >
                        Paires/Impaires
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setEditingHfSlot(null)}
                      >
                        Fermer
                      </button>
                    </div>
                  ) : section0.titlePage === true || section0.differentOddEven === true ? (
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
                    onFocus={() => setEditingHfSlot('header')}
                    onBlur={(e) =>
                      onUpdateHeaderFooter('header', e.currentTarget.innerText.replace(/\n$/, ''))
                    }
                  >
                    {renderHeaderFooterText(section0.header, {
                      page: currentPageNum,
                      pages: pageSlices.length,
                      title: present.meta.title,
                    })}
                  </div>
                </header>
              ) : (
                <div
                  className="pf-hf-placeholder"
                  role="button"
                  tabIndex={0}
                  title="Double-cliquer pour ajouter un en-tête"
                  onDoubleClick={() => {
                    commit(ensureHeaderFooter(flushModel()));
                    setEditingHfSlot('header');
                  }}
                >
                  Double-cliquer pour ajouter un en-tête
                </div>
              )}

              {pmSel.inTable ? (
                <div
                  className="pf-inline-controls pf-table-context-bar"
                  role="toolbar"
                  aria-label="Actions tableau"
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('addRow')}
                  >
                    + Ligne
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('delRow')}
                  >
                    − Ligne
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('addCol')}
                  >
                    + Col
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('delCol')}
                  >
                    − Col
                  </button>
                  <button
                    type="button"
                    title="Fusionner la sélection de cellules (ou avec la voisine de droite)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('mergeRight')}
                  >
                    Fusionner →
                  </button>
                  <button
                    type="button"
                    title="Fusionner verticalement avec la cellule du dessous"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('mergeDown')}
                  >
                    Fusionner ↓
                  </button>
                  <button
                    type="button"
                    title="Scinder une cellule fusionnée"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.tableAction('splitCell')}
                  >
                    Scinder
                  </button>
                  <button
                    type="button"
                    className={pmSel.activeRowIsHeader ? 'active' : ''}
                    aria-pressed={pmSel.activeRowIsHeader}
                    title="Répéter cette ligne comme en-tête sur chaque page (w:tblHeader)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.toggleTableRowFlag('isHeader')}
                  >
                    En-tête
                  </button>
                  <button
                    type="button"
                    className={pmSel.activeRowCantSplit ? 'active' : ''}
                    aria-pressed={pmSel.activeRowCantSplit}
                    title="Empêcher la coupure de cette ligne entre deux pages (w:cantSplit)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.toggleTableRowFlag('cantSplit')}
                  >
                    Insécable
                  </button>
                  <button
                    type="button"
                    title="Trier le tableau par la colonne active (croissant)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const cur = flushModel();
                      commit(sortTableByColumn(cur, selected, pmSel.activeTableColIndex, 'asc'));
                    }}
                  >
                    Trier A→Z
                  </button>
                  <button
                    type="button"
                    title="Trier le tableau par la colonne active (décroissant)"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const cur = flushModel();
                      commit(sortTableByColumn(cur, selected, pmSel.activeTableColIndex, 'desc'));
                    }}
                  >
                    Z→A
                  </button>
                  <input
                    type="color"
                    className="pf-cell-color"
                    aria-label="Trame de cellule"
                    title="Couleur de fond de la cellule active"
                    value={`#${normalizeHexColor(pmSel.activeCellShading, 'E8F1EE')}`}
                    onChange={(e) =>
                      pmRef.current?.setCellShading(e.target.value.slice(1).toUpperCase())
                    }
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pmRef.current?.setCellShading(undefined)}
                  >
                    Sans trame
                  </button>
                  <select
                    aria-label="Bordures du tableau"
                    title="Disposition des bordures du tableau"
                    value={pmSel.activeTableBorderStyle ?? 'grid'}
                    onChange={(e) =>
                      pmRef.current?.setTableBorderStyle(e.target.value as TableBorderStyle)
                    }
                  >
                    <option value="grid">Bordures : Grille</option>
                    <option value="outer">Bordures : Cadre</option>
                    <option value="horizontal">Bordures : Horizontales</option>
                    <option value="header">Bordures : En-tête seul</option>
                    <option value="none">Bordures : Aucune</option>
                  </select>
                  <select
                    aria-label="Trait des bordures"
                    title="Style du trait de bordure"
                    value={pmSel.activeTableBorderKind ?? 'single'}
                    onChange={(e) =>
                      pmRef.current?.setTableBorderOptions({
                        borderStyle: pmSel.activeTableBorderStyle ?? 'grid',
                        borderKind: e.target.value as TableBorderKind,
                      })
                    }
                  >
                    <option value="single">Trait continu</option>
                    <option value="double">Trait double</option>
                    <option value="dashed">Tirets</option>
                    <option value="dotted">Pointillés</option>
                  </select>
                  <input
                    type="color"
                    className="pf-cell-color"
                    aria-label="Couleur de bordure du tableau"
                    title="Couleur des bordures du tableau"
                    value={`#${normalizeHexColor(pmSel.activeTableBorderColor, '94A3B8')}`}
                    onChange={(e) =>
                      pmRef.current?.setTableBorderOptions({
                        borderStyle: pmSel.activeTableBorderStyle ?? 'grid',
                        borderColor: e.target.value.slice(1).toUpperCase(),
                      })
                    }
                  />
                  <select
                    aria-label="Style de tableau"
                    title="Appliquer un style visuel de tableau"
                    defaultValue=""
                    onChange={(e) => {
                      const preset = e.target.value as TablePresetId | '';
                      if (preset !== '') {
                        const cur = flushModel();
                        const blk = cur.body[selected];
                        if (blk !== undefined && blk.type === 'table') {
                          const nextTbl = applyTablePreset(blk, preset);
                          commit({
                            ...cur,
                            body: cur.body.map((b, i) => (i === selected ? nextTbl : b)),
                          });
                        }
                        e.target.value = '';
                      }
                    }}
                  >
                    <option value="">Style tableau…</option>
                    <option value="grid-light">Grille claire</option>
                    <option value="sapphire-header">En-tête saphir</option>
                    <option value="striped">Lignes alternées</option>
                    <option value="minimal">Minimaliste</option>
                    <option value="plain">Standard</option>
                  </select>
                </div>
              ) : null}

              <ProseMirrorEditor
                ref={pmRef}
                document={present}
                docResetKey={docResetKey}
                mediaById={mediaById}
                misspelledSet={misspelledSet}
                trackChanges={present.trackChanges === true}
                hyphenate={hyphenate}
                showInvisibles={showInvisibles}
                autoNumberHeadings={present.autoNumberHeadings === true}
                livePageMode={livePageMode}
                livePagePrintableHeightPx={Math.max(
                  260,
                  Math.round(
                    ((section0?.pageSetup.heightTwips ?? DEFAULT_PAGE_SETUP.heightTwips) -
                      (section0?.pageSetup.margins.top ?? DEFAULT_PAGE_SETUP.margins.top) -
                      (section0?.pageSetup.margins.bottom ?? DEFAULT_PAGE_SETUP.margins.bottom)) /
                      15 -
                      96,
                  ),
                )}
                liveHeaderText={renderHeaderFooterText(section0?.header, {
                  page: currentPageNum,
                  pages: pageSlices.length,
                  title: present.meta.title,
                })}
                liveFooterText={renderHeaderFooterText(section0?.footer, {
                  page: currentPageNum,
                  pages: pageSlices.length,
                  title: present.meta.title,
                })}
                painterActive={formatPainter !== null}
                lang={present.meta.language ?? 'fr'}
                bodyStyle={bodyColumnsStyle}
                onModelChange={handlePmModelChange}
                onSelectionChange={setPmSel}
                onDirty={onDirty}
                onRequestLink={insertLink}
                onInsertTableShortcut={insertTable}
                onInsertPageBreakShortcut={insertPageBreak}
                onDrawingWrapChange={onDrawingWrapChange}
                onDrawingResize={onDrawingResize}
                onDrawingSetSize={onDrawingSetSize}
                onChartUpdate={onChartUpdate}
                onRequestRenameChart={onRequestRenameChart}
                onSpellContextMenu={handleSpellContextMenu}
                onSelectCommentAnchor={(cid) => setActiveCommentId(cid)}
                onPainterClick={handlePainterClick}
              />

              {present.footnotes.length > 0 ? (
                <section className="pf-footnotes-area" aria-label="Notes de bas de page">
                  <ol className="pf-footnotes-list">
                    {present.footnotes.map((note, idx) => (
                      <li key={note.id} data-note-id={note.id}>
                        <span className="pf-footnote-num">{`${String(idx + 1)}.`}</span>{' '}
                        <span
                          className="pf-footnote-edit"
                          contentEditable
                          suppressContentEditableWarning
                          aria-label={`Note de bas de page ${String(idx + 1)}`}
                          onBlur={(e) => {
                            const nextText = e.currentTarget.innerText.replace(/\n$/, '');
                            commit(updateFootnoteText(flushModel(), note.id, nextText));
                          }}
                        >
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

              <footer
                className={`pf-footer${editingHfSlot === 'footer' ? ' pf-hf-active' : ''}`}
                onDoubleClick={() => {
                  if (section0?.footer === undefined) commit(ensureHeaderFooter(flushModel()));
                  setEditingHfSlot('footer');
                }}
              >
                {editingHfSlot === 'footer' ? (
                  <div className="pf-hf-toolbar" role="toolbar" aria-label="Outils de pied de page">
                    <span className="pf-hf-toolbar-label">Pied de page</span>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(insertHeaderFooterField(flushModel(), 0, 'footer', 'page'))}
                    >
                      + Page
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(insertHeaderFooterField(flushModel(), 0, 'footer', 'numpages'))}
                    >
                      + Nb pages
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(insertHeaderFooterField(flushModel(), 0, 'footer', 'date'))}
                    >
                      + Date
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setEditingHfSlot(null)}
                    >
                      Fermer
                    </button>
                  </div>
                ) : null}
                {section0?.footer !== undefined ? (
                  <div
                    className="pf-footer-edit pf-pagenum"
                    contentEditable
                    suppressContentEditableWarning
                    aria-label="Pied de page"
                    onFocus={() => setEditingHfSlot('footer')}
                    onBlur={(e) =>
                      onUpdateHeaderFooter('footer', e.currentTarget.innerText.replace(/\n$/, ''))
                    }
                  >
                    {renderHeaderFooterText(section0.footer, {
                      page: currentPageNum,
                      pages: pageSlices.length,
                      title: present.meta.title,
                    }) || `Page ${String(currentPageNum)} sur ${String(pageSlices.length)}`}
                  </div>
                ) : (
                  <div className="pf-pagenum" title="Double-cliquer pour éditer le pied de page">
                    {`Page ${String(currentPageNum)} sur ${String(pageSlices.length)}`}
                  </div>
                )}
              </footer>
              </div>
              </div>

              <CommentMargin
                document={present}
                activeCommentId={activeCommentId}
                onSelectComment={(cid, blockIndex) => {
                  setActiveCommentId(cid);
                  pmRef.current?.selectBlock(blockIndex);
                }}
                onChange={(next) => commit(next)}
              />
            </div>
          )}
        </div>

        {showReviews ? (
          <ReviewsPanel
            document={present}
            onChange={(next) => commit(next)}
            selectedBlock={selected}
            onRequestPrompt={setPromptReq}
            onAddAnchoredComment={addAnchoredComment}
            onClose={() => setShowReviews(false)}
          />
        ) : null}
        {showTools ? (
          <ToolsPanel
            document={present}
            onChange={(next) => commit(next)}
            selectedBlock={selected}
            compareBaseline={compareBaseline}
            onSetBaseline={setCompareBaseline}
            onRequestPrompt={setPromptReq}
            onOpenEquationPalette={() => setEqPaletteOpen(true)}
            onBatchMailMerge={onBatchMailMerge}
            onClose={() => setShowTools(false)}
          />
        ) : null}
      </div>

      <footer className="pf-status">
        <span className="pf-status-left">
          <span className="pf-status-pill">{activeStyleLabel}</span>
          <span className="pf-status-meta">{`Page ${String(currentPageNum)} / ${String(pageSlices.length)}`}</span>
          <button
            type="button"
            className="pf-status-stats-btn"
            title="Afficher les statistiques détaillées du document"
            onClick={() => setStatsOpen(true)}
          >
            {`${String(stats.words)} mot${stats.words > 1 ? 's' : ''} · ${String(stats.characters)} car.`}
          </button>
          {colCount > 1 ? <span className="pf-status-meta">{`${String(colCount)} colonnes`}</span> : null}
          {pmSel.listType !== undefined ? (
            <span className="pf-status-meta">{`Liste niv. ${String(pmSel.listLevel + 1)}`}</span>
          ) : null}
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
            <strong>Déposer pour ouvrir ou insérer dans PageForge</strong>
            <span>Documents (.docx, .odt, .rtf, .md, .html, .txt) ou images (.png, .jpg, .webp, .svg)</span>
          </div>
        </div>
      ) : null}

      <PromptDialog request={promptReq} onClose={() => setPromptReq(null)} />
      <DocumentStatsDialog
        open={statsOpen}
        stats={stats}
        pageCount={pageSlices.length}
        title={fileName ?? present.meta.title ?? 'Sans titre'}
        onClose={() => setStatsOpen(false)}
      />
      <StyleEditorDialog
        open={styleEditorOpen}
        document={present}
        initialStyleId={pmSel.styleId}
        onChange={(next) => commit(next)}
        onApplyStyle={applyStyle}
        onClose={() => setStyleEditorOpen(false)}
      />
      <EquationPalette
        open={eqPaletteOpen}
        onInsert={(linear) => commit(insertEquation(flushModel(), selected + 1, linear))}
        onClose={() => setEqPaletteOpen(false)}
      />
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

/** Convenience empty document for the shell. */
export function newDocument(title?: string): DocumentModel {
  return createEmptyDocument(title);
}
