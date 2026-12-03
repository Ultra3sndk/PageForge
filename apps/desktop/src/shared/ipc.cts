/**
 * Typed IPC contract between main and renderer.
 *
 * Compiled as CommonJS so the preload bundle and the main process share one
 * shape without pulling a bundler into the main process for this file alone.
 */

export const IPC = {
  ready: 'pageforge:ready',
  saveFile: 'pageforge:save-file',
  saveText: 'pageforge:save-text',
  pickOpen: 'pageforge:pick-open',
  pickSave: 'pageforge:pick-save',
  autosave: 'pageforge:autosave',
  clearRecovery: 'pageforge:clear-recovery',
  getRecovery: 'pageforge:get-recovery',
  print: 'pageforge:print',
  exportPdf: 'pageforge:export-pdf',
  spellCheck: 'pageforge:spell-check',
  addUserWord: 'pageforge:add-user-word',
  menuCommand: 'pageforge:menu-command',
} as const;

export type SpellLocale = 'fr' | 'en' | 'de';

export interface SpellCheckRequest {
  text: string;
  locale: SpellLocale;
}

export interface AddUserWordRequest {
  word: string;
  locale: SpellLocale;
}

export interface AddUserWordResult {
  ok: true;
  word: string;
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

/** Docx bytes produced by `@pageforge/docx-io` `writeDocument`. */
export interface ExportPdfRequest {
  docxBytes: Uint8Array;
}

export type ExportPdfResult =
  | { ok: true; bytes: Uint8Array }
  | {
      ok: false;
      error: 'libreoffice-missing' | 'timeout' | 'failed';
      message: string;
      downloadUrl?: string;
    };

export interface OpenedFile {
  path: string;
  bytes: Uint8Array;
}

export interface SaveFileRequest {
  path: string;
  bytes: Uint8Array;
  /** When false (e.g. PDF export), leaves the autosave recovery journal intact. */
  clearRecovery?: boolean;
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
    schemaVersion?: number;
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
  | { command: 'undo' }
  | { command: 'redo' }
  | { command: 'zoom-in' }
  | { command: 'zoom-out' }
  | { command: 'zoom-reset' }
  | { command: 'page-setup' };
