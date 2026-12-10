/**
 * Main process — window, menu, disk, recovery, spellcheck, PDF export.
 */

import { appendFileSync, existsSync } from 'node:fs';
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
  type ConfirmRecoveryRequest,
  type DiscardChoice,
  type DocumentState,
  type ExportPdfRequest,
  type ExportPdfResult,
  type SaveBatchFilesRequest,
  type SaveFileRequest,
  type SaveTextRequest,
  type SpellCheckRequest,
  type UpdateStatus,
} from '../shared/ipc.cjs';
import {
  docxBytesToFallbackPdf,
  renderHtmlToPdfInElectron,
  shouldUseFallbackPdf,
} from './fallback-pdf.js';
import { readFileBytes, writeFileAtomic, writeTextFile } from './files.js';
import { installApplicationMenu } from './menu.js';
import {
  docxBytesToPdf,
  LIBREOFFICE_DOWNLOAD_URL,
  LibreOfficeExportError,
  LibreOfficeMissingError,
} from './libreoffice-pdf.js';
import {
  clearRecentFiles,
  isSupportedDocumentPath,
  readRecentFiles,
  recordRecentFile,
} from './recent-files.js';
import { clearRecovery, readRecovery, writeRecovery } from './recovery.js';
import {
  classifyNavigationUrl,
  PathAllowlist,
  sanitizeSpellCheckRequest,
} from './security.js';
import { addUserDictionaryWord, loadUserDictionary } from './user-dict.js';
import {
  CHECK_INTERVAL_MS,
  checkForUpdates,
  installMacDmgUpdate,
  readInstalledBuildNumber,
  resolveManifestUrl,
} from './updater.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const preloadPath = path.join(currentDirectory, '..', 'preload', 'preload.cjs');
const rendererEntry = path.join(currentDirectory, '..', 'renderer', 'index.html');
const developmentServerUrl = process.env.PAGEFORGE_RENDERER_URL;
const smokeTest = process.argv.includes('--smoke-test');
const WINDOW_BACKGROUND = '#f5f1ea';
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
let documentState: DocumentState = { dirty: false };
let allowClose = false;
let quitRequested = false;
let rendererReady = false;
let recentFilesCache: string[] = [];
let pendingExternalFilePath: string | null = null;
let updateStatus: UpdateStatus = { state: 'idle', currentVersion: app.getVersion() };
let updateCheckInFlight: Promise<UpdateStatus> | null = null;

function broadcastUpdateStatus(next: UpdateStatus): void {
  updateStatus = next;
  if (mainWindow !== null && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC.updateStatus, next);
  }
}

async function runUpdateCheck(interactive = false): Promise<UpdateStatus> {
  if (updateCheckInFlight !== null) return updateCheckInFlight;
  const currentVersion = app.getVersion();
  const currentBuild = readInstalledBuildNumber();
  const manifestUrl = resolveManifestUrl(app.getPath('userData'));
  broadcastUpdateStatus({ state: 'checking', currentVersion });

  updateCheckInFlight = (async () => {
    const result = await checkForUpdates({ currentVersion, currentBuild, manifestUrl });
    broadcastUpdateStatus(result);
    if (interactive) {
      const win = mainWindow ?? BrowserWindow.getFocusedWindow();
      if (win !== null && !win.isDestroyed()) {
        if (result.state === 'available') {
          await promptAndInstallUpdate(win, result);
        } else if (result.state === 'up-to-date') {
          await dialog.showMessageBox(win, {
            type: 'info',
            buttons: ['OK'],
            message: `PageForge ${currentVersion} est à jour.`,
            detail: 'Vous utilisez déjà la dernière version publiée.',
          });
        } else if (result.state === 'failed') {
          await dialog.showMessageBox(win, {
            type: 'warning',
            buttons: ['OK'],
            message: 'Impossible de vérifier les mises à jour.',
            detail: result.message,
          });
        }
      }
    }
    return result;
  })();

  try {
    return await updateCheckInFlight;
  } finally {
    updateCheckInFlight = null;
  }
}

