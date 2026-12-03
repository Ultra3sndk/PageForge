/**
 * Renderer shell: document state, file I/O, autosave, menus.
 */

import { Editor, newDocument, type EditorActions, type SpellApi } from '@pageforge/editor-ui';
import {
  EncryptedDocumentError,
  readDocument,
  writeDocument,
  type CompatibilityReport,
} from '@pageforge/docx-io';
import {
  readHtml,
  readMarkdown,
  readOdt,
  readRtf,
  readTxt,
  writeHtml,
  writeMarkdown,
  writeOdt,
  writeRtf,
  writeTxt,
} from '@pageforge/formats';
import {
  createEmptyDocument,
  documentPlainText,
  setOrientation,
  type DocumentModel,
} from '@pageforge/model';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

type MenuCommand = PageForgeMenuCommand;

const AUTOSAVE_MS = 20_000;
const LIBREOFFICE_DOWNLOAD_URL = 'https://www.libreoffice.org/download/';

function extensionOf(filePath: string): string {
  const base = filePath.split(/[/\\]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

function summarizeReport(report: CompatibilityReport): string | undefined {
  const bits: string[] = [];
  if (report.degraded.length > 0) bits.push(`dégradé: ${report.degraded.join(', ')}`);
  if (report.dropped.length > 0) bits.push(`perdu: ${report.dropped.join(', ')}`);
  return bits.length > 0 ? bits.join(' · ') : undefined;
}

function decodeBytes(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

interface BannerError {
  message: string;
  downloadUrl?: string;
}

export function App(): ReactElement {
  const [doc, setDoc] = useState<DocumentModel>(() => newDocument('Sans titre'));
  const [path, setPath] = useState<string | undefined>();
  const [dirty, setDirty] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [compat, setCompat] = useState<string | undefined>();
  const [bannerError, setBannerError] = useState<BannerError | undefined>();

  const docRef = useRef(doc);
  const pathRef = useRef(path);
  const dirtyRef = useRef(dirty);
  const editorActionsRef = useRef<EditorActions | null>(null);
  const startupDoneRef = useRef(false);
  const autosavingRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);
  const workerSeqRef = useRef(0);
  const workerPendingRef = useRef<
    Map<number, { resolve: (bytes: Uint8Array) => void; reject: (err: Error) => void }>
  >(new Map());

  useEffect(() => {
    const pendingMap = workerPendingRef.current;
    return () => {
      if (workerRef.current !== null) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
      for (const pending of pendingMap.values()) {
        pending.reject(new Error('Worker arrêté'));
      }
      pendingMap.clear();
    };
  }, []);

  const serializeDocxBackground = useCallback(async (document: DocumentModel): Promise<Uint8Array> => {
    if (typeof Worker === 'undefined') {
      return writeDocument(document).bytes;
    }
    try {
      if (workerRef.current === null) {
        const w = new Worker(new URL('./docx-worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (event: MessageEvent<{ id: number; bytes?: Uint8Array; error?: string }>) => {
          const entry = workerPendingRef.current.get(event.data.id);
          if (entry === undefined) return;
          workerPendingRef.current.delete(event.data.id);
          if (event.data.bytes !== undefined) entry.resolve(event.data.bytes);
          else entry.reject(new Error(event.data.error ?? 'Échec sérialisation worker'));
        };
        w.onerror = () => {
          for (const pending of workerPendingRef.current.values()) {
            pending.reject(new Error('Erreur worker docx'));
          }
          workerPendingRef.current.clear();
          w.terminate();
          if (workerRef.current === w) workerRef.current = null;
        };
        workerRef.current = w;
      }
      const id = workerSeqRef.current + 1;
      workerSeqRef.current = id;
      return await new Promise<Uint8Array>((resolve, reject) => {
        workerPendingRef.current.set(id, { resolve, reject });
        workerRef.current?.postMessage({ id, document });
      });
    } catch {
      return writeDocument(document).bytes;
    }
  }, []);

  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  useEffect(() => {
    pathRef.current = path;
  }, [path]);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const registerActions = useCallback((actions: EditorActions | null) => {
    editorActionsRef.current = actions;
  }, []);

  const currentDoc = useCallback((): DocumentModel => {
    const flushed = editorActionsRef.current?.flush();
    return flushed ?? docRef.current;
  }, []);

  const onChange = useCallback((next: DocumentModel) => {
    docRef.current = next;
    setDoc(next);
    setDirty(true);
  }, []);

  const spellApi = useMemo<SpellApi>(
    () => ({
      checkDocument: async (document, locale) =>
        window.pageforge.spellCheck({ text: documentPlainText(document), locale }),
      addUserWord: async (word, locale) => {
        await window.pageforge.addUserWord({ word, locale });
      },
    }),
    [],
  );

  const exportPdf = useCallback(
    async (filePath: string, document: DocumentModel): Promise<boolean> => {
      setBannerError(undefined);
      const { bytes: docxBytes } = writeDocument(document);
      const result = await window.pageforge.exportPdf({ docxBytes });
      if (!result.ok) {
        setBannerError({
          message:
            result.error === 'libreoffice-missing'
              ? 'LibreOffice est requis pour exporter en PDF.'
              : result.message,
          downloadUrl:
            result.error === 'libreoffice-missing'
              ? (result.downloadUrl ?? LIBREOFFICE_DOWNLOAD_URL)
              : undefined,
        });
        return false;
      }
      await window.pageforge.saveFile({
        path: filePath,
        bytes: result.bytes,
        clearRecovery: false,
      });
      return true;
    },
    [],
  );

  const loadBytes = useCallback(
    async (
      filePath: string | undefined,
      bytes: Uint8Array,
      hintName?: string,
      clearRecoveryAfter = true,
    ) => {
      const ext = extensionOf(filePath ?? hintName ?? 'document.docx');
      let next: DocumentModel;
      let summary: string | undefined;
      if (ext === 'docx') {
        const result = readDocument(bytes);
        next = result.document;
        summary = summarizeReport(result.report);
      } else if (ext === 'odt') {
        next = readOdt(bytes);
      } else if (ext === 'rtf') {
        next = readRtf(decodeBytes(bytes));
      } else if (ext === 'md') {
        next = readMarkdown(decodeBytes(bytes));
      } else if (ext === 'html' || ext === 'htm') {
        next = readHtml(decodeBytes(bytes));
      } else {
        next = readTxt(decodeBytes(bytes));
      }
      docRef.current = next;
      setDoc(next);
      setPath(filePath);
      setDirty(false);
      setCompat(summary);
      setBannerError(undefined);
      if (clearRecoveryAfter) {
        await window.pageforge.clearRecovery();
      }
    },
    [],
  );

  const saveTo = useCallback(
    async (filePath: string) => {
      const current = currentDoc();
      const ext = extensionOf(filePath);
      setBannerError(undefined);
      if (ext === 'pdf') {
        // Exporting PDF must never overwrite the active document path or mark unsaved edits clean.
        await exportPdf(filePath, current);
        return;
      }
      if (ext === 'docx' || ext === '') {
        const target = ext === '' ? `${filePath}.docx` : filePath;
        const { bytes, report } = writeDocument(current);
        await window.pageforge.saveFile({ path: target, bytes });
        setCompat(summarizeReport(report));
        setPath(target);
      } else if (ext === 'odt') {
        await window.pageforge.saveFile({ path: filePath, bytes: writeOdt(current) });
        setPath(filePath);
      } else if (ext === 'rtf') {
        await window.pageforge.saveText({ path: filePath, text: writeRtf(current) });
        setPath(filePath);
      } else if (ext === 'md') {
        await window.pageforge.saveText({ path: filePath, text: writeMarkdown(current) });
        setPath(filePath);
      } else if (ext === 'html' || ext === 'htm') {
        await window.pageforge.saveText({ path: filePath, text: writeHtml(current) });
        setPath(filePath);
      } else {
        await window.pageforge.saveText({ path: filePath, text: writeTxt(current) });
        setPath(filePath);
      }
      setDirty(false);
    },
    [currentDoc, exportPdf],
  );

  const confirmDiscardIfDirty = useCallback((): boolean => {
    if (!dirtyRef.current) return true;
    return window.confirm(
      'Vous avez des modifications non enregistrées. Continuer sans enregistrer ?',
    );
  }, []);

  const handleMenu = useCallback(
    async (command: MenuCommand) => {
      try {
        switch (command.command) {
          case 'new':
            if (!confirmDiscardIfDirty()) break;
            setDoc(createEmptyDocument('Sans titre'));
            setPath(undefined);
            setDirty(false);
            setCompat(undefined);
            setBannerError(undefined);
            break;
          case 'open': {
            if (!confirmDiscardIfDirty()) break;
            const opened = await window.pageforge.pickOpen();
            if (opened !== null) await loadBytes(opened.path, opened.bytes);
            break;
          }
          case 'save': {
            if (pathRef.current !== undefined) await saveTo(pathRef.current);
            else {
              const picked = await window.pageforge.pickSave('Sans titre.docx');
              if (picked !== null) await saveTo(picked);
            }
            break;
          }
          case 'save-as': {
            const picked = await window.pageforge.pickSave(pathRef.current ?? 'Sans titre.docx');
            if (picked !== null) await saveTo(picked);
            break;
          }
          case 'export-pdf': {
            const picked = await window.pageforge.pickSave('document.pdf');
            if (picked !== null) {
              const pdfPath = extensionOf(picked) === 'pdf' ? picked : `${picked}.pdf`;
              await exportPdf(pdfPath, currentDoc());
            }
            break;
          }
          case 'print':
            currentDoc();
            await window.pageforge.print();
            break;
          case 'undo':
            editorActionsRef.current?.undo();
            break;
          case 'redo':
            editorActionsRef.current?.redo();
            break;
          case 'zoom-in':
            setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))));
            break;
          case 'zoom-out':
            setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))));
            break;
          case 'zoom-reset':
            setZoom(1);
            break;
          case 'page-setup': {
            const cur = currentDoc();
            const section = cur.sections[0];
            if (section === undefined) break;
            const nextOrientation =
              section.pageSetup.orientation === 'portrait' ? 'landscape' : 'portrait';
            const next = setOrientation(cur, 0, nextOrientation);
            docRef.current = next;
            setDoc(next);
            setDirty(true);
            break;
          }
        }
      } catch (err) {
        if (err instanceof EncryptedDocumentError) {
          setBannerError({
            message:
              'Ce document .docx est protégé par mot de passe (chiffré) et ne peut pas être ouvert par PageForge.',
          });
        } else {
          const message = err instanceof Error ? err.message : String(err);
          setBannerError({ message: `Opération impossible : ${message}` });
        }
      }
    },
    [confirmDiscardIfDirty, currentDoc, exportPdf, loadBytes, saveTo],
  );

  // Menu listener — stays fresh without re-running startup side effects.
  useEffect(() => {
    return window.pageforge.onMenuCommand((command) => {
      void handleMenu(command);
    });
  }, [handleMenu]);

  // One-time startup: signal readiness and offer crash recovery once (StrictMode-safe).
  useEffect(() => {
    if (startupDoneRef.current) return;
    startupDoneRef.current = true;
    window.pageforge.ready();
    void (async () => {
      try {
        const recovered = await window.pageforge.getRecovery();
        if (recovered !== null) {
          const accept = window.confirm(
            `Récupérer « ${recovered.entry.name} » sauvegardé le ${recovered.entry.savedAt} ?`,
          );
          if (accept) {
            // Only bind `path` when an actual saved documentPath existed (never a bare relative name).
            await loadBytes(
              recovered.entry.documentPath,
              recovered.bytes,
              recovered.entry.name,
              true,
            );
            setDirty(true);
          } else {
            await window.pageforge.clearRecovery();
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setBannerError({ message: `Récupération impossible : ${message}` });
      }
    })();
  }, [loadBytes]);

  // Warn before closing the window with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Periodic crash-recovery autosave (guarded against overlaps and rejections).
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!dirtyRef.current || autosavingRef.current) return;
      autosavingRef.current = true;
      void (async () => {
        try {
          const cur = currentDoc();
          const bytes = await serializeDocxBackground(cur);
          await window.pageforge.autosave({
            name: pathRef.current?.split(/[/\\]/).pop() ?? 'Sans titre.docx',
            documentPath: pathRef.current,
            bytes,
          });
        } catch {
          // Non-fatal autosave failure; next tick will retry.
        } finally {
          autosavingRef.current = false;
        }
      })();
    }, AUTOSAVE_MS);
    return () => window.clearInterval(timer);
  }, [currentDoc, serializeDocxBackground]);

  const fileName = path?.split(/[/\\]/).pop();

  return (
    <>
      {bannerError !== undefined ? (
        <div className="pf-pdf-error" role="alert">
          <span>{bannerError.message}</span>
          {bannerError.downloadUrl !== undefined ? (
            <>
              {' '}
              <a href={bannerError.downloadUrl} target="_blank" rel="noreferrer">
                Télécharger LibreOffice
              </a>
            </>
          ) : null}
          <button type="button" onClick={() => setBannerError(undefined)} aria-label="Fermer">
            ×
          </button>
        </div>
      ) : null}
      <Editor
        document={doc}
        onChange={onChange}
        zoom={zoom}
        dirty={dirty}
        fileName={fileName}
        compatibilitySummary={compat}
        spell={spellApi}
        onRegisterActions={registerActions}
      />
    </>
  );
}
