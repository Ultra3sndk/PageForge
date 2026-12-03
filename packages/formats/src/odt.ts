/**
 * ODT (OpenDocument Text) package: paragraphs, headings, and tables.
 */

import {
  createEmptyDocument,
  documentPlainText,
  resolveOutlineLevel,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export function readOdt(bytes: Uint8Array, title = 'Untitled'): DocumentModel {
  const entries = unzipSync(bytes);
  const contentBytes = entries['content.xml'];
  const doc = createEmptyDocument(title);
  if (contentBytes === undefined) return doc;
  const xml = strFromU8(contentBytes);
  const textBodyMatch = /<office:text\b[^>]*>([\s\S]*?)<\/office:text>/i.exec(xml);
  const inner = textBodyMatch?.[1] ?? xml;
  const body = parseOdtBlocks(inner);
  return { ...doc, body: body.length > 0 ? body : doc.body };
}

function parseOdtBlocks(xml: string): Block[] {
  const blocks: Block[] = [];
  let pos = 0;
  const openRe = /<(table:table|text:h|text:p)(\s[^>]*)?>/g;
  while (pos < xml.length) {
    openRe.lastIndex = pos;
    const m = openRe.exec(xml);
    if (m === null) break;
    const tag = m[1]!;
    const attrs = m[2] ?? '';
    const startAfterOpen = m.index + m[0].length;
    if (m[0].endsWith('/>')) {
      if (tag === 'text:p') blocks.push({ type: 'paragraph', styleId: 'Normal', runs: [{ text: '' }] });
      pos = startAfterOpen;
      continue;
    }
    const endIdx = findMatchingClose(xml, tag, startAfterOpen);
    const inner = xml.slice(startAfterOpen, endIdx.contentEnd);
    pos = endIdx.afterClose;

    if (tag === 'table:table') {
      blocks.push(parseOdtTable(inner));
    } else if (tag === 'text:h') {
      const lvlMatch = /outline-level="(\d+)"/.exec(attrs);
      const level = lvlMatch?.[1] !== undefined ? Number.parseInt(lvlMatch[1], 10) : 1;
      const clamped = Math.max(1, Math.min(3, level));
      blocks.push({
        type: 'paragraph',
        styleId: clamped === 1 ? 'Heading1' : clamped === 2 ? 'Heading2' : 'Heading3',
        runs: [{ text: stripXmlText(inner) }],
      });
    } else {
      blocks.push({
        type: 'paragraph',
        styleId: 'Normal',
        runs: [{ text: stripXmlText(inner) }],
      });
    }
  }
  return blocks;
}

function findMatchingClose(
  xml: string,
  tag: string,
  from: number,
): { contentEnd: number; afterClose: number } {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(\\/?)${escaped}(?:\\s[^>]*)?>`, 'g');
  re.lastIndex = from;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    if (m[1] === '/') {
      depth -= 1;
      if (depth === 0) {
        return { contentEnd: m.index, afterClose: m.index + m[0].length };
      }
    } else if (!m[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return { contentEnd: xml.length, afterClose: xml.length };
}

function parseOdtTable(inner: string): Table {
  const rows: TableRow[] = [];
  let pos = 0;
  const rowRe = /<table:table-row(\s[^>]*)?>/g;
  while (pos < inner.length) {
    rowRe.lastIndex = pos;
    const rm = rowRe.exec(inner);
    if (rm === null) break;
    const rowEnd = findMatchingClose(inner, 'table:table-row', rm.index + rm[0].length);
    const rowXml = inner.slice(rm.index + rm[0].length, rowEnd.contentEnd);
    pos = rowEnd.afterClose;

    const cells: TableCell[] = [];
    let cpos = 0;
    const cellRe = /<table:table-cell(\s[^>]*)?>/g;
    while (cpos < rowXml.length) {
      cellRe.lastIndex = cpos;
      const cm = cellRe.exec(rowXml);
      if (cm === null) break;
      const cellAttrs = cm[1] ?? '';
      const spanMatch = /number-columns-spanned="(\d+)"/.exec(cellAttrs);
      const colSpan = spanMatch?.[1] !== undefined ? Number.parseInt(spanMatch[1], 10) : undefined;
      let cellInner = '';
      if (cm[0].endsWith('/>')) {
        cpos = cm.index + cm[0].length;
      } else {
        const cellEnd = findMatchingClose(rowXml, 'table:table-cell', cm.index + cm[0].length);
        cellInner = rowXml.slice(cm.index + cm[0].length, cellEnd.contentEnd);
        cpos = cellEnd.afterClose;
      }
      const blocks = parseOdtBlocks(cellInner);
      cells.push({
        blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', styleId: 'Normal', runs: [{ text: '' }] }],
        colSpan: colSpan !== undefined && colSpan > 1 ? colSpan : undefined,
      });
    }
    rows.push({ cells });
  }
  return { type: 'table', rows };
}

export function writeOdt(doc: DocumentModel): Uint8Array {
  const bodyXml = doc.body.map((b) => blockToOdt(b, doc)).join('');

  const content =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ` +
    `xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ` +
    `xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.2">` +
    `<office:body><office:text>${bodyXml}</office:text></office:body></office:document-content>`;

  const manifest =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">` +
    `<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/>` +
    `<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>` +
    `</manifest:manifest>`;

  const mimetype = strToU8('application/vnd.oasis.opendocument.text');
  // ODT requires an uncompressed mimetype as the first entry.
  return zipSync({
    mimetype: [mimetype, { level: 0 }],
    'content.xml': strToU8(content),
    'META-INF/manifest.xml': strToU8(manifest),
  });
}

function blockToOdt(block: Block, doc: DocumentModel): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphToOdt(block, doc);
    case 'table':
      return tableToOdt(block, doc);
    case 'image':
      return `<text:p>[image:${escapeXml(block.alt ?? block.mediaId)}]</text:p>`;
    case 'pageBreak':
      return '<text:p></text:p>';
    default:
      return `<text:p>${escapeXml(fallbackBlockText(block))}</text:p>`;
  }
}

