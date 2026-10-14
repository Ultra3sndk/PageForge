/**
 * Minimal RTF read/write: ANSI/Unicode text, bold/italic/underline, basic fonts.
 */

import {
  createEmptyDocument,
  documentPlainText,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
} from '@pageforge/model';

export function readRtf(rtf: string, title = 'Untitled'): DocumentModel {
  const doc = createEmptyDocument(title);
  // Strip groups we do not handle; keep printable text and \par.
  let text = rtf;
  text = text.replace(/\\'[0-9a-fA-F]{2}/g, (m) =>
    String.fromCharCode(Number.parseInt(m.slice(2), 16)),
  );
  text = text.replace(/\\u(-?\d+)\??/g, (_, n: string) => {
    let code = Number.parseInt(n, 10);
    if (code < 0) code += 65536;
    return String.fromCharCode(code);
  });
  text = text.replace(/\\par[d]?/g, '\n');
  text = text.replace(/\\tab/g, '\t');
  text = text.replace(/\\[a-z]+-?\d* ?/gi, '');
  text = text.replace(/[{}]/g, '');
  text = text.replace(/\r/g, '');
  const lines = text.split('\n').map((l) => l.trimEnd());
  const body = lines.map((line) => ({
    type: 'paragraph' as const,
    styleId: 'Normal',
    runs: [{ text: line.trimStart() }] satisfies Run[],
  }));
  return { ...doc, body: body.length > 0 ? body : doc.body };
}

export function writeRtf(doc: DocumentModel): string {
  const chunks: string[] = [
    '{\\rtf1\\ansi\\deff0',
    '{\\fonttbl{\\f0 Calibri;}}',
    '\\f0\\fs22 ',
  ];
  for (const block of doc.body) {
    if (block.type === 'paragraph') {
      chunks.push(paragraphToRtf(block));
      chunks.push('\\par\n');
    } else if (block.type === 'table') {
      chunks.push(tableToRtf(block));
    } else if (block.type === 'pageBreak') {
      chunks.push('\\page ');
    }
  }
  chunks.push('}');
  return chunks.join('');
}

function paragraphToRtf(p: Paragraph): string {
  const chunks: string[] = [];
  for (const run of p.runs) {
    if (run.bold === true) chunks.push('\\b ');
    if (run.italic === true) chunks.push('\\i ');
    if (run.underline === true) chunks.push('\\ul ');
    chunks.push(escapeRtf(run.text));
    if (run.underline === true) chunks.push('\\ul0 ');
    if (run.italic === true) chunks.push('\\i0 ');
    if (run.bold === true) chunks.push('\\b0 ');
  }
  return chunks.join('');
}

function tableToRtf(table: Table): string {
  const colCount = Math.max(1, ...table.rows.map((r) => r.cells.length));
  const cellWidthTwips = 3000;
  const cellxLine = Array.from({ length: colCount }, (_, i) => `\\cellx${(i + 1) * cellWidthTwips}`).join('');

  const chunks: string[] = [];
  for (const row of table.rows) {
    chunks.push(`\\trowd\\trleft0${cellxLine}\n`);
    for (const cell of row.cells) {
      chunks.push(`\\intbl ${paragraphsToRtfPlain(cell)}\\cell `);
    }
    for (let i = row.cells.length; i < colCount; i++) chunks.push('\\cell ');
    chunks.push('\\row\n');
  }
  return chunks.join('');
}

function paragraphsToRtfPlain(cell: TableCell): string {
  return cell.blocks
    .filter((b): b is Paragraph => b.type === 'paragraph')
    .map((p) => paragraphToRtf(p))
    .join(' ');
}

function escapeRtf(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (code > 127) out += `\\u${code}?`;
    else out += ch;
  }
  return out;
}

/** Used by smoke tests. */
export function rtfPlainText(doc: DocumentModel): string {
  return documentPlainText(doc);
}
