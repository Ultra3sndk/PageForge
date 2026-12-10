export {};

declare global {
  type PageForgeTemplateId = 'blank' | 'letter' | 'report' | 'cv';

  type PageForgeMenuCommand =
    | { command: 'new' }
    | { command: 'new-template'; templateId: PageForgeTemplateId }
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

  type PageForgeUpdateStatus =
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

  type PageForgeDiscardChoice = 'save' | 'discard' | 'cancel';

  type SpellLocale = 'fr' | 'en' | 'de';

  type PageForgeExportPdfResult =
    | { ok: true; bytes: Uint8Array; engine?: 'libreoffice' | 'builtin' }
    | {
        ok: false;
        error: 'libreoffice-missing' | 'timeout' | 'failed';
        message: string;
        downloadUrl?: string;
      };

  interface PageForgeBridge {
    pickOpen: () => Promise<{ path: string; bytes: Uint8Array } | null>;
    pickSave: (defaultPath?: string) => Promise<string | null>;
    pickDirectory: () => Promise<string | null>;
    saveBatchFiles: (request: {
      directory: string;
      files: Array<{ name: string; bytes: Uint8Array }>;
    }) => Promise<{ ok: true; count: number; directory: string }>;
    getRecentFiles: () => Promise<string[]>;
    openRecentFile: (filePath: string) => Promise<{ path: string; bytes: Uint8Array } | null>;
    clearRecentFiles: () => Promise<void>;
    consumePendingExternalFile: () => Promise<{ path: string; bytes: Uint8Array } | null>;
    saveFile: (request: {
      path: string;
      bytes: Uint8Array;
      clearRecovery?: boolean;
    }) => Promise<{ ok: true; path: string }>;
    saveText: (request: { path: string; text: string }) => Promise<{ ok: true; path: string }>;
    autosave: (request: {
      name: string;
      documentPath?: string;
      bytes: Uint8Array;
    }) => Promise<void>;
    getRecovery: () => Promise<{
      entry: { schemaVersion?: number; file: string; documentPath?: string; name: string; savedAt: string };
      bytes: Uint8Array;
    } | null>;
    clearRecovery: () => Promise<void>;
    confirmDiscard: (name: string) => Promise<PageForgeDiscardChoice>;
    confirmRecovery: (request: { name: string; savedAt: string }) => Promise<boolean>;
    setDocumentState: (state: { path?: string; dirty: boolean }) => void;
    closeWindow: () => void;
    print: () => Promise<void>;
    exportPdf: (request: { docxBytes: Uint8Array }) => Promise<PageForgeExportPdfResult>;
    spellCheck: (request: {
      text: string;
      locale: SpellLocale;
    }) => Promise<{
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
    }>;
    addUserWord: (request: { word: string; locale: SpellLocale }) => Promise<{ ok: true; word: string }>;
    getUpdateStatus: () => Promise<PageForgeUpdateStatus>;
    checkUpdates: () => Promise<PageForgeUpdateStatus>;
    installUpdate: () => Promise<{ ok: boolean; message?: string }>;
    onUpdateStatus: (listener: (status: PageForgeUpdateStatus) => void) => () => void;
    ready: () => void;
    onMenuCommand: (listener: (command: PageForgeMenuCommand) => void) => () => void;
  }

  interface Window {
    pageforge: PageForgeBridge;
  }
}
