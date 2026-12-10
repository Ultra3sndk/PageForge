/**
 * Renderer shell: document state, file I/O, autosave, menus.
 */

import {
  Editor,
  newDocument,
  type DroppedFilePayload,
  type EditorActions,
  type SpellApi,
  type UpdateBadgeInfo,
} from '@pageforge/editor-ui';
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
  createDocumentFromTemplate,
  createEmptyDocument,
  documentPlainText,
  mergeAllRecords,
  setOrientation,
  type DocumentModel,
  type DocumentTemplateId,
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
  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  const [updateStatus, setUpdateStatus] = useState<PageForgeUpdateStatus>({
    state: 'idle',
    currentVersion: '1.0.0',
  });

  const docRef = useRef(doc);
  const pathRef = useRef(path);
  const dirtyRef = useRef(dirty);
  const closingRef = useRef(false);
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

  // Keep native window title, macOS edited dot, and main close-guard in sync.
  useEffect(() => {
    window.pageforge.setDocumentState({ path, dirty });
  }, [path, dirty]);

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
      if (result.engine === 'builtin') {
        setBannerError({
          message:
            'PDF exporté via le moteur intégré PageForge (LibreOffice non détecté — installez-le pour une parité Word maximale).',
          downloadUrl: LIBREOFFICE_DOWNLOAD_URL,
        });
      }
      return true;
    },
    [],
  );

  const refreshRecentFiles = useCallback(async () => {
    try {
      const list = await window.pageforge.getRecentFiles();
      setRecentFiles(list);
    } catch {
      // Non-fatal recent list read failure.
    }
  }, []);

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
      await refreshRecentFiles();
    },
    [refreshRecentFiles],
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
      await refreshRecentFiles();
    },
    [currentDoc, exportPdf, refreshRecentFiles],
  );

  const saveCurrent = useCallback(async (): Promise<boolean> => {
    if (pathRef.current !== undefined) {
      await saveTo(pathRef.current);
      return true;
    }
    const picked = await window.pageforge.pickSave('Sans titre.docx');
    if (picked === null) return false;
    await saveTo(picked);
    return true;
  }, [saveTo]);

  const confirmLosingChanges = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current) return true;
    const name = pathRef.current?.split(/[/\\]/).pop() ?? 'Sans titre';
    const choice = await window.pageforge.confirmDiscard(name);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      try {
        return await saveCurrent();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setBannerError({ message: `Opération impossible : ${message}` });
        return false;
      }
    }
    return true;
  }, [saveCurrent]);

  const closeRequested = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    try {
      if (!(await confirmLosingChanges())) return;
      try {
        await window.pageforge.clearRecovery();
      } catch {
        // Non-fatal recovery cleanup failure must not block closing.
      }
      dirtyRef.current = false;
      setDirty(false);
      window.pageforge.closeWindow();
    } finally {
      closingRef.current = false;
    }
  }, [confirmLosingChanges]);

  const handleMenu = useCallback(
    async (command: MenuCommand) => {
      try {
        switch (command.command) {
          case 'new':
            if (!(await confirmLosingChanges())) break;
            setDoc(createEmptyDocument('Sans titre'));
            setPath(undefined);
            setDirty(false);
            setCompat(undefined);
            setBannerError(undefined);
            await window.pageforge.clearRecovery();
            break;
          case 'new-template':
            if (!(await confirmLosingChanges())) break;
            setDoc(createDocumentFromTemplate(command.templateId));
            setPath(undefined);
            setDirty(false);
            setCompat(undefined);
            setBannerError(undefined);
            await window.pageforge.clearRecovery();
            break;
          case 'open': {
            if (!(await confirmLosingChanges())) break;
            const opened = await window.pageforge.pickOpen();
            if (opened !== null) await loadBytes(opened.path, opened.bytes);
            break;
          }
          case 'open-recent': {
            if (!(await confirmLosingChanges())) break;
            const opened = await window.pageforge.openRecentFile(command.path);
            if (opened !== null) await loadBytes(opened.path, opened.bytes);
            break;
          }
          case 'open-external': {
            if (!(await confirmLosingChanges())) break;
            await loadBytes(command.path, command.bytes);
            break;
          }
          case 'save': {
            await saveCurrent();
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
          case 'find':
            editorActionsRef.current?.openFind(false);
            break;
          case 'replace':
            editorActionsRef.current?.openFind(true);
            break;
          case 'spell-check':
            editorActionsRef.current?.runSpellCheck();
            break;
          case 'toggle-navigation':
            editorActionsRef.current?.toggleNavigation();
            break;
          case 'toggle-reviews':
            editorActionsRef.current?.toggleReviews();
            break;
          case 'toggle-tools':
            editorActionsRef.current?.toggleTools();
            break;
          case 'command-palette':
            editorActionsRef.current?.openCommandPalette();
            break;
          case 'shortcuts':
            editorActionsRef.current?.openShortcuts();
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
          case 'close-requested':
            await closeRequested();
            break;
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
    [closeRequested, confirmLosingChanges, currentDoc, exportPdf, loadBytes, saveCurrent, saveTo],
  );

  // Menu listener — stays fresh without re-running startup side effects.
  useEffect(() => {
    return window.pageforge.onMenuCommand((command) => {
      void handleMenu(command);
    });
  }, [handleMenu]);

  // One-time startup: signal readiness, load recents, open pending OS file, or offer crash recovery.
  useEffect(() => {
    if (startupDoneRef.current) return;
    startupDoneRef.current = true;
    window.pageforge.ready();
    void (async () => {
      await refreshRecentFiles();
      try {
        const pendingExternal = await window.pageforge.consumePendingExternalFile();
        if (pendingExternal !== null) {
          await loadBytes(pendingExternal.path, pendingExternal.bytes, undefined, false);
          return;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setBannerError({ message: `Ouverture impossible : ${message}` });
      }
      try {
        const recovered = await window.pageforge.getRecovery();
        if (recovered !== null) {
          const accept = await window.pageforge.confirmRecovery({
            name: recovered.entry.name,
            savedAt: recovered.entry.savedAt,
          });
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
  }, [loadBytes, refreshRecentFiles]);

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

  const markDirty = useCallback(() => {
    if (dirtyRef.current) return;
    dirtyRef.current = true;
    setDirty(true);
  }, []);

  const handleDropFile = useCallback(
    (payload: DroppedFilePayload) => {
      void (async () => {
        try {
          if (!(await confirmLosingChanges())) return;
          // Load read-only bytes without binding an unapproved write path; Save will ask Save As.
          await loadBytes(undefined, payload.bytes, payload.name);
        } catch (err) {
          if (err instanceof EncryptedDocumentError) {
            setBannerError({
              message:
                'Ce document .docx est protégé par mot de passe (chiffré) et ne peut pas être ouvert par PageForge.',
            });
          } else {
            const message = err instanceof Error ? err.message : String(err);
            setBannerError({ message: `Import impossible : ${message}` });
          }
        }
      })();
    },
    [confirmLosingChanges, loadBytes],
  );

  const handleClearRecentFiles = useCallback(() => {
    void (async () => {
      await window.pageforge.clearRecentFiles();
      setRecentFiles([]);
    })();
  }, []);

  const handleBatchMailMerge = useCallback(
    (format: 'docx' | 'pdf') => {
      void (async () => {
        try {
          setBannerError(undefined);
          const cur = currentDoc();
          const mergedDocs = mergeAllRecords(cur);
          if (mergedDocs.length === 0) return;
          const directory = await window.pageforge.pickDirectory();
          if (directory === null) return;
          const outFiles: Array<{ name: string; bytes: Uint8Array }> = [];
          for (let i = 0; i < mergedDocs.length; i += 1) {
            const docItem = mergedDocs[i]!;
            const { bytes: docxBytes } = writeDocument(docItem);
            const seq = String(i + 1).padStart(3, '0');
            if (format === 'docx') {
              outFiles.push({ name: `publipostage-${seq}.docx`, bytes: docxBytes });
            } else {
              const pdfRes = await window.pageforge.exportPdf({ docxBytes });
              if (!pdfRes.ok) {
                setBannerError({
                  message:
                    pdfRes.error === 'libreoffice-missing'
                      ? 'LibreOffice est requis pour exporter le lot en PDF.'
                      : pdfRes.message,
                  downloadUrl:
                    pdfRes.error === 'libreoffice-missing'
                      ? (pdfRes.downloadUrl ?? LIBREOFFICE_DOWNLOAD_URL)
                      : undefined,
                });
                return;
              }
              outFiles.push({ name: `publipostage-${seq}.pdf`, bytes: pdfRes.bytes });
            }
          }
          await window.pageforge.saveBatchFiles({ directory, files: outFiles });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          setBannerError({ message: `Export par lot impossible : ${message}` });
        }
      })();
    },
    [currentDoc],
  );

  // Subscribe to SwissNews-style auto-updater status events from main process.
  useEffect(() => {
    void window.pageforge
      .getUpdateStatus()
      .then((status) => setUpdateStatus(status))
      .catch(() => undefined);
    return window.pageforge.onUpdateStatus((status) => setUpdateStatus(status));
  }, []);

  const updateBadge = useMemo<UpdateBadgeInfo>(() => {
    const v = updateStatus.currentVersion;
    if (updateStatus.state === 'available') {
      return {
        label: `MAJ v${updateStatus.latestVersion}`,
        tone: 'available',
        title: `Nouvelle version ${updateStatus.latestVersion} disponible — cliquer pour installer et relancer`,
        onClick: () => {
          void window.pageforge.installUpdate();
        },
      };
    }
    if (updateStatus.state === 'installing') {
      return {
        label: 'Installation…',
        tone: 'busy',
        title: `Téléchargement et installation de PageForge ${updateStatus.latestVersion}…`,
        onClick: () => undefined,
      };
    }
    if (updateStatus.state === 'checking') {
      return {
        label: `v${v} …`,
        tone: 'neutral',
        title: 'Vérification des mises à jour en cours…',
        onClick: () => undefined,
      };
    }
    if (updateStatus.state === 'up-to-date') {
      return {
        label: `v${v} ✓`,
        tone: 'ok',
        title: `PageForge ${v} est à jour — cliquer pour revérifier (⌘U)`,
        onClick: () => {
          void window.pageforge.checkUpdates();
        },
      };
    }
    return {
      label: `v${v}`,
      tone: 'neutral',
      title:
        updateStatus.state === 'failed'
          ? `Vérification indisponible (${updateStatus.message}) — cliquer pour réessayer`
          : `PageForge ${v} — cliquer pour vérifier les mises à jour (⌘U)`,
      onClick: () => {
        void window.pageforge.checkUpdates();
      },
    };
  }, [updateStatus]);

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
        onDirty={markDirty}
        zoom={zoom}
        onZoomChange={setZoom}
        dirty={dirty}
        fileName={fileName}
        compatibilitySummary={compat}
        onNew={() => void handleMenu({ command: 'new' })}
        onOpen={() => void handleMenu({ command: 'open' })}
        onSave={() => void handleMenu({ command: 'save' })}
        onSaveAs={() => void handleMenu({ command: 'save-as' })}
        onExportPdf={() => void handleMenu({ command: 'export-pdf' })}
        onPrint={() => void handleMenu({ command: 'print' })}
        onToggleOrientation={() => void handleMenu({ command: 'page-setup' })}
        recentFiles={recentFiles}
        onOpenRecent={(filePath) => void handleMenu({ command: 'open-recent', path: filePath })}
        onClearRecentFiles={handleClearRecentFiles}
        onCreateFromTemplate={(templateId: DocumentTemplateId) =>
          void handleMenu({ command: 'new-template', templateId })
        }
        onDropFile={handleDropFile}
        onBatchMailMerge={handleBatchMailMerge}
        updateBadge={updateBadge}
        spell={spellApi}
        onRegisterActions={registerActions}
      />
    </>
  );
}
