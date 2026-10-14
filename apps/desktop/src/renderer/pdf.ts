/**
 * Minimal PDF 1.4 exporter (Helvetica, text lines) — no dependency.
 */

import { documentPlainText, type DocumentModel } from '@pageforge/model';

/** Builds a simple multi-page PDF from plain paragraph text. */
export function documentToPdf(doc: DocumentModel): Uint8Array {
  const text = documentPlainText(doc);
  const lines = text.split('\n');
  const pageSetup = doc.sections[0]?.pageSetup;
  const width = Math.round((pageSetup?.widthTwips ?? 11906) / 20);
  const height = Math.round((pageSetup?.heightTwips ?? 16838) / 20);
  const margin = 72;
  const fontSize = 11;
  const leading = 14;
  const maxLines = Math.floor((height - margin * 2) / leading);

  const pages: string[][] = [];
  for (let i = 0; i < lines.length || pages.length === 0; i += maxLines) {
    pages.push(lines.slice(i, i + maxLines));
    if (lines.length === 0) break;
  }

  const objects: string[] = [];
  const offsets: number[] = [0];

  const add = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const kids: number[] = [];
  const contentIds: number[] = [];

  for (const pageLines of pages) {
    const streamLines = [
      'BT',
      `/F1 ${String(fontSize)} Tf`,
      `${String(margin)} ${String(height - margin)} Td`,
      `${String(leading)} TL`,
    ];
    pageLines.forEach((line, index) => {
      const escaped = line.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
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

  for (let i = 0; i < pages.length; i += 1) {
    const contentId = contentIds[i];
    if (contentId === undefined) continue;
    const pageId = add(
      `<< /Type /Page /Parent 0 0 R /MediaBox [0 0 ${String(width)} ${String(height)}] ` +
        `/Contents ${String(contentId)} 0 R /Resources << /Font << /F1 ${String(fontId)} 0 R >> >> >>`,
    );
    kids.push(pageId);
  }

  const pagesId = add(
    `<< /Type /Pages /Kids [${kids.map((id) => `${String(id)} 0 R`).join(' ')}] /Count ${String(kids.length)} >>`,
  );

  // Patch parent references in page objects.
  for (let i = 0; i < kids.length; i += 1) {
    const pageIndex = kids[i];
    if (pageIndex === undefined) continue;
    const current = objects[pageIndex - 1];
    if (current === undefined) continue;
    objects[pageIndex - 1] = current.replace('/Parent 0 0 R', `/Parent ${String(pagesId)} 0 R`);
  }

  const catalogId = add(`<< /Type /Catalog /Pages ${String(pagesId)} 0 R >>`);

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
