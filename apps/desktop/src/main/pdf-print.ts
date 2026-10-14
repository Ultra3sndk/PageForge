/**
 * Chromium printToPDF — Unicode fonts, images, real pagination, outlines.
 * Uses a temp HTML file (not data: URLs) so repeated exports in one process work.
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BrowserWindow } from 'electron';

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
    // Allow layout/fonts to settle.
    await new Promise((r) => setTimeout(r, 100));

    const landscape =
      request.pageWidthMicrons !== undefined &&
      request.pageHeightMicrons !== undefined &&
      request.pageWidthMicrons > request.pageHeightMicrons;

    const buffer = await win.webContents.printToPDF({
      printBackground: true,
      landscape,
      pageSize:
        request.pageWidthMicrons !== undefined && request.pageHeightMicrons !== undefined
          ? {
              width: request.pageWidthMicrons,
              height: request.pageHeightMicrons,
            }
          : 'A4',
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      generateDocumentOutline: true,
    });
    return new Uint8Array(buffer);
  } finally {
    win.destroy();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