function paragraphToOdt(p: Paragraph, doc: DocumentModel): string {
  const text = escapeXml(p.runs.map((r) => r.text).join(''));
  const level = resolveOutlineLevel(doc, p.styleId);
  if (level >= 1 && level <= 6) {
    return `<text:h text:outline-level="${String(level)}">${text}</text:h>`;
  }
  return `<text:p>${text}</text:p>`;
}

function tableToOdt(table: Table, doc: DocumentModel): string {
  const maxCols = Math.max(1, ...table.rows.map((r) => r.cells.length));
  const cols = `<table:table-column table:number-columns-repeated="${String(maxCols)}"/>`;
  const rows = table.rows
    .map((row) => {
      const cells = row.cells
        .map((cell) => {
          const span =
            cell.colSpan !== undefined && cell.colSpan > 1
              ? ` table:number-columns-spanned="${String(cell.colSpan)}"`
              : '';
          return `<table:table-cell${span}>${cellBlocksToOdt(cell, doc)}</table:table-cell>`;
        })
        .join('');
      return `<table:table-row>${cells}</table:table-row>`;
    })
    .join('');
  return `<table:table>${cols}${rows}</table:table>`;
}

function cellBlocksToOdt(cell: TableCell, doc: DocumentModel): string {
  if (cell.blocks.length === 0) return '<text:p></text:p>';
  return cell.blocks.map((b) => blockToOdt(b, doc)).join('');
}

function fallbackBlockText(block: Block): string {
  return documentPlainText({ ...createEmptyDocument(), body: [block] });
}

function stripXmlText(value: string): string {
  // Drop embedded footnote/annotation bodies when flattening text content.
  const withoutNotes = value.replace(/<text:note\b[\s\S]*?<\/text:note>/g, '');
  const stripped = withoutNotes
    .replace(/<text:tab\s*\/>/g, '\t')
    .replace(/<text:line-break\s*\/>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped);
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
