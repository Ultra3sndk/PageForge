/**
 * Headless Electron CLI used by tests to exercise the REAL printToPDF path
 * (same options as apps/desktop/src/main/pdf-print.ts).
 *
 * Usage: electron print-pdf-cli.mjs <job.json> <out.pdf>
 * job.json: { html, headerTemplate?, footerTemplate?, outline? }
 */

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { app, BrowserWindow } from 'electron';
import { PDFDocument, PDFName } from 'pdf-lib';

const jobPath = process.argv[2];
const outPath = process.argv[3];
if (jobPath === undefined || outPath === undefined) {
  console.error('usage: electron print-pdf-cli.mjs <job.json> <out.pdf>');
  process.exit(2);
}

const job = JSON.parse(readFileSync(jobPath, 'utf8'));

async function injectOutlines(pdfBytes, entries) {
  const titles = (entries || []).map((e) => String(e.title || '').trim()).filter(Boolean);
  if (titles.length === 0) return pdfBytes;
  const pdf = await PDFDocument.load(pdfBytes);
  const pages = pdf.getPages();
  if (pages.length === 0) return pdfBytes;
  const refs = titles.map(() => pdf.context.register(pdf.context.obj({})));
  const outlinesRef = pdf.context.register(
    pdf.context.obj({
      Type: 'Outlines',
      First: refs[0],
      Last: refs[refs.length - 1],
      Count: refs.length,
    }),
  );
  for (let i = 0; i < titles.length; i++) {
    const page = pages[Math.min(i, pages.length - 1)];
    const node = {
      Title: pdf.context.obj(titles[i]),
      Parent: outlinesRef,
      Dest: [page.ref, 'XYZ', null, page.getHeight() - 36, null],
      Count: 0,
      ...(i > 0 ? { Prev: refs[i - 1] } : {}),
      ...(i < refs.length - 1 ? { Next: refs[i + 1] } : {}),
    };
    pdf.context.assign(refs[i], pdf.context.obj(node));
  }
  pdf.catalog.set(PDFName.of('Outlines'), outlinesRef);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  return pdf.save({ useObjectStreams: false });
}

app.whenReady().then(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pageforge-pdf-cli-'));
  const htmlPath = join(dir, 'print.html');
  writeFileSync(htmlPath, job.html, 'utf8');
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await win.loadURL(pathToFileURL(htmlPath).href);
    await new Promise((r) => setTimeout(r, 120));
    const showHf = job.displayHeaderFooter !== false;
    const buffer = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: showHf,
      headerTemplate: showHf
        ? (job.headerTemplate ??
          '<div style="font-size:9px;width:100%;padding:0 16px;"></div>')
        : '<div></div>',
      footerTemplate: showHf
        ? (job.footerTemplate ??
          '<div style="font-size:9px;width:100%;padding:0 16px;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>')
        : '<div></div>',
      generateDocumentOutline: true,
    });
    let bytes = new Uint8Array(buffer);
    if (job.outline && job.outline.length > 0) {
      bytes = await injectOutlines(bytes, job.outline);
    }
    writeFileSync(outPath, Buffer.from(bytes));
    console.log('PAGEFORGE_PDF_OK', bytes.length);
    app.exit(0);
  } catch (err) {
    console.error(String(err));
    app.exit(1);
  } finally {
    win.destroy();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

app.on('window-all-closed', () => {});
