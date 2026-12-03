/**
 * Main process — window, menu, disk, recovery, spellcheck, PDF export.
 */

import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  shell,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';
import { checkText, normalizeLocale } from '@pageforge/spell/node';

import {
  IPC,
  type AddUserWordRequest,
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
import {
  classifyNavigationUrl,
  PathAllowlist,
  sanitizeSpellCheckRequest,
} from './security.js';
import { addUserDictionaryWord, loadUserDictionary } from './user-dict.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const preloadPath = path.join(currentDirectory, '..', 'preload', 'preload.cjs');
const rendererEntry = path.join(currentDirectory, '..', 'renderer', 'index.html');
const developmentServerUrl = process.env.PAGEFORGE_RENDERER_URL;
const smokeTest = process.argv.includes('--smoke-test');
const WINDOW_BACKGROUND = '#f7f4ef';
const SMOKE_TEST_TIMEOUT_MS =
  Number.parseInt(process.env.PAGEFORGE_SMOKE_TIMEOUT_MS ?? '', 10) || 60_000;

/** User-approved file paths (populated only via OS pickers or recovery metadata). */
const authorizedPaths = new PathAllowlist();

function authorizePath(filePath: string): string {
  return authorizedPaths.authorize(filePath);
}

function assertAuthorizedWritePath(filePath: string): string {
  return authorizedPaths.assertWritable(filePath);
}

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

  // Never open external URLs inside an Electron BrowserWindow; route safe http(s) to OS browser.
  const allowedOrigin =
    developmentServerUrl !== undefined ? new URL(developmentServerUrl).origin : 'file://';
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (classifyNavigationUrl(url, allowedOrigin) === 'external') {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const decision = classifyNavigationUrl(url, allowedOrigin);
    if (decision !== 'allow') {
      event.preventDefault();
      if (decision === 'external') {
        void shell.openExternal(url);
      }
    }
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
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const opts: OpenDialogOptions = {
      properties: ['openFile'],
      filters: [
        { name: 'Documents', extensions: ['docx', 'odt', 'rtf', 'txt', 'md', 'html', 'htm'] },
        { name: 'Word', extensions: ['docx'] },
        { name: 'All', extensions: ['*'] },
      ],
    };
    const result = win !== null ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const filePath = result.filePaths[0];
    if (result.canceled || filePath === undefined) return null;
    const approved = authorizePath(filePath);
    const bytes = await readFileBytes(approved);
    return { path: approved, bytes };
  });

  ipcMain.handle(IPC.pickSave, async (_event, defaultPath?: string) => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const opts: SaveDialogOptions = {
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
    };
    const result = win !== null ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (result.canceled || result.filePath === undefined) return null;
    return authorizePath(result.filePath);
  });

  ipcMain.handle(IPC.saveFile, async (_event, request: SaveFileRequest) => {
    const target = assertAuthorizedWritePath(request.path);
    await writeFileAtomic(target, request.bytes);
    if (request.clearRecovery !== false) {
      await clearRecovery(recoveryDirectory());
    }
    return { ok: true as const, path: target };
  });

  ipcMain.handle(IPC.saveText, async (_event, request: SaveTextRequest) => {
    const target = assertAuthorizedWritePath(request.path);
    await writeTextFile(target, request.text);
    await clearRecovery(recoveryDirectory());
    return { ok: true as const, path: target };
  });

  ipcMain.handle(IPC.autosave, async (_event, request: AutosaveRequest) => {
    await writeRecovery(recoveryDirectory(), request);
  });

  ipcMain.handle(IPC.getRecovery, async () => {
    const recovered = await readRecovery(recoveryDirectory());
    if (recovered?.entry.documentPath !== undefined) {
      authorizePath(recovered.entry.documentPath);
    }
    return recovered;
  });

  ipcMain.handle(IPC.clearRecovery, async () => {
    await clearRecovery(recoveryDirectory());
  });

  ipcMain.handle(IPC.print, async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    if (win === null) return;
    await new Promise<void>((resolve, reject) => {
      win.webContents.print({ silent: false }, (success, failureReason) => {
        if (success || failureReason === 'cancelled') resolve();
        else reject(new Error(failureReason || 'Impression annulée ou en échec.'));
      });
    });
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
    const { text, locale } = sanitizeSpellCheckRequest(request);
    return checkText(text, locale);
  });

  ipcMain.handle(IPC.addUserWord, async (_event, request: AddUserWordRequest) => {
    const locale = normalizeLocale(request?.locale);
    return addUserDictionaryWord(app.getPath('userData'), request?.word, locale);
  });

  ipcMain.on(IPC.ready, (event) => {
    smokeLog('PAGEFORGE_READY');
    if (smokeTest) {
      event.sender.send(IPC.menuCommand, { command: 'new' });
      setTimeout(() => {
        smokeLog('PAGEFORGE_SMOKE_OK');
        app.exit(0);
      }, 50);
    }
  });
}

app.whenReady().then(() => {
  smokeLog('PAGEFORGE_MAIN_READY');
  void loadUserDictionary(app.getPath('userData'));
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
