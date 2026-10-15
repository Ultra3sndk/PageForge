/**
 * Chromium printToPDF — Unicode fonts, images, real pagination, headers/footers,
 * CSS @page sizes (mixed portrait/landscape). Bookmarks are injected with pdf-lib
 * because Electron 44's generateDocumentOutline does not emit /Outlines here.
 *
 * IMPORTANT: do NOT pass `pageSize: { width, height }` in microns — that crashes
 * the print compositor on Electron 44. Use preferCSSPageSize + CSS @page only.
 *
 * IMPORTANT: never wait for `did-finish-load` *after* `await loadURL()` — the
 * event may already have fired while `isLoading()` is still true (deadlock).
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BrowserWindow } from 'electron';
import { PDFDocument } from 'pdf-lib';

import { injectPdfOutlines, type OutlineEntry } from '../pdf/inject-outlines.js';
import { resolveOutlinePagesFromPdf } from '../pdf/resolve-outline-pages.js';
import type { PrintToPdfRequest, PrintToPdfSection } from '../shared/ipc.cjs';

interface MeasuredHeading {
  title: string;
  level: number;
  /** Approximate 0-based page from layout offset / page height. */
  pageIndex: number;
}

async function loadHtml(win: BrowserWindow, html: string, dir: string): Promise<void> {
  const htmlPath = join(dir, `print-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(htmlPath, html, 'utf8');
  // `loadURL` already resolves when the document is loaded — do not re-await
  // `did-finish-load` afterwards (race → permanent hang).
  await win.loadURL(pathToFileURL(htmlPath).href);
  await new Promise((r) => setTimeout(r, 120));
}

async function redistributeFootnotes(win: BrowserWindow, pageHeightPx: number): Promise<void> {
  // Content-box height ≈ page height minus typical margins (~15%).
  const contentPageH = Math.max(400, Math.round(pageHeightPx * 0.85));
  const script = `(() => {
    const pageH = Math.max(1, ${JSON.stringify(contentPageH)});
    const wraps = Array.from(document.querySelectorAll('.pf-footnotes, .pf-footnotes-near'));
    const notes = Array.from(document.querySelectorAll('.pf-footnote'));
    if (notes.length === 0) return;
    const byId = new Map();
    for (const n of notes) {
      if (n.id) byId.set(n.id, n);
    }
    for (const w of wraps) w.remove();
    const absTop = (el) => {
      let y = 0;
      let n = el;
      while (n) { y += n.offsetTop; n = n.offsetParent; }
      return y;
    };
    const refs = Array.from(document.querySelectorAll('a[href^="#pf-fn-"]'));
    const pageNotes = new Map();
    for (const ref of refs) {
      const id = (ref.getAttribute('href') || '').replace(/^#/, '');
      const note = byId.get(id);
      if (!note) continue;
      const page = Math.max(0, Math.floor(absTop(ref) / pageH));
      if (!pageNotes.has(page)) pageNotes.set(page, []);
      const list = pageNotes.get(page);
      if (!list.includes(note)) list.push(note);
    }
    const placed = new Set();
    for (const list of pageNotes.values()) for (const n of list) placed.add(n);
    const orphans = notes.filter((n) => !placed.has(n));
    if (orphans.length > 0) {
      const lastPage = Math.max(0, ...Array.from(pageNotes.keys()), 0);
      if (!pageNotes.has(lastPage)) pageNotes.set(lastPage, []);
      pageNotes.get(lastPage).push(...orphans);
    }
    // Already near their refs: if only one note per page group and it sits
    // next to its ref, leave as pf-footnotes-page after the ref's paragraph.
    const body = document.body;
    const flow = Array.from(
      body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, table, section, div, li'),
    );
    for (const [page, list] of pageNotes) {
      const limit = (Number(page) + 1) * pageH;
      let anchor = null;
      for (const el of flow) {
        if (absTop(el) < limit - 8) anchor = el;
      }
      if (!anchor) anchor = body.lastElementChild;
      const wrap = document.createElement('aside');
      wrap.className = 'pf-footnotes pf-footnotes-page';
      wrap.setAttribute('data-page', String(page));
      wrap.style.cssText =
        'margin-top:0.5em;border-top:1px solid #888;padding-top:0.2em;font-size:9pt;break-inside:avoid;';
      for (const n of list) wrap.appendChild(n);
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
      } else {
        body.appendChild(wrap);
      }
    }
  })()`;
  try {
    await win.webContents.executeJavaScript(script, true);
  } catch {
    /* keep footnotes near their paragraphs if script fails */
  }
}

async function measureHeadings(win: BrowserWindow, pageHeightPx: number): Promise<MeasuredHeading[]> {
  const script = `(() => {
    const pageH = ${JSON.stringify(pageHeightPx)};
    const nodes = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'));
    return nodes.map((el) => {
      let y = 0;
      let n = el;
      while (n) { y += n.offsetTop; n = n.offsetParent; }
      const level = parseInt(String(el.tagName).slice(1), 10) || 1;
      return {
        title: String(el.textContent || '').replace(/\\s+/g, ' ').trim(),
        level,
        pageIndex: Math.max(0, Math.floor(y / Math.max(1, pageH))),
      };
    }).filter((h) => h.title.length > 0);
  })()`;
  try {
    const result = (await win.webContents.executeJavaScript(script, true)) as MeasuredHeading[];
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

async function printOnce(
  win: BrowserWindow,
  opts: {
    headerTemplate?: string;
    footerTemplate?: string;
    displayHeaderFooter?: boolean;
  },
): Promise<Uint8Array> {
  const showHf = opts.displayHeaderFooter !== false;
  const buffer = await win.webContents.printToPDF({
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: showHf,
    headerTemplate: showHf
      ? (opts.headerTemplate ??
        '<div style="font-size:9px;width:100%;padding:0 16px;"></div>')
      : '<div></div>',
    footerTemplate: showHf
      ? (opts.footerTemplate ??
        '<div style="font-size:9px;width:100%;padding:0 16px;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>')
      : '<div></div>',
    generateDocumentOutline: true,
  });
  return new Uint8Array(buffer);
}

async function mergePdfs(parts: Uint8Array[]): Promise<Uint8Array> {
  if (parts.length === 0) return new Uint8Array();
  if (parts.length === 1) return parts[0]!;
  const out = await PDFDocument.create();
  for (const part of parts) {
    const src = await PDFDocument.load(part);
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const p of pages) out.addPage(p);
  }
  return new Uint8Array(await out.save({ useObjectStreams: false }));
}

/**
 * Replace even (1-based even → 0-based odd indices) pages of `oddPdf` with the
 * matching pages from `evenPdf`, so odd/even headers can differ.
 */
async function weaveOddEven(oddPdf: Uint8Array, evenPdf: Uint8Array): Promise<Uint8Array> {
  const odd = await PDFDocument.load(oddPdf);
  const even = await PDFDocument.load(evenPdf);
  const out = await PDFDocument.create();
  const n = odd.getPageCount();
  for (let i = 0; i < n; i++) {
    const src = i % 2 === 1 ? even : odd;
    const [page] = await out.copyPages(src, [i]);
    out.addPage(page!);
  }
  return new Uint8Array(await out.save({ useObjectStreams: false }));
}

async function replaceFirstPage(basePdf: Uint8Array, firstPdf: Uint8Array): Promise<Uint8Array> {
  const base = await PDFDocument.load(basePdf);
  const first = await PDFDocument.load(firstPdf);
  if (base.getPageCount() === 0 || first.getPageCount() === 0) return basePdf;
  const out = await PDFDocument.create();
  const [p0] = await out.copyPages(first, [0]);
  out.addPage(p0!);
  if (base.getPageCount() > 1) {
    const rest = await out.copyPages(
      base,
      Array.from({ length: base.getPageCount() - 1 }, (_, i) => i + 1),
    );
    for (const p of rest) out.addPage(p);
  }
  return new Uint8Array(await out.save({ useObjectStreams: false }));
}

function sectionNeedsVariants(section: PrintToPdfSection): boolean {
  return (
    (section.headerTemplateFirst !== undefined && section.headerTemplateFirst.length > 0) ||
    (section.footerTemplateFirst !== undefined && section.footerTemplateFirst.length > 0) ||
    (section.headerTemplateEven !== undefined && section.headerTemplateEven.length > 0) ||
    (section.footerTemplateEven !== undefined && section.footerTemplateEven.length > 0)
  );
}

async function printSectionJob(
  win: BrowserWindow,
  dir: string,
  section: PrintToPdfSection,
  displayHeaderFooter: boolean,
): Promise<{ bytes: Uint8Array; headings: MeasuredHeading[]; pageOffset: number }> {
  const pageHeightPx = Math.max(
    600,
    Math.round(((section.pageHeightMicrons || 297000) / 25400) * 96),
  );

  const loadAndPlaceNotes = async (): Promise<void> => {
    await loadHtml(win, section.html, dir);
    await redistributeFootnotes(win, pageHeightPx);
  };

  await loadAndPlaceNotes();
  const headings = await measureHeadings(win, pageHeightPx);

  const showHf = displayHeaderFooter && section.displayHeaderFooter !== false;
  let bytes = await printOnce(win, {
    displayHeaderFooter: showHf,
    headerTemplate: section.headerTemplate,
    footerTemplate: section.footerTemplate,
  });

  if (showHf && sectionNeedsVariants(section)) {
    // Even/odd first, then overlay the title-page (first) header on page 1.
    // Re-place footnotes after every reload — variants would otherwise push
    // all notes back to the end of the section.
    if (
      section.headerTemplateEven !== undefined ||
      section.footerTemplateEven !== undefined
    ) {
      await loadAndPlaceNotes();
      const evenBytes = await printOnce(win, {
        displayHeaderFooter: true,
        headerTemplate: section.headerTemplateEven ?? section.headerTemplate,
        footerTemplate: section.footerTemplateEven ?? section.footerTemplate,
      });
      bytes = await weaveOddEven(bytes, evenBytes);
    }
    if (
      section.headerTemplateFirst !== undefined ||
      section.footerTemplateFirst !== undefined
    ) {
      await loadAndPlaceNotes();
      const firstBytes = await printOnce(win, {
        displayHeaderFooter: true,
        headerTemplate: section.headerTemplateFirst ?? section.headerTemplate,
        footerTemplate: section.footerTemplateFirst ?? section.footerTemplate,
      });
      bytes = await replaceFirstPage(bytes, firstBytes);
    }
  }

  return { bytes, headings, pageOffset: 0 };
}

/** Renders HTML in a hidden window and returns PDF bytes via Chromium. */
export async function htmlToPdf(request: PrintToPdfRequest): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), 'pageforge-pdf-'));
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
    const displayHeaderFooter = request.displayHeaderFooter !== false;
    const sections = request.sections;
    let bytes: Uint8Array;
    let measured: MeasuredHeading[] = [];

    if (sections !== undefined && sections.length > 0) {
      const parts: Uint8Array[] = [];
      let pageOffset = 0;
      for (const section of sections) {
        const printed = await printSectionJob(win, dir, section, displayHeaderFooter);
        for (const h of printed.headings) {
          measured.push({ ...h, pageIndex: h.pageIndex + pageOffset });
        }
        const doc = await PDFDocument.load(printed.bytes);
        pageOffset += doc.getPageCount();
        parts.push(printed.bytes);
      }
      bytes = await mergePdfs(parts);
    } else {
      await loadHtml(win, request.html, dir);
      const pageHeightPx = Math.max(
        600,
        Math.round(((request.pageHeightMicrons ?? 297000) / 25400) * 96),
      );
      await redistributeFootnotes(win, pageHeightPx);
      measured = await measureHeadings(win, pageHeightPx);
      bytes = await printOnce(win, {
        displayHeaderFooter,
        headerTemplate: request.headerTemplate,
        footerTemplate: request.footerTemplate,
      });
    }

    if (request.outline !== undefined && request.outline.length > 0) {
      // Prefer real page indices from PDF text search (audit: no height estimation).
      const fromPdf = resolveOutlinePagesFromPdf(
        bytes,
        request.outline.map((e) => ({ title: e.title, level: e.level })),
      );
      const byTitle = new Map(measured.map((h) => [h.title, h]));
      const outline: OutlineEntry[] = request.outline.map((e, i) => {
        const pdfHit = fromPdf[i];
        const layoutHit =
          byTitle.get(e.title) ??
          measured.find((h) => h.title.includes(e.title) || e.title.includes(h.title));
        return {
          title: e.title,
          level: e.level ?? pdfHit?.level ?? layoutHit?.level ?? 1,
          pageIndex: pdfHit?.pageIndex ?? layoutHit?.pageIndex ?? e.pageIndex ?? i,
        };
      });
      bytes = new Uint8Array(await injectPdfOutlines(bytes, outline));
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
