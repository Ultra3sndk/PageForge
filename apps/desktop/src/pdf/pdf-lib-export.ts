/**
 * PDF exporter for Node/tests — Unicode via embedded Noto Sans (pdf-lib),
 * images, page breaks, bookmarks (no trailing /Next null), link annotations.
 *
 * The desktop app exports via Chromium `printToPDF` (see document-html.ts +
 * main/pdf-print.ts) for full pagination fidelity.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
} from 'pdf-lib';

import {
  collectHeadings,
  documentPlainText,
  type DocumentModel,
  type Paragraph,
  type Run,
} from '@pageforge/model';

export interface PdfExportOptions {
  bookmarks?: boolean;
  links?: boolean;
}

type Line = {
  text: string;
  link?: string;
  blockIndex?: number;
  imageBytes?: Uint8Array;
  imageMime?: string;
  forceBreak?: boolean;
  skip?: boolean;
};

function loadFontBytes(): Uint8Array | undefined {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, '../../../../resources/fonts/NotoSans-Regular.ttf'),
    join(here, '../../../resources/fonts/NotoSans-Regular.ttf'),
    join(process.cwd(), 'resources/fonts/NotoSans-Regular.ttf'),
  ];
  for (const p of candidates) {
    try {
      return new Uint8Array(readFileSync(p));
    } catch {
      /* next */
    }
  }
  return undefined;
}

function runText(run: Run): string {
  let t = run.text;
  if (run.tab === true) t = `\t${t}`;
  if (run.caps === true) t = t.toUpperCase();
  return t;
}

function decodeMedia(doc: DocumentModel, mediaId: string): { bytes: Uint8Array; mime: string } | undefined {
  const item = doc.media.find((m) => m.id === mediaId);
  if (item === undefined) return undefined;
  const bin = Uint8Array.from(atob(item.dataBase64), (c) => c.charCodeAt(0));
  return { bytes: bin, mime: item.contentType };
}

function buildLines(doc: DocumentModel): Line[] {
  const lines: Line[] = [];
  doc.body.forEach((block, blockIndex) => {
    if (block.type === 'paragraph') {
      const visibleRuns = block.runs.filter((r) => {
        if (r.revisionId === undefined) return true;
        const rev = doc.revisions.find((x) => x.id === r.revisionId);
        return rev?.kind !== 'delete' && !r.revisionId.startsWith('del');
      });
      const text = visibleRuns.map(runText).join('');
      const link = visibleRuns.find((r) => r.link !== undefined)?.link;
      lines.push({ text, link, blockIndex });
      for (const run of visibleRuns) {
        if (run.break === 'page') lines.push({ text: '', forceBreak: true, blockIndex });
        if (run.drawing?.type === 'image') {
          const m = decodeMedia(doc, run.drawing.mediaId);
          if (m !== undefined) {
            lines.push({ text: '', imageBytes: m.bytes, imageMime: m.mime, blockIndex });
          }
        }
      }
    } else if (block.type === 'pageBreak' || block.type === 'sectionBreak') {
      lines.push({ text: '', forceBreak: true, blockIndex });
    } else if (block.type === 'toc') {
      for (const e of block.entries ?? []) {
        lines.push({ text: `${e.text} …… ${String(e.page ?? '')}`, blockIndex });
      }
    } else if (block.type === 'table') {
      for (const row of block.rows) {
        const cells = row.cells.map((cell) =>
          cell.blocks
            .filter((b): b is Paragraph => b.type === 'paragraph')
            .map((p) => p.runs.map(runText).join(''))
            .join(' '),
        );
        lines.push({ text: cells.join(' | '), blockIndex });
      }
    } else if (block.type === 'image') {
      const m = decodeMedia(doc, block.mediaId);
      if (m !== undefined) {
        lines.push({ text: '', imageBytes: m.bytes, imageMime: m.mime, blockIndex });
      } else {
        lines.push({ text: `[Image: ${block.alt ?? block.mediaId}]`, blockIndex });
      }
    } else if (block.type === 'equation') {
      lines.push({ text: block.linear, blockIndex });
    } else if (block.type === 'chart') {
      lines.push({ text: `Graphique: ${block.title ?? block.chartType}`, blockIndex });
    } else {
      for (const part of documentPlainText({ ...doc, body: [block] }).split('\n')) {
        lines.push({ text: part, blockIndex });
      }
    }
  });
  return lines.length > 0 ? lines : [{ text: '' }];
}

