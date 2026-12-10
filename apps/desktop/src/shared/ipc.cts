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
  pickDirectory: 'pageforge:pick-directory',
  saveBatchFiles: 'pageforge:save-batch-files',
  getRecentFiles: 'pageforge:get-recent-files',
  openRecentFile: 'pageforge:open-recent-file',
  clearRecentFiles: 'pageforge:clear-recent-files',
  consumePendingExternalFile: 'pageforge:consume-pending-external-file',
  autosave: 'pageforge:autosave',
  clearRecovery: 'pageforge:clear-recovery',
  getRecovery: 'pageforge:get-recovery',
  print: 'pageforge:print',
  exportPdf: 'pageforge:export-pdf',
  spellCheck: 'pageforge:spell-check',
  addUserWord: 'pageforge:add-user-word',
  confirmDiscard: 'pageforge:confirm-discard',
  confirmRecovery: 'pageforge:confirm-recovery',
  setDocumentState: 'pageforge:set-document-state',
  closeWindow: 'pageforge:close-window',
  getUpdateStatus: 'pageforge:get-update-status',
  checkUpdates: 'pageforge:check-updates',
  installUpdate: 'pageforge:install-update',
  updateStatus: 'pageforge:update-status',
  menuCommand: 'pageforge:menu-command',
} as const;

export type UpdateStatus =
  | { state: 'idle'; currentVersion: string }
  | { state: 'checking'; currentVersion: string }
  | { state: 'up-to-date'; currentVersion: string }
  | {
      state: 'available';
      currentVersion: string;
      latestVersion: string;
      build?: number;
      url?: string;
      sha256?: string;
    }
  | { state: 'installing'; currentVersion: string; latestVersion: string }
  | { state: 'failed'; currentVersion: string; message: string };

export type TemplateId = 'blank' | 'letter' | 'report' | 'cv';

export type DiscardChoice = 'save' | 'discard' | 'cancel';

export interface DocumentState {
  path?: string;
  dirty: boolean;
}

export interface ConfirmRecoveryRequest {
  name: string;
  savedAt: string;
}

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
  | { ok: true; bytes: Uint8Array; engine?: 'libreoffice' | 'builtin' }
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

export interface SaveBatchFilesRequest {
  directory: string;
  files: Array<{ name: string; bytes: Uint8Array }>;
}

export interface SaveBatchFilesResult {
  ok: true;
  count: number;
  directory: string;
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
  | { command: 'new-template'; templateId: TemplateId }
  | { command: 'open' }
  | { command: 'open-recent'; path: string }
  | { command: 'open-external'; path: string; bytes: Uint8Array }
  | { command: 'save' }
  | { command: 'save-as' }
  | { command: 'export-pdf' }
  | { command: 'print' }
  | { command: 'undo' }
  | { command: 'redo' }
  | { command: 'find' }
  | { command: 'replace' }
  | { command: 'spell-check' }
  | { command: 'toggle-navigation' }
  | { command: 'toggle-reviews' }
  | { command: 'toggle-tools' }
  | { command: 'command-palette' }
  | { command: 'shortcuts' }
  | { command: 'zoom-in' }
  | { command: 'zoom-out' }
  | { command: 'zoom-reset' }
  | { command: 'page-setup' }
  | { command: 'close-requested' };
