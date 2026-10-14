/**
 * Preload bridge — sandboxed, context-isolated.
 */

import { contextBridge, ipcRenderer } from 'electron';

import {
  IPC,
  type AutosaveRequest,
  type MenuCommand,
  type OpenedFile,
  type PrintToPdfRequest,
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
  openFile: (filePath: string) => Promise<OpenedFile>;
  saveFile: (request: SaveFileRequest) => Promise<SaveFileResult>;
  saveText: (request: SaveTextRequest) => Promise<SaveFileResult>;
  autosave: (request: AutosaveRequest) => Promise<void>;
  getRecovery: () => Promise<RecoveredDocument | null>;
  clearRecovery: () => Promise<void>;
  print: () => Promise<void>;
  printToPdf: (request: PrintToPdfRequest) => Promise<Uint8Array>;
  spellCheck: (request: SpellCheckRequest) => Promise<SpellCheckResponse>;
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
  openFile: (filePath) => ipcRenderer.invoke(IPC.openFile, filePath) as Promise<OpenedFile>,
  saveFile: (request) => ipcRenderer.invoke(IPC.saveFile, request) as Promise<SaveFileResult>,
  saveText: (request) => ipcRenderer.invoke(IPC.saveText, request) as Promise<SaveFileResult>,
  autosave: (request) => ipcRenderer.invoke(IPC.autosave, request) as Promise<void>,
  getRecovery: () => ipcRenderer.invoke(IPC.getRecovery) as Promise<RecoveredDocument | null>,
  clearRecovery: () => ipcRenderer.invoke(IPC.clearRecovery) as Promise<void>,
  print: () => ipcRenderer.invoke(IPC.print) as Promise<void>,
  printToPdf: (request) => ipcRenderer.invoke(IPC.printToPdf, request) as Promise<Uint8Array>,
  spellCheck: (request) => ipcRenderer.invoke(IPC.spellCheck, request) as Promise<SpellCheckResponse>,
  ready: () => ipcRenderer.send(IPC.ready),
  onMenuCommand: (listener) => subscribe<MenuCommand>(IPC.menuCommand, listener),
};

contextBridge.exposeInMainWorld('pageforge', bridge);
