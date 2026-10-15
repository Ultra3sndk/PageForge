/**
 * Renderer shell: document state, file I/O, autosave, menus.
 */

import { Editor, newDocument, type SpellApi } from '@pageforge/editor-ui';
import { readDocument, writeDocument, type CompatibilityReport } from '@pageforge/docx-io';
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
import { createEmptyDocument, documentPlainText, type DocumentModel } from '@pageforge/model';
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

interface PdfExportError {
  message: string;
  downloadUrl?: string;
}

export function App(): ReactElement {
  const [doc, setDoc] = useState<DocumentModel>(() => newDocument('Sans titre'));
  const [path, setPath] = useState<string | undefined>();
  const [dirty, setDirty] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [compat, setCompat] = useState<string | undefined>();
  const [pdfError, setPdfError] = useState<PdfExportError | undefined>();
  const docRef = useRef(doc);
  const pathRef = useRef(path);
  const dirtyRef = useRef(dirty);

  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  useEffect(() => {
    pathRef.current = path;
  }, [path]);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const onChange = useCallback((next: DocumentModel) => {
    setDoc(next);
    setDirty(true);
  }, []);

  const spellApi = useMemo<SpellApi>(
    () => ({
      checkDocument: async (document, locale) =>
        window.pageforge.spellCheck({ text: documentPlainText(document), locale }),
    }),
    [],
  );

  const exportPdf = useCallback(async (filePath: string, document: DocumentModel) => {
    setPdfError(undefined);
    const { bytes: docxBytes } = writeDocument(document);
    const result = await window.pageforge.exportPdf({ docxBytes });
    if (!result.ok) {
      setPdfError({
        message:
          result.error === 'libreoffice-missing'
            ? 'LibreOffice est requis pour exporter en PDF.'
            : result.message,
        downloadUrl:
          result.error === 'libreoffice-missing'
            ? (result.downloadUrl ?? LIBREOFFICE_DOWNLOAD_URL)
            : undefined,
      });
      return;
    }
    await window.pageforge.saveFile({ path: filePath, bytes: result.bytes });
  }, []);

  const loadBytes = useCallback(async (filePath: string, bytes: Uint8Array) => {
    const ext = extensionOf(filePath);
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
    setDoc(next);
    setPath(filePath);
    setDirty(false);
    setCompat(summary);
    setPdfError(undefined);
    await window.pageforge.clearRecovery();
  }, []);

  const saveTo = useCallback(async (filePath: string) => {
    const current = docRef.current;
    const ext = extensionOf(filePath);
    if (ext === 'docx' || ext === '') {
      const target = ext === '' ? `${filePath}.docx` : filePath;
      const { bytes, report } = writeDocument(current);
      await window.pageforge.saveFile({ path: target, bytes });
      setCompat(summarizeReport(report));
      setPath(target);
    } else if (ext === 'odt') {
      await window.pageforge.saveFile({ path: filePath, bytes: writeOdt(current) });
      setPath(filePath);
    } else if (ext === 'pdf') {
      await exportPdf(filePath, current);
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
  }, [exportPdf]);

  const handleMenu = useCallback(
    async (command: MenuCommand) => {
      switch (command.command) {
        case 'new':
          setDoc(createEmptyDocument('Sans titre'));
          setPath(undefined);
          setDirty(false);
          setCompat(undefined);
          setPdfError(undefined);
          break;
        case 'open': {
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
            await exportPdf(pdfPath, docRef.current);
          }
          break;
        }
        case 'print':
          await window.pageforge.print();
          break;
        case 'zoom-in':
          setZoom((z) => Math.min(2, z + 0.1));
          break;
        case 'zoom-out':
          setZoom((z) => Math.max(0.5, z - 0.1));
          break;
        case 'zoom-reset':
          setZoom(1);
          break;
        case 'page-setup': {
          const section = docRef.current.sections[0];
          if (section === undefined) break;
          const orientation =
            section.pageSetup.orientation === 'portrait' ? 'landscape' : 'portrait';
          const width = section.pageSetup.widthTwips;
          const height = section.pageSetup.heightTwips;
          const next: DocumentModel = {
            ...docRef.current,
            sections: [
              {
                ...section,
                pageSetup: {
                  ...section.pageSetup,
                  orientation,
                  widthTwips: orientation === 'landscape' ? Math.max(width, height) : Math.min(width, height),
                  heightTwips: orientation === 'landscape' ? Math.min(width, height) : Math.max(width, height),
                },
              },
            ],
          };
          setDoc(next);
          setDirty(true);
          break;
        }
      }
    },
    [exportPdf, loadBytes, saveTo],
  );

  useEffect(() => {
    const unsubscribe = window.pageforge.onMenuCommand((command) => {
      void handleMenu(command);
    });
    window.pageforge.ready();
    void (async () => {
      const recovered = await window.pageforge.getRecovery();
      if (recovered !== null) {
        const accept = window.confirm(
          `Récupérer « ${recovered.entry.name} » sauvegardé le ${recovered.entry.savedAt} ?`,
        );
        if (accept) {
          await loadBytes(
            recovered.entry.documentPath ?? recovered.entry.name,
            recovered.bytes,
          );
          setDirty(true);
        } else {
          await window.pageforge.clearRecovery();
        }
      }
    })();
    return unsubscribe;
  }, [handleMenu, loadBytes]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!dirtyRef.current) return;
      const { bytes } = writeDocument(docRef.current);
      void window.pageforge.autosave({
        name: pathRef.current?.split(/[/\\]/).pop() ?? 'Sans titre.docx',
        documentPath: pathRef.current,
        bytes,
      });
    }, AUTOSAVE_MS);
    return () => window.clearInterval(timer);
  }, []);

  const fileName = path?.split(/[/\\]/).pop();

  return (
    <>
      {pdfError !== undefined ? (
        <div className="pf-pdf-error" role="alert">
          <span>{pdfError.message}</span>
          {pdfError.downloadUrl !== undefined ? (
            <>
              {' '}
              <a href={pdfError.downloadUrl} target="_blank" rel="noreferrer">
                Télécharger LibreOffice
              </a>
            </>
          ) : null}
          <button type="button" onClick={() => setPdfError(undefined)} aria-label="Fermer">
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
      />
    </>
  );
}
