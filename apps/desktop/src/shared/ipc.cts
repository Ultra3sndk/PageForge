/**
 * Typed IPC contract between main and renderer.
 *
 * Compiled as CommonJS so the preload bundle and the main process share one
 * shape without pulling a bundler into the main process for this file alone.
 */

export const IPC = {
  ready: 'pageforge:ready',
  openFile: 'pageforge:open-file',
  saveFile: 'pageforge:save-file',
  saveText: 'pageforge:save-text',
  pickOpen: 'pageforge:pick-open',
  pickSave: 'pageforge:pick-save',
  autosave: 'pageforge:autosave',
  clearRecovery: 'pageforge:clear-recovery',
  getRecovery: 'pageforge:get-recovery',
  print: 'pageforge:print',
  printToPdf: 'pageforge:print-to-pdf',
  spellCheck: 'pageforge:spell-check',
  menuCommand: 'pageforge:menu-command',
  smokeResult: 'pageforge:smoke-result',
} as const;

export type SpellLocale = 'fr' | 'en' | 'de';

export interface SpellCheckRequest {
  text: string;
  locale: SpellLocale;
}

export interface SpellCheckResponse {
  spelling: Array<{
    word: string;
    offset: number;
    length: number;
    suggestions: string[];
    locale: SpellLocale;
  }>;
  grammar: Array<{
    message: string;
    offset: number;
    length: number;
    locale: SpellLocale;
  }>;
}

export interface PrintToPdfSection {
  html: string;
  pageWidthMicrons: number;
  pageHeightMicrons: number;
  headerTemplate?: string;
  footerTemplate?: string;
  /** First-page header when the section uses titlePg. */
  headerTemplateFirst?: string;
  footerTemplateFirst?: string;
  /** Even-page header when the section uses different odd/even. */
  headerTemplateEven?: string;
  footerTemplateEven?: string;
  /** Per-section override; defaults to the request flag. */
  displayHeaderFooter?: boolean;
}

export interface PrintToPdfRequest {
  html: string;
  pageWidthMicrons?: number;
  pageHeightMicrons?: number;
  /** Chromium print header (supports pageNumber / totalPages classes). */
  headerTemplate?: string;
  /** Chromium print footer (supports pageNumber / totalPages classes). */
  footerTemplate?: string;
  /** When false, skip Chromium header/footer bands (saves vertical space). */
  displayHeaderFooter?: boolean;
  /**
   * Heading titles for /Outlines (injected after printToPDF — Chromium outline
   * generation is unreliable on Electron 44).
   */
  outline?: Array<{ title: string; level?: number; pageIndex?: number }>;
  /**
   * Per-section jobs: when present, `htmlToPdf` prints each section (with its
   * own header/footer / first / even templates) and merges the PDFs.
   */
  sections?: PrintToPdfSection[];
}

export interface OpenedFile {
  path: string;
  bytes: Uint8Array;
}

export interface SaveFileRequest {
  path: string;
  bytes: Uint8Array;
}

export interface SaveFileResult {
  ok: true;
  path: string;
}

export interface SaveTextRequest {
  path: string;
  text: string;
}

export interface AutosaveRequest {
  name: string;
  documentPath?: string;
  bytes: Uint8Array;
}

export interface RecoveredDocument {
  entry: {
    file: string;
    documentPath?: string;
    name: string;
    savedAt: string;
  };
  bytes: Uint8Array;
}

export type MenuCommand =
  | { command: 'new' }
  | { command: 'open' }
  | { command: 'save' }
  | { command: 'save-as' }
  | { command: 'export-pdf' }
  | { command: 'print' }
  | { command: 'zoom-in' }
  | { command: 'zoom-out' }
  | { command: 'zoom-reset' }
  | { command: 'page-setup' };

export type CommandMessage =
  | { command: 'check-roundtrip'; path: string }
  | { command: 'check-autosave'; intervalMs: number };
