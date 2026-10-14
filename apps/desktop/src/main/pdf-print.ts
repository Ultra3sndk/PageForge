/**
 * Chromium printToPDF — Unicode fonts, images, real pagination.
 */

import { BrowserWindow } from 'electron';

import type { PrintToPdfRequest } from '../shared/ipc.cjs';

/** Renders HTML in a hidden window and returns PDF bytes via Chromium. */
export async function htmlToPdf(request: PrintToPdfRequest): Promise<Uint8Array> {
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
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(request.html)}`;
    await win.loadURL(dataUrl);
    await new Promise<void>((resolve) => {
      const done = (): void => resolve();
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', done);
      } else {
        done();
      }
    });
    // Allow layout/fonts to settle.
    await new Promise((r) => setTimeout(r, 80));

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
    });
    return new Uint8Array(buffer);
  } finally {
    win.destroy();
  }
}
