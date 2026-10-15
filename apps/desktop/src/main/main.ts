/**
 * Main process — window, menu, disk, recovery.
 */

import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BrowserWindow, app, dialog, ipcMain } from 'electron';
import { checkText } from '@pageforge/spell/node';

import {
  IPC,
  type AutosaveRequest,
  type ExportPdfRequest,
  type ExportPdfResult,
  type SaveFileRequest,
  type SaveTextRequest,
  type SpellCheckRequest,
} from '../shared/ipc.cjs';
import { readFileBytes, writeFileAtomic, writeTextFile } from './files.js';
import { installApplicationMenu } from './menu.js';
import {
  docxBytesToPdf,
  LIBREOFFICE_DOWNLOAD_URL,
  LibreOfficeExportError,
  LibreOfficeMissingError,
} from './libreoffice-pdf.js';
import { clearRecovery, readRecovery, writeRecovery } from './recovery.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const preloadPath = path.join(currentDirectory, '..', 'preload', 'preload.cjs');
const rendererEntry = path.join(currentDirectory, '..', 'renderer', 'index.html');
const developmentServerUrl = process.env.PAGEFORGE_RENDERER_URL;
const smokeTest = process.argv.includes('--smoke-test');
const WINDOW_BACKGROUND = '#f7f4ef';
const SMOKE_TEST_TIMEOUT_MS =
  Number.parseInt(process.env.PAGEFORGE_SMOKE_TIMEOUT_MS ?? '', 10) || 60_000;

function recoveryDirectory(): string {
  return path.join(app.getPath('userData'), 'recovery');
}

function smokeLog(message: string): void {
  const logPath = process.env.PAGEFORGE_SMOKE_LOG;
  if (logPath === undefined) {
    console.log(message);
    return;
  }
  appendFileSync(logPath, `${message}\n`);
}

if (process.env.PAGEFORGE_USER_DATA !== undefined) {
  app.setPath('userData', process.env.PAGEFORGE_USER_DATA);
}

let mainWindow: BrowserWindow | null = null;

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 860,
    backgroundColor: WINDOW_BACKGROUND,
    show: !smokeTest,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (developmentServerUrl !== undefined) {
    void win.loadURL(developmentServerUrl);
  } else {
    void win.loadFile(rendererEntry);
  }

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  return win;
}

function registerIpc(): void {
  ipcMain.handle(IPC.pickOpen, async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [
        { name: 'Documents', extensions: ['docx', 'odt', 'rtf', 'txt', 'md', 'html', 'htm'] },
        { name: 'Word', extensions: ['docx'] },
        { name: 'All', extensions: ['*'] },
      ],
    });
    const filePath = result.filePaths[0];
    if (result.canceled || filePath === undefined) return null;
    const bytes = await readFileBytes(filePath);
    return { path: filePath, bytes };
  });

  ipcMain.handle(IPC.pickSave, async (_event, defaultPath?: string) => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      defaultPath,
      filters: [
        { name: 'Word (.docx)', extensions: ['docx'] },
        { name: 'OpenDocument (.odt)', extensions: ['odt'] },
        { name: 'Rich Text (.rtf)', extensions: ['rtf'] },
        { name: 'Text (.txt)', extensions: ['txt'] },
        { name: 'Markdown (.md)', extensions: ['md'] },
        { name: 'HTML (.html)', extensions: ['html'] },
        { name: 'PDF (.pdf)', extensions: ['pdf'] },
      ],
    });
    if (result.canceled || result.filePath === undefined) return null;
    return result.filePath;
  });

  ipcMain.handle(IPC.openFile, async (_event, filePath: string) => {
    const bytes = await readFileBytes(filePath);
    return { path: filePath, bytes };
  });

  ipcMain.handle(IPC.saveFile, async (_event, request: SaveFileRequest) => {
    await writeFileAtomic(request.path, request.bytes);
    await clearRecovery(recoveryDirectory());
    return { ok: true as const, path: request.path };
  });

  ipcMain.handle(IPC.saveText, async (_event, request: SaveTextRequest) => {
    await writeTextFile(request.path, request.text);
    return { ok: true as const, path: request.path };
  });

  ipcMain.handle(IPC.autosave, async (_event, request: AutosaveRequest) => {
    await writeRecovery(recoveryDirectory(), request);
  });

  ipcMain.handle(IPC.getRecovery, async () => readRecovery(recoveryDirectory()));

  ipcMain.handle(IPC.clearRecovery, async () => {
    await clearRecovery(recoveryDirectory());
  });

  ipcMain.handle(IPC.print, async () => {
    const win = mainWindow;
    if (win === null) return;
    await win.webContents.print({ silent: false });
  });

  ipcMain.handle(IPC.exportPdf, async (_event, request: ExportPdfRequest): Promise<ExportPdfResult> => {
    try {
      const bytes = await docxBytesToPdf(request.docxBytes);
      return { ok: true, bytes };
    } catch (err) {
      if (err instanceof LibreOfficeMissingError) {
        return {
          ok: false,
          error: 'libreoffice-missing',
          message: err.message,
          downloadUrl: err.downloadUrl || LIBREOFFICE_DOWNLOAD_URL,
        };
      }
      if (err instanceof LibreOfficeExportError) {
        return {
          ok: false,
          error: err.code === 'TIMEOUT' ? 'timeout' : 'failed',
          message: err.message,
        };
      }
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: 'failed', message };
    }
  });

  ipcMain.handle(IPC.spellCheck, async (_event, request: SpellCheckRequest) => {
    return checkText(request.text, request.locale);
  });

  ipcMain.on(IPC.ready, (event) => {
    smokeLog('PAGEFORGE_READY');
    if (smokeTest) {
      event.sender.send(IPC.menuCommand, { command: 'new' });
      smokeLog('PAGEFORGE_SMOKE_OK');
      app.exit(0);
    }
  });
}

app.whenReady().then(() => {
  smokeLog('PAGEFORGE_MAIN_READY');
  registerIpc();
  installApplicationMenu(() => mainWindow);
  mainWindow = createWindow();

  if (smokeTest) {
    setTimeout(() => {
      smokeLog('PAGEFORGE_SMOKE_TIMEOUT');
      app.exit(1);
    }, SMOKE_TEST_TIMEOUT_MS);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