async function promptAndInstallUpdate(
  win: BrowserWindow,
  available: Extract<UpdateStatus, { state: 'available' }>,
): Promise<{ ok: boolean; message?: string }> {
  const buttons =
    process.platform === 'darwin'
      ? ['Installer et relancer', 'Télécharger le DMG', 'Plus tard']
      : ['Télécharger la mise à jour', 'Plus tard'];
  const choice = await dialog.showMessageBox(win, {
    type: 'info',
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
    message: `PageForge ${available.latestVersion} est disponible`,
    detail: `Version installée : ${available.currentVersion}. Voulez-vous installer la mise à jour automatiquement ?`,
  });

  if (process.platform === 'darwin' && choice.response === 0) {
    if (available.url === undefined) {
      return { ok: false, message: 'URL de téléchargement absente du manifeste.' };
    }
    broadcastUpdateStatus({
      state: 'installing',
      currentVersion: available.currentVersion,
      latestVersion: available.latestVersion,
    });
    try {
      await installMacDmgUpdate({ url: available.url, sha256: available.sha256 });
      allowClose = true;
      app.quit();
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      broadcastUpdateStatus(available);
      const fallback = await dialog.showMessageBox(win, {
        type: 'error',
        buttons: ['Télécharger le DMG', 'Fermer'],
        defaultId: 0,
        cancelId: 1,
        message: 'Installation automatique impossible',
        detail: message,
      });
      if (fallback.response === 0 && available.url !== undefined) {
        await shell.openExternal(available.url);
      }
      return { ok: false, message };
    }
  }

  const downloadIdx = process.platform === 'darwin' ? 1 : 0;
  if (choice.response === downloadIdx && available.url !== undefined) {
    await shell.openExternal(available.url);
    return { ok: true };
  }
  return { ok: false };
}

function refreshApplicationMenu(): void {
  installApplicationMenu(() => mainWindow, {
    recentFiles: recentFilesCache,
    onCheckUpdates: () => {
      void runUpdateCheck(true);
    },
    onClearRecentFiles: () => {
      void (async () => {
        await clearRecentFiles(app.getPath('userData'));
        recentFilesCache = [];
        if (process.platform === 'darwin' || process.platform === 'win32') {
          app.clearRecentDocuments();
        }
        refreshApplicationMenu();
      })();
    },
  });
}

async function touchRecentFile(filePath: string): Promise<void> {
  if (!isSupportedDocumentPath(filePath)) return;
  try {
    recentFilesCache = await recordRecentFile(app.getPath('userData'), filePath);
    if (process.platform === 'darwin' || process.platform === 'win32') {
      app.addRecentDocument(filePath);
    }
    refreshApplicationMenu();
  } catch {
    // Non-fatal persistence error for recent files list.
  }
}

async function deliverExternalFile(filePath: string): Promise<void> {
  if (!isSupportedDocumentPath(filePath) || !existsSync(filePath)) return;
  const approved = authorizePath(filePath);
  await touchRecentFile(approved);
  if (mainWindow !== null && !mainWindow.isDestroyed() && rendererReady) {
    try {
      const bytes = await readFileBytes(approved);
      mainWindow.webContents.send(IPC.menuCommand, {
        command: 'open-external',
        path: approved,
        bytes,
      });
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      return;
    } catch {
      return;
    }
  }
  pendingExternalFilePath = approved;
}

function findInitialCliDocumentPath(argv: readonly string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (arg.startsWith('-')) continue;
    if (isSupportedDocumentPath(arg) && existsSync(arg)) {
      return path.resolve(arg);
    }
  }
  return null;
}

// Register macOS Finder open-file handler before `app.whenReady()`.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  void deliverExternalFile(filePath);
});

const DISCARD_CHOICES: readonly DiscardChoice[] = ['save', 'discard', 'cancel'];

