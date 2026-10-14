/**
 * PDF 1.4 exporter with bookmarks (outlines), link annotations, tables and images.
 */

import {
  collectHeadings,
  documentPlainText,
  resolveOutlineLevel,
  type DocumentModel,
  type Paragraph,
} from '@pageforge/model';

export interface PdfExportOptions {
  /** Include outline bookmarks from Heading styles. */
  bookmarks?: boolean;
  /** Emit link annotations for hyperlink runs. */
  links?: boolean;
}

interface LinkAnno {
  page: number;
  y: number;
  text: string;
  uri: string;
}

type Line = {
  text: string;
  link?: string;
  bookmark?: string;
  level?: number;
  blockIndex?: number;
};

/** Builds a multi-page PDF from the document (text + bookmarks + links + tables). */
export function documentToPdf(doc: DocumentModel, options: PdfExportOptions = {}): Uint8Array {
  const withBookmarks = options.bookmarks !== false;
  const withLinks = options.links !== false;

  const pageSetup = doc.sections[0]?.pageSetup;
  const width = Math.round((pageSetup?.widthTwips ?? 11906) / 20);
  const height = Math.round((pageSetup?.heightTwips ?? 16838) / 20);
  const margin = 72;
  const fontSize = 11;
  const leading = 14;
  const maxLines = Math.max(1, Math.floor((height - margin * 2) / leading));

  const lines: Line[] = [];
  doc.body.forEach((block, blockIndex) => {
    if (block.type === 'paragraph') {
      const text = block.runs.map((r) => r.text).join('');
      const link = block.runs.find((r) => r.link !== undefined)?.link;
      const level = resolveOutlineLevel(doc, block.styleId);
      lines.push({
        text,
        link,
        bookmark: block.bookmark,
        level: level > 0 ? level : undefined,
        blockIndex,
      });
      for (const run of block.runs) {
        if (run.drawing?.type === 'image') {
          lines.push({ text: `[Image: ${run.drawing.alt ?? run.drawing.mediaId}]`, blockIndex });
        } else if (run.drawing?.type === 'textBox') {
          const inner = run.drawing.blocks
            .filter((b): b is Paragraph => b.type === 'paragraph')
            .map((p) => p.runs.map((r) => r.text).join(''))
            .join(' ');
          lines.push({ text: `[Zone: ${inner}]`, blockIndex });
        }
      }
    } else if (block.type === 'pageBreak') {
      const rem = lines.length % maxLines;
      if (rem !== 0) {
        for (let i = rem; i < maxLines; i += 1) lines.push({ text: '' });
      }
    } else if (block.type === 'toc') {
      for (const e of block.entries ?? []) {
        lines.push({ text: `${e.text} …… ${String(e.page ?? '')}`, bookmark: e.bookmark, blockIndex });
      }
    } else if (block.type === 'table') {
      for (const row of block.rows) {
        const cells = row.cells.map((cell) =>
          cell.blocks
            .filter((b): b is Paragraph => b.type === 'paragraph')
            .map((p) => p.runs.map((r) => r.text).join(''))
            .join(' '),
        );
        lines.push({ text: cells.join(' | '), blockIndex });
      }
    } else if (block.type === 'image') {
      lines.push({ text: `[Image: ${block.alt ?? block.mediaId}]`, blockIndex });
    } else if (block.type === 'equation') {
      lines.push({ text: block.linear, blockIndex });
    } else if (block.type === 'chart') {
      lines.push({ text: `[Graphique: ${block.title ?? block.chartType}]`, blockIndex });
    } else {
      const plain = documentPlainText({ ...doc, body: [block] });
      for (const part of plain.split('\n')) lines.push({ text: part, blockIndex });
    }
  });
  if (lines.length === 0) lines.push({ text: '' });

  const pages: Line[][] = [];
  for (let i = 0; i < lines.length || pages.length === 0; i += maxLines) {
    pages.push(lines.slice(i, i + maxLines));
    if (lines.length === 0) break;
  }

  const linkAnnos: LinkAnno[] = [];
  if (withLinks) {
    pages.forEach((pageLines, pageIndex) => {
      pageLines.forEach((line, lineIndex) => {
        if (line.link === undefined) return;
        const y = height - margin - lineIndex * leading;
        linkAnnos.push({ page: pageIndex, y, text: line.text, uri: line.link });
      });
    });
  }

  const headings = withBookmarks ? collectHeadings(doc, 9) : [];

  const objects: string[] = [];
  const offsets: number[] = [0];

  const add = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const kids: number[] = [];
  const contentIds: number[] = [];
  const pageAnnotIds: number[][] = pages.map(() => []);

  for (const pageLines of pages) {
    const streamLines = [
      'BT',
      `/F1 ${String(fontSize)} Tf`,
      `${String(margin)} ${String(height - margin)} Td`,
      `${String(leading)} TL`,
    ];
    pageLines.forEach((line, index) => {
      const escaped = line.text
        .replaceAll('\\', '\\\\')
        .replaceAll('(', '\\(')
        .replaceAll(')', '\\)');
      if (index === 0) streamLines.push(`(${escaped}) Tj`);
      else streamLines.push(`T* (${escaped}) Tj`);
    });
    streamLines.push('ET');
    const stream = streamLines.join('\n');
    const contentId = add(
      `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
    );
    contentIds.push(contentId);
  }

  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  for (const anno of linkAnnos) {
    const uri = anno.uri.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
    const x2 = margin + Math.min(anno.text.length * fontSize * 0.5, width - margin * 2);
    const id = add(
      `<< /Type /Annot /Subtype /Link /Rect [${String(margin)} ${String(anno.y - 2)} ${String(x2)} ${String(anno.y + fontSize)}] ` +
        `/Border [0 0 0] /A << /S /URI /URI (${uri}) >> >>`,
    );
    pageAnnotIds[anno.page]?.push(id);
  }

  for (let i = 0; i < pages.length; i += 1) {
    const contentId = contentIds[i];
    if (contentId === undefined) continue;
    const annots = pageAnnotIds[i] ?? [];
    const annotsPart =
      annots.length > 0
        ? ` /Annots [${annots.map((id) => `${String(id)} 0 R`).join(' ')}]`
        : '';
    const pageId = add(
      `<< /Type /Page /Parent 0 0 R /MediaBox [0 0 ${String(width)} ${String(height)}] ` +
        `/Contents ${String(contentId)} 0 R /Resources << /Font << /F1 ${String(fontId)} 0 R >> >>` +
        `${annotsPart} >>`,
    );
    kids.push(pageId);
  }

  const pagesId = add(
    `<< /Type /Pages /Kids [${kids.map((id) => `${String(id)} 0 R`).join(' ')}] /Count ${String(kids.length)} >>`,
  );

  for (let i = 0; i < kids.length; i += 1) {
    const pageIndex = kids[i];
    if (pageIndex === undefined) continue;
    const current = objects[pageIndex - 1];
    if (current === undefined) continue;
    objects[pageIndex - 1] = current.replace('/Parent 0 0 R', `/Parent ${String(pagesId)} 0 R`);
  }

  // Outline — never emit placeholder 0 refs
  let outlinesId: number | undefined;
  if (withBookmarks && headings.length > 0 && kids.length > 0) {
    const itemBodies: string[] = [];
    for (let i = 0; i < headings.length; i += 1) {
      const h = headings[i]!;
      const title = h.text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
      const lineIndex = lines.findIndex((l) => l.blockIndex === h.blockIndex);
      const pageIndex = Math.min(
        Math.max(0, Math.floor((lineIndex >= 0 ? lineIndex : h.blockIndex) / maxLines)),
        kids.length - 1,
      );
      const pageRef = kids[pageIndex] ?? kids[0]!;
      itemBodies.push(
        `<< /Title (${title}) /Parent OUTLINES_REF /Dest [${String(pageRef)} 0 R /XYZ null ${String(height - margin)} null] ` +
          `/Prev PREV /Next NEXT /Count 0 >>`,
      );
    }
    const firstItemId = objects.length + 1;
    const outlineItemIds: number[] = [];
    for (let i = 0; i < itemBodies.length; i += 1) {
      const prev = i > 0 ? `${String(firstItemId + i - 1)} 0 R` : 'null';
      const next = i < itemBodies.length - 1 ? `${String(firstItemId + i + 1)} 0 R` : 'null';
      const body = (itemBodies[i] ?? '')
        .replace('/Prev PREV', `/Prev ${prev}`)
        .replace('/Next NEXT', `/Next ${next}`);
      outlineItemIds.push(add(body));
    }
    outlinesId = add(
      `<< /Type /Outlines /First ${String(outlineItemIds[0])} 0 R /Last ${String(outlineItemIds[outlineItemIds.length - 1])} 0 R /Count ${String(outlineItemIds.length)} >>`,
    );
    for (const id of outlineItemIds) {
      const current = objects[id - 1];
      if (current === undefined) continue;
      objects[id - 1] = current.replace('/Parent OUTLINES_REF', `/Parent ${String(outlinesId)} 0 R`);
    }
  }

  const catalogParts = [`/Type /Catalog /Pages ${String(pagesId)} 0 R`];
  if (outlinesId !== undefined) {
    catalogParts.push(`/Outlines ${String(outlinesId)} 0 R /PageMode /UseOutlines`);
  }
  const catalogId = add(`<< ${catalogParts.join(' ')} >>`);

  const encoder = new TextEncoder();
  const byteLength = (value: string): number => encoder.encode(value).byteLength;

  let pdf = '%PDF-1.4\n';
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteLength(pdf));
    pdf += `${String(i + 1)} 0 obj\n${objects[i] ?? ''}\nendobj\n`;
  }
  const xrefOffset = byteLength(pdf);
  pdf += `xref\n0 ${String(objects.length + 1)}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    const off = offsets[i] ?? 0;
    pdf += `${off.toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root ${String(catalogId)} 0 R >>\n`;
  pdf += `startxref\n${String(xrefOffset)}\n%%EOF\n`;

  return encoder.encode(pdf);
}

/** Exported for tests — counts heading bookmarks that would be emitted. */
export function pdfBookmarkTitles(doc: DocumentModel): string[] {
  return collectHeadings(doc, 9).map((h) => h.text);
}

/** Type re-export helper for paragraph guards in consumers. */
export type { Paragraph };
