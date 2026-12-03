/**
 * Preload bridge — sandboxed, context-isolated.
 */

import { contextBridge, ipcRenderer } from 'electron';

import {
  IPC,
  type AddUserWordRequest,
  type AddUserWordResult,
  type AutosaveRequest,
  type ExportPdfRequest,
  type ExportPdfResult,
  type MenuCommand,
  type OpenedFile,
  type RecoveredDocument,
  type SaveFileRequest,
  type SaveFileResult,
  type SaveTextRequest,
  type SpellCheckRequest,
  type SpellCheckResponse,
} from '../shared/ipc.cjs';

export interface PageForgeBridge {
  pickOpen: () => Promise<OpenedFile | null>;
  pickSave: (defaultPath?: string) => Promise<string | null>;
  saveFile: (request: SaveFileRequest) => Promise<SaveFileResult>;
  saveText: (request: SaveTextRequest) => Promise<SaveFileResult>;
  autosave: (request: AutosaveRequest) => Promise<void>;
  getRecovery: () => Promise<RecoveredDocument | null>;
  clearRecovery: () => Promise<void>;
  print: () => Promise<void>;
  exportPdf: (request: ExportPdfRequest) => Promise<ExportPdfResult>;
  spellCheck: (request: SpellCheckRequest) => Promise<SpellCheckResponse>;
  addUserWord: (request: AddUserWordRequest) => Promise<AddUserWordResult>;
  ready: () => void;
  onMenuCommand: (listener: (command: MenuCommand) => void) => () => void;
}

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: unknown, payload: T): void => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.off(channel, handler);
  };
}

const bridge: PageForgeBridge = {
  pickOpen: () => ipcRenderer.invoke(IPC.pickOpen) as Promise<OpenedFile | null>,
  pickSave: (defaultPath) => ipcRenderer.invoke(IPC.pickSave, defaultPath) as Promise<string | null>,
  saveFile: (request) => ipcRenderer.invoke(IPC.saveFile, request) as Promise<SaveFileResult>,
  saveText: (request) => ipcRenderer.invoke(IPC.saveText, request) as Promise<SaveFileResult>,
  autosave: (request) => ipcRenderer.invoke(IPC.autosave, request) as Promise<void>,
  getRecovery: () => ipcRenderer.invoke(IPC.getRecovery) as Promise<RecoveredDocument | null>,
  clearRecovery: () => ipcRenderer.invoke(IPC.clearRecovery) as Promise<void>,
  print: () => ipcRenderer.invoke(IPC.print) as Promise<void>,
  exportPdf: (request) => ipcRenderer.invoke(IPC.exportPdf, request) as Promise<ExportPdfResult>,
  spellCheck: (request) => ipcRenderer.invoke(IPC.spellCheck, request) as Promise<SpellCheckResponse>,
  addUserWord: (request) => ipcRenderer.invoke(IPC.addUserWord, request) as Promise<AddUserWordResult>,
  ready: () => ipcRenderer.send(IPC.ready),
  onMenuCommand: (listener) => subscribe<MenuCommand>(IPC.menuCommand, listener),
};

contextBridge.exposeInMainWorld('pageforge', bridge);