function applyDocumentState(state: DocumentState): void {
  documentState = state;
  if (mainWindow === null || mainWindow.isDestroyed()) return;
  const name = state.path !== undefined ? path.basename(state.path) : 'Sans titre';
  mainWindow.setTitle(`${state.dirty ? '• ' : ''}${name} — PageForge`);
  if (process.platform === 'darwin') {
    mainWindow.setDocumentEdited(state.dirty);
    if (state.path !== undefined && authorizedPaths.has(state.path)) {
      mainWindow.setRepresentedFilename(state.path);
    } else {
      mainWindow.setRepresentedFilename('');
    }
  }
}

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
  // Safety net: never let a renderer `beforeunload` silently freeze window closing.
  win.webContents.on('will-prevent-unload', (event) => {
    event.preventDefault();
  });

  win.on('close', (event) => {
    if (allowClose || !rendererReady || win.webContents.isCrashed()) return;
    quitRequested = false;
    if (!documentState.dirty) return;
    event.preventDefault();
    win.webContents.send(IPC.menuCommand, { command: 'close-requested' });
  });

  if (developmentServerUrl !== undefined) {
    void win.loadURL(developmentServerUrl);
  } else {
    void win.loadFile(rendererEntry);
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      allowClose = false;
      quitRequested = false;
      documentState = { dirty: false };
      rendererReady = false;
    }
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
    await touchRecentFile(approved);
    return { path: approved, bytes };
  });

  ipcMain.handle(IPC.getRecentFiles, async () => {
    recentFilesCache = await readRecentFiles(app.getPath('userData'));
    refreshApplicationMenu();
    return recentFilesCache;
  });

  ipcMain.handle(IPC.openRecentFile, async (_event, rawPath: unknown) => {
    if (typeof rawPath !== 'string' || rawPath.trim() === '' || rawPath.includes('\0')) {
      return null;
    }
    const resolved = path.resolve(rawPath);
    // Strict allowlist: renderer may only request files already recorded in recentFilesCache.
    if (!recentFilesCache.includes(resolved) || !existsSync(resolved)) {
      throw new Error(`Document récent non autorisé ou introuvable : ${rawPath}`);
    }
    const approved = authorizePath(resolved);
    const bytes = await readFileBytes(approved);
    await touchRecentFile(approved);
    return { path: approved, bytes };
  });

  ipcMain.handle(IPC.clearRecentFiles, async () => {
    await clearRecentFiles(app.getPath('userData'));
    recentFilesCache = [];
    if (process.platform === 'darwin' || process.platform === 'win32') {
      app.clearRecentDocuments();
    }
    refreshApplicationMenu();
  });

  ipcMain.handle(IPC.consumePendingExternalFile, async () => {
    if (pendingExternalFilePath === null) return null;
    const candidate = pendingExternalFilePath;
    pendingExternalFilePath = null;
    if (!existsSync(candidate)) return null;
    const approved = authorizePath(candidate);
    const bytes = await readFileBytes(approved);
    await touchRecentFile(approved);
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

  ipcMain.handle(IPC.pickDirectory, async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const opts: OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win !== null ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const dirPath = result.filePaths[0];
    if (result.canceled || dirPath === undefined) return null;
    return authorizedPaths.authorizeDirectory(dirPath);
  });

  ipcMain.handle(IPC.saveBatchFiles, async (_event, request: SaveBatchFilesRequest) => {
    const dir = authorizedPaths.assertDirectoryWritable(request?.directory);
    const files = Array.isArray(request?.files) ? request.files : [];
    let count = 0;
    for (const item of files) {
      const target = authorizedPaths.confineBatchFilePath(dir, item?.name);
      await writeFileAtomic(target, item.bytes);
      count += 1;
    }
    return { ok: true as const, count, directory: dir };
  });

  ipcMain.handle(IPC.saveFile, async (_event, request: SaveFileRequest) => {
    const target = assertAuthorizedWritePath(request.path);
    await writeFileAtomic(target, request.bytes);
    if (request.clearRecovery !== false) {
      await clearRecovery(recoveryDirectory());
      await touchRecentFile(target);
    }
    return { ok: true as const, path: target };
  });

  ipcMain.handle(IPC.saveText, async (_event, request: SaveTextRequest) => {
    const target = assertAuthorizedWritePath(request.path);
    await writeTextFile(target, request.text);
    await clearRecovery(recoveryDirectory());
    await touchRecentFile(target);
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

  ipcMain.handle(IPC.confirmDiscard, async (_event, rawName: unknown): Promise<DiscardChoice> => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    if (win === null) return 'discard';
    const name =
      typeof rawName === 'string' && rawName.trim() !== ''
        ? rawName.replace(/\0/g, '').slice(0, 255)
        : 'Sans titre';
    const result = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Enregistrer', 'Ne pas enregistrer', 'Annuler'],
      defaultId: 0,
      cancelId: 2,
      message: `Voulez-vous enregistrer les modifications apportées à « ${name} » ?`,
      detail: 'Si vous ne les enregistrez pas, vos modifications seront perdues.',
    });
    const choice = DISCARD_CHOICES[result.response] ?? 'cancel';
    if (choice === 'cancel') quitRequested = false;
    return choice;
  });

  ipcMain.handle(
    IPC.confirmRecovery,
    async (_event, request: ConfirmRecoveryRequest): Promise<boolean> => {
      const win = mainWindow ?? BrowserWindow.getFocusedWindow();
      if (win === null) return false;
      const name =
        typeof request?.name === 'string' && request.name.trim() !== ''
          ? request.name.replace(/\0/g, '').slice(0, 255)
          : 'Sans titre';
      const savedAt = typeof request?.savedAt === 'string' ? request.savedAt : '';
      const result = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Récupérer', 'Ignorer'],
        defaultId: 0,
        cancelId: 1,
        message: `Récupérer la copie de secours de « ${name} » ?`,
        detail: savedAt !== '' ? `Sauvegardée automatiquement le ${savedAt}.` : undefined,
      });
      return result.response === 0;
    },
  );

  ipcMain.on(IPC.setDocumentState, (event, rawState: unknown) => {
    if (mainWindow === null || event.sender !== mainWindow.webContents) return;
    if (typeof rawState !== 'object' || rawState === null) return;
    const candidate = rawState as Record<string, unknown>;
    if (typeof candidate.dirty !== 'boolean') return;
    const docPath =
      typeof candidate.path === 'string' && authorizedPaths.has(candidate.path)
        ? candidate.path
        : undefined;
    applyDocumentState({ dirty: candidate.dirty, path: docPath });
  });

  ipcMain.on(IPC.closeWindow, (event) => {
    if (mainWindow === null || event.sender !== mainWindow.webContents) return;
    allowClose = true;
    const shouldQuit = quitRequested;
    quitRequested = false;
    if (shouldQuit) app.quit();
    else mainWindow.close();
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
      return { ok: true, bytes, engine: 'libreoffice' };
    } catch (err) {
      if (shouldUseFallbackPdf(err)) {
        try {
          const bytes = await docxBytesToFallbackPdf(
            request.docxBytes,
            renderHtmlToPdfInElectron,
          );
          return { ok: true, bytes, engine: 'builtin' };
        } catch (fallbackErr) {
          const message = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
          return { ok: false, error: 'failed', message };
        }
      }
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

  ipcMain.handle(IPC.getUpdateStatus, () => updateStatus);

  ipcMain.handle(IPC.checkUpdates, async () => runUpdateCheck(false));

  ipcMain.handle(IPC.installUpdate, async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    if (win === null || win.isDestroyed()) return { ok: false, message: 'Aucune fenêtre active.' };
    if (updateStatus.state !== 'available') {
      const refreshed = await runUpdateCheck(false);
      if (refreshed.state !== 'available') {
        return { ok: false, message: 'Aucune mise à jour disponible.' };
      }
      return promptAndInstallUpdate(win, refreshed);
    }
    return promptAndInstallUpdate(win, updateStatus);
  });

  ipcMain.on(IPC.ready, (event) => {
    rendererReady = true;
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

process.on('SIGTERM', () => {
  allowClose = true;
  app.quit();
});

app.on('before-quit', (event) => {
  if (
    allowClose ||
    mainWindow === null ||
    mainWindow.isDestroyed() ||
    !rendererReady ||
    mainWindow.webContents.isCrashed() ||
    !documentState.dirty
  ) {
    return;
  }
  quitRequested = true;
  event.preventDefault();
  mainWindow.webContents.send(IPC.menuCommand, { command: 'close-requested' });
});

app.whenReady().then(async () => {
  smokeLog('PAGEFORGE_MAIN_READY');
  void loadUserDictionary(app.getPath('userData'));
  recentFilesCache = await readRecentFiles(app.getPath('userData'));
  if (pendingExternalFilePath === null) {
    const cliDoc = findInitialCliDocumentPath(process.argv);
    if (cliDoc !== null) {
      pendingExternalFilePath = authorizePath(cliDoc);
    }
  }
  registerIpc();
  refreshApplicationMenu();
  mainWindow = createWindow();

  const updaterDisabled =
    smokeTest ||
    process.env.PAGEFORGE_DISABLE_UPDATER === '1' ||
    process.env.NODE_ENV === 'test' ||
    process.argv.some((a) => a.startsWith('--remote-debugging-port'));
  if (!updaterDisabled) {
    const startupTimer = setTimeout(() => {
      void runUpdateCheck(false);
    }, 2_500);
    startupTimer.unref();
    const interval = setInterval(() => {
      void runUpdateCheck(false);
    }, CHECK_INTERVAL_MS);
    interval.unref();
  }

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
