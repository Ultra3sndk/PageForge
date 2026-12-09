/**
 * Preload bridge — sandboxed, context-isolated.
 */

import { contextBridge, ipcRenderer } from 'electron';

import {
  IPC,
  type AddUserWordRequest,
  type AddUserWordResult,
  type AutosaveRequest,
  type ConfirmRecoveryRequest,
  type DiscardChoice,
  type DocumentState,
  type ExportPdfRequest,
  type ExportPdfResult,
  type MenuCommand,
  type OpenedFile,
  type RecoveredDocument,
  type SaveBatchFilesRequest,
  type SaveBatchFilesResult,
  type SaveFileRequest,
  type SaveFileResult,
  type SaveTextRequest,
  type SpellCheckRequest,
  type SpellCheckResponse,
  type UpdateStatus,
} from '../shared/ipc.cjs';

export interface PageForgeBridge {
  pickOpen: () => Promise<OpenedFile | null>;
  pickSave: (defaultPath?: string) => Promise<string | null>;
  pickDirectory: () => Promise<string | null>;
  saveBatchFiles: (request: SaveBatchFilesRequest) => Promise<SaveBatchFilesResult>;
  getRecentFiles: () => Promise<string[]>;
  openRecentFile: (filePath: string) => Promise<OpenedFile | null>;
  clearRecentFiles: () => Promise<void>;
  consumePendingExternalFile: () => Promise<OpenedFile | null>;
  saveFile: (request: SaveFileRequest) => Promise<SaveFileResult>;
  saveText: (request: SaveTextRequest) => Promise<SaveFileResult>;
  autosave: (request: AutosaveRequest) => Promise<void>;
  getRecovery: () => Promise<RecoveredDocument | null>;
  clearRecovery: () => Promise<void>;
  confirmDiscard: (name: string) => Promise<DiscardChoice>;
  confirmRecovery: (request: ConfirmRecoveryRequest) => Promise<boolean>;
  setDocumentState: (state: DocumentState) => void;
  closeWindow: () => void;
  print: () => Promise<void>;
  exportPdf: (request: ExportPdfRequest) => Promise<ExportPdfResult>;
  spellCheck: (request: SpellCheckRequest) => Promise<SpellCheckResponse>;
  addUserWord: (request: AddUserWordRequest) => Promise<AddUserWordResult>;
  getUpdateStatus: () => Promise<UpdateStatus>;
  checkUpdates: () => Promise<UpdateStatus>;
  installUpdate: () => Promise<{ ok: boolean; message?: string }>;
  onUpdateStatus: (listener: (status: UpdateStatus) => void) => () => void;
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
  pickDirectory: () => ipcRenderer.invoke(IPC.pickDirectory) as Promise<string | null>,
  saveBatchFiles: (request) =>
    ipcRenderer.invoke(IPC.saveBatchFiles, request) as Promise<SaveBatchFilesResult>,
  getRecentFiles: () => ipcRenderer.invoke(IPC.getRecentFiles) as Promise<string[]>,
  openRecentFile: (filePath) =>
    ipcRenderer.invoke(IPC.openRecentFile, filePath) as Promise<OpenedFile | null>,
  clearRecentFiles: () => ipcRenderer.invoke(IPC.clearRecentFiles) as Promise<void>,
  consumePendingExternalFile: () =>
    ipcRenderer.invoke(IPC.consumePendingExternalFile) as Promise<OpenedFile | null>,
  saveFile: (request) => ipcRenderer.invoke(IPC.saveFile, request) as Promise<SaveFileResult>,
  saveText: (request) => ipcRenderer.invoke(IPC.saveText, request) as Promise<SaveFileResult>,
  autosave: (request) => ipcRenderer.invoke(IPC.autosave, request) as Promise<void>,
  getRecovery: () => ipcRenderer.invoke(IPC.getRecovery) as Promise<RecoveredDocument | null>,
  clearRecovery: () => ipcRenderer.invoke(IPC.clearRecovery) as Promise<void>,
  confirmDiscard: (name) => ipcRenderer.invoke(IPC.confirmDiscard, name) as Promise<DiscardChoice>,
  confirmRecovery: (request) => ipcRenderer.invoke(IPC.confirmRecovery, request) as Promise<boolean>,
  setDocumentState: (state) => ipcRenderer.send(IPC.setDocumentState, state),
  closeWindow: () => ipcRenderer.send(IPC.closeWindow),
  print: () => ipcRenderer.invoke(IPC.print) as Promise<void>,
  exportPdf: (request) => ipcRenderer.invoke(IPC.exportPdf, request) as Promise<ExportPdfResult>,
  spellCheck: (request) => ipcRenderer.invoke(IPC.spellCheck, request) as Promise<SpellCheckResponse>,
  addUserWord: (request) => ipcRenderer.invoke(IPC.addUserWord, request) as Promise<AddUserWordResult>,
  getUpdateStatus: () => ipcRenderer.invoke(IPC.getUpdateStatus) as Promise<UpdateStatus>,
  checkUpdates: () => ipcRenderer.invoke(IPC.checkUpdates) as Promise<UpdateStatus>,
  installUpdate: () =>
    ipcRenderer.invoke(IPC.installUpdate) as Promise<{ ok: boolean; message?: string }>,
  onUpdateStatus: (listener) => subscribe<UpdateStatus>(IPC.updateStatus, listener),
  ready: () => ipcRenderer.send(IPC.ready),
  onMenuCommand: (listener) => subscribe<MenuCommand>(IPC.menuCommand, listener),
};

contextBridge.exposeInMainWorld('pageforge', bridge);
