/**
 * Chromium printToPDF — Unicode fonts, images, real pagination, headers/footers,
 * CSS @page sizes (mixed portrait/landscape). Bookmarks are injected with pdf-lib
 * because Electron 44's generateDocumentOutline does not emit /Outlines here.
 *
 * IMPORTANT: do NOT pass `pageSize: { width, height }` in microns — that crashes
 * the print compositor on Electron 44. Use preferCSSPageSize + CSS @page only.
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BrowserWindow } from 'electron';

import { injectPdfOutlines } from '../pdf/inject-outlines.js';
import type { PrintToPdfRequest } from '../shared/ipc.cjs';

/** Renders HTML in a hidden window and returns PDF bytes via Chromium. */
export async function htmlToPdf(request: PrintToPdfRequest): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), 'pageforge-pdf-'));
  const htmlPath = join(dir, 'print.html');
  writeFileSync(htmlPath, request.html, 'utf8');

  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    await win.loadURL(pathToFileURL(htmlPath).href);
    await new Promise<void>((resolve) => {
      const done = (): void => resolve();
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', done);
      } else {
        done();
      }
    });
    await new Promise((r) => setTimeout(r, 120));

    const showHf = request.displayHeaderFooter !== false;
    const buffer = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: showHf,
      headerTemplate: showHf
        ? (request.headerTemplate ??
          '<div style="font-size:9px;width:100%;padding:0 16px;"></div>')
        : '<div></div>',
      footerTemplate: showHf
        ? (request.footerTemplate ??
          '<div style="font-size:9px;width:100%;padding:0 16px;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>')
        : '<div></div>',
      generateDocumentOutline: true,
    });
    let bytes: Uint8Array = new Uint8Array(buffer);
    if (request.outline !== undefined && request.outline.length > 0) {
      bytes = new Uint8Array(await injectPdfOutlines(bytes, request.outline));
    }
    return bytes;
  } finally {
    win.destroy();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