/** Builds a multi-page PDF from the document (async). */
export async function documentToPdf(
  doc: DocumentModel,
  options: PdfExportOptions = {},
): Promise<Uint8Array> {
  const withBookmarks = options.bookmarks !== false;
  const withLinks = options.links !== false;
  const pageSetup = doc.sections[0]?.pageSetup;
  const width = (pageSetup?.widthTwips ?? 11906) / 20;
  const height = (pageSetup?.heightTwips ?? 16838) / 20;
  const margin = 72;
  const fontSize = 11;
  const leading = 14;

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fontBytes = loadFontBytes();
  let font: PDFFont;
  if (fontBytes !== undefined) {
    font = await pdf.embedFont(fontBytes, { subset: true });
  } else {
    font = await pdf.embedFont(StandardFonts.Helvetica);
  }

  const lines = buildLines(doc);
  const pages = [pdf.addPage([width, height])];
  let page = pages[0]!;
  let y = height - margin;
  const linePageIndex: number[] = [];

  const newPage = (): void => {
    page = pdf.addPage([width, height]);
    pages.push(page);
    y = height - margin;
  };

  for (const line of lines) {
    if (line.forceBreak === true) {
      newPage();
      linePageIndex.push(pages.length - 1);
      continue;
    }
    if (line.imageBytes !== undefined) {
      try {
        let img: PDFImage;
        if ((line.imageMime ?? '').includes('png') || line.imageBytes[0] === 0x89) {
          img = await pdf.embedPng(line.imageBytes);
        } else {
          img = await pdf.embedJpg(line.imageBytes);
        }
        const maxW = width - margin * 2;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const w = img.width * scale;
        const h = img.height * scale;
        if (y - h < margin) newPage();
        page.drawImage(img, { x: margin, y: y - h, width: w, height: h });
        y -= h + 8;
      } catch {
        if (y - leading < margin) newPage();
        page.drawText('[image]', {
          x: margin,
          y: y - fontSize,
          size: fontSize,
          font,
          color: rgb(0.3, 0.3, 0.3),
        });
        y -= leading;
      }
      linePageIndex.push(pages.length - 1);
      continue;
    }

    if (y - leading < margin) newPage();
    const text = (line.text.length > 0 ? line.text : ' ').slice(0, 800);
    const color = line.link !== undefined ? rgb(0.05, 0.27, 0.68) : rgb(0.05, 0.05, 0.05);
    try {
      page.drawText(text, {
        x: margin,
        y: y - fontSize,
        size: fontSize,
        font,
        color,
        maxWidth: width - margin * 2,
      });
    } catch {
      page.drawText(Array.from(text).map((ch) => (ch.codePointAt(0)! > 255 ? '?' : ch)).join(''), {
        x: margin,
        y: y - fontSize,
        size: fontSize,
        font,
        color,
      });
    }
    if (withLinks && line.link !== undefined) {
      const tw = Math.min(font.widthOfTextAtSize(text.slice(0, 100), fontSize), width - margin * 2);
      page.node.addAnnot(
        pdf.context.register(
          pdf.context.obj({
            Type: 'Annot',
            Subtype: 'Link',
            Rect: [margin, y - fontSize - 2, margin + tw, y + 2],
            Border: [0, 0, 0],
            A: {
              Type: 'Action',
              S: 'URI',
              URI: PDFString.of(line.link),
            },
          }),
        ),
      );
    }
    linePageIndex.push(pages.length - 1);
    y -= leading;
  }

  if (withBookmarks) {
    const headings = collectHeadings(doc, 9);
    if (headings.length > 0 && pages.length > 0) {
      const refs = headings.map(() => pdf.context.register(pdf.context.obj({})));
      const outlinesRef = pdf.context.register(
        pdf.context.obj({
          Type: 'Outlines',
          First: refs[0],
          Last: refs[refs.length - 1],
          Count: refs.length,
        }),
      );
      for (let i = 0; i < headings.length; i += 1) {
        const h = headings[i]!;
        const li = lines.findIndex((l) => l.blockIndex === h.blockIndex);
        const pi = Math.min(
          Math.max(0, li >= 0 ? (linePageIndex[li] ?? 0) : 0),
          pages.length - 1,
        );
        const node = {
          Title: pdf.context.obj(h.text),
          Parent: outlinesRef,
          Dest: [pages[pi]!.ref, 'XYZ', null, height - margin, null],
          Count: 0,
          ...(i > 0 ? { Prev: refs[i - 1] } : {}),
          ...(i < refs.length - 1 ? { Next: refs[i + 1] } : {}),
        };
        pdf.context.assign(refs[i]!, pdf.context.obj(node));
      }
      pdf.catalog.set(PDFName.of('Outlines'), outlinesRef);
      pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
    }
  }

  return await pdf.save({ useObjectStreams: false });
}

export function pdfBookmarkTitles(doc: DocumentModel): string[] {
  return collectHeadings(doc, 9).map((h) => h.text);
}

export type { Paragraph };
