export {};

declare global {
  type PageForgeMenuCommand =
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

  type SpellLocale = 'fr' | 'en' | 'de';

  interface PageForgeBridge {
    pickOpen: () => Promise<{ path: string; bytes: Uint8Array } | null>;
    pickSave: (defaultPath?: string) => Promise<string | null>;
    openFile: (filePath: string) => Promise<{ path: string; bytes: Uint8Array }>;
    saveFile: (request: { path: string; bytes: Uint8Array }) => Promise<{ ok: true; path: string }>;
    saveText: (request: { path: string; text: string }) => Promise<{ ok: true; path: string }>;
    autosave: (request: {
      name: string;
      documentPath?: string;
      bytes: Uint8Array;
    }) => Promise<void>;
    getRecovery: () => Promise<{
      entry: { file: string; documentPath?: string; name: string; savedAt: string };
      bytes: Uint8Array;
    } | null>;
    clearRecovery: () => Promise<void>;
    print: () => Promise<void>;
    printToPdf: (request: {
      html: string;
      pageWidthMicrons?: number;
      pageHeightMicrons?: number;
      headerTemplate?: string;
      footerTemplate?: string;
      displayHeaderFooter?: boolean;
      outline?: Array<{ title: string; level?: number; pageIndex?: number }>;
      sections?: Array<{
        html: string;
        pageWidthMicrons: number;
        pageHeightMicrons: number;
        headerTemplate?: string;
        footerTemplate?: string;
        headerTemplateFirst?: string;
        footerTemplateFirst?: string;
        headerTemplateEven?: string;
        footerTemplateEven?: string;
        displayHeaderFooter?: boolean;
      }>;
    }) => Promise<Uint8Array>;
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
    ready: () => void;
    onMenuCommand: (listener: (command: PageForgeMenuCommand) => void) => () => void;
  }

  interface Window {
    pageforge: PageForgeBridge;
  }

  const __PAGEFORGE_VERSION__: string;
}
