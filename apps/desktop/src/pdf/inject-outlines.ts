/**
 * Chromium's generateDocumentOutline is a no-op on Electron 44 here.
 * After printToPDF we attach /Outlines with pdf-lib so the app PDF has bookmarks.
 */

import { PDFDocument, PDFName } from 'pdf-lib';

export interface OutlineEntry {
  title: string;
  level?: number;
}

/** Attach outline bookmarks to an existing PDF (first page fallback for dest). */
export async function injectPdfOutlines(
  pdfBytes: Uint8Array,
  entries: OutlineEntry[],
): Promise<Uint8Array> {
  const titles = entries.map((e) => e.title.trim()).filter((t) => t.length > 0);
  if (titles.length === 0) return pdfBytes;

  const pdf = await PDFDocument.load(pdfBytes);
  const pages = pdf.getPages();
  if (pages.length === 0) return pdfBytes;

  const latin = new TextDecoder('latin1').decode(pdfBytes);
  const pageOffsets: number[] = [];
  const pageRe = /\/Type\s*\/Page[^s]/g;
  let m: RegExpExecArray | null;
  while ((m = pageRe.exec(latin)) !== null) {
    pageOffsets.push(m.index);
  }

  const pageForTitle = (title: string, index: number): number => {
    const needle = title.slice(0, Math.min(24, title.length));
    if (needle.length >= 2 && pageOffsets.length > 0) {
      const at = latin.indexOf(needle);
      if (at >= 0) {
        let page = 0;
        for (let i = 0; i < pageOffsets.length; i++) {
          if (pageOffsets[i]! <= at) page = i;
          else break;
        }
        return Math.min(page, pages.length - 1);
      }
    }
    return Math.min(
      Math.floor((index * pages.length) / Math.max(1, titles.length)),
      pages.length - 1,
    );
  };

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
    const title = titles[i]!;
    const pi = pageForTitle(title, i);
    const page = pages[pi]!;
    const height = page.getHeight();
    const node = {
      Title: pdf.context.obj(title),
      Parent: outlinesRef,
      Dest: [page.ref, 'XYZ', null, height - 36, null],
      Count: 0,
      ...(i > 0 ? { Prev: refs[i - 1] } : {}),
      ...(i < refs.length - 1 ? { Next: refs[i + 1] } : {}),
    };
    pdf.context.assign(refs[i]!, pdf.context.obj(node));
  }

  pdf.catalog.set(PDFName.of('Outlines'), outlinesRef);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  return pdf.save({ useObjectStreams: false });
}
