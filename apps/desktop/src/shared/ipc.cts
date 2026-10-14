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
  menuCommand: 'pageforge:menu-command',
  smokeResult: 'pageforge:smoke-result',
} as const;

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
