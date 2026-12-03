export {};

declare global {
  type PageForgeMenuCommand =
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

  type SpellLocale = 'fr' | 'en' | 'de';

  type PageForgeExportPdfResult =
    | { ok: true; bytes: Uint8Array }
    | {
        ok: false;
        error: 'libreoffice-missing' | 'timeout' | 'failed';
        message: string;
        downloadUrl?: string;
      };

  interface PageForgeBridge {
    pickOpen: () => Promise<{ path: string; bytes: Uint8Array } | null>;
    pickSave: (defaultPath?: string) => Promise<string | null>;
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
    ready: () => void;
    onMenuCommand: (listener: (command: PageForgeMenuCommand) => void) => () => void;
  }

  interface Window {
    pageforge: PageForgeBridge;
  }
}
