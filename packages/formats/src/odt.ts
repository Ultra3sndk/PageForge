/**
 * Minimal ODT (OpenDocument Text) package: content.xml paragraphs + styles.
 */

import {
  createEmptyDocument,
  documentPlainText,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Table,
  type TableCell,
} from '@pageforge/model';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export function readOdt(bytes: Uint8Array, title = 'Untitled'): DocumentModel {
  const entries = unzipSync(bytes);
  const contentBytes = entries['content.xml'];
  const doc = createEmptyDocument(title);
  if (contentBytes === undefined) return doc;
  const xml = strFromU8(contentBytes);
  const body: DocumentModel['body'] = [];
  const re = /<text:h\b[^>]*outline-level="(\d+)"[^>]*>([\s\S]*?)<\/text:h>|<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      const level = Number.parseInt(match[1], 10);
      const text = stripXml(match[2] ?? '');
      body.push({
        type: 'paragraph',
        styleId: level <= 1 ? 'Heading1' : level === 2 ? 'Heading2' : 'Heading3',
        runs: [{ text }],
      });
    } else {
      body.push({ type: 'paragraph', styleId: 'Normal', runs: [{ text: stripXml(match[3] ?? '') }] });
    }
  }
  return { ...doc, body: body.length > 0 ? body : doc.body };
}

export function writeOdt(doc: DocumentModel): Uint8Array {
  const bodyXml = doc.body.map(blockToOdt).join('');

  const content =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ` +
    `xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ` +
    `xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0">` +
    `<office:body><office:text>${bodyXml}</office:text></office:body></office:document-content>`;

  const manifest =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">` +
    `<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>` +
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

function blockToOdt(block: Block): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphToOdt(block);
    case 'table':
      return tableToOdt(block);
    case 'image':
      return `<text:p>[image:${escapeXml(block.alt ?? block.mediaId)}]</text:p>`;
    case 'pageBreak':
      return '<text:p></text:p>';
    default:
      return `<text:p>${escapeXml(fallbackBlockText(block))}</text:p>`;
  }
}

function paragraphToOdt(p: Paragraph): string {
  const text = escapeXml(p.runs.map((r) => r.text).join(''));
  if (p.styleId === 'Heading1') return `<text:h text:outline-level="1">${text}</text:h>`;
  if (p.styleId === 'Heading2') return `<text:h text:outline-level="2">${text}</text:h>`;
  if (p.styleId === 'Heading3') return `<text:h text:outline-level="3">${text}</text:h>`;
  return `<text:p>${text}</text:p>`;
}

function tableToOdt(table: Table): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells.map((cell) => `<table:table-cell>${cellBlocksToOdt(cell)}</table:table-cell>`).join('');
      return `<table:table-row>${cells}</table:table-row>`;
    })
    .join('');
  return `<table:table>${rows}</table:table>`;
}

function cellBlocksToOdt(cell: TableCell): string {
  const paras = cell.blocks.filter((b): b is Paragraph => b.type === 'paragraph');
  if (paras.length === 0) return '<text:p></text:p>';
  return paras.map((p) => paragraphToOdt(p)).join('');
}

function fallbackBlockText(block: Block): string {
  return documentPlainText({ ...createEmptyDocument(), body: [block] });
}

function stripXml(value: string): string {
  return value
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .trim();
}

function escapeXml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function odtPlainText(doc: DocumentModel): string {
  return documentPlainText(doc);
}
