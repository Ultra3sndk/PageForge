/**
 * Markdown subset: ATX headings, bold/italic, bullet/numbered lists, links.
 */

import {
  createEmptyDocument,
  documentPlainText,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';

export function readMarkdown(text: string, title = 'Untitled'): DocumentModel {
  const doc = createEmptyDocument(title);
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const body: DocumentModel['body'] = [];

  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      body.push({
        type: 'paragraph',
        styleId: level === 1 ? 'Heading1' : level === 2 ? 'Heading2' : 'Heading3',
        runs: parseInline(heading[2] ?? ''),
      });
      continue;
    }
    const bullet = /^[\*\-\+]\s+(.*)$/.exec(line);
    if (bullet) {
      body.push({
        type: 'paragraph',
        styleId: 'Normal',
        list: { type: 'bullet', level: 0 },
        runs: parseInline(bullet[1] ?? ''),
      });
      continue;
    }
    const numbered = /^\d+\.\s+(.*)$/.exec(line);
    if (numbered) {
      body.push({
        type: 'paragraph',
        styleId: 'Normal',
        list: { type: 'number', level: 0 },
        runs: parseInline(numbered[1] ?? ''),
      });
      continue;
    }
    body.push({ type: 'paragraph', styleId: 'Normal', runs: parseInline(line) });
  }

  return { ...doc, body: body.length > 0 ? body : doc.body };
}

export function writeMarkdown(doc: DocumentModel): string {
  const lines: string[] = [];
  for (const block of doc.body) {
    if (block.type === 'table') {
      lines.push(tableToMarkdown(block));
      continue;
    }
    if (block.type !== 'paragraph') {
      if (block.type === 'pageBreak') lines.push('');
      continue;
    }
    const text = runsToMarkdown(block.runs);
    if (block.styleId === 'Heading1') lines.push(`# ${text}`);
    else if (block.styleId === 'Heading2') lines.push(`## ${text}`);
    else if (block.styleId === 'Heading3') lines.push(`### ${text}`);
    else if (block.list?.type === 'bullet') lines.push(`- ${text}`);
    else if (block.list?.type === 'number') lines.push(`1. ${text}`);
    else lines.push(text);
  }
  return lines.join('\n');
}

/** Fallback plain dump used by tests that only care about text. */
export function markdownPlainFallback(doc: DocumentModel): string {
  return documentPlainText(doc);
}

function parseInline(text: string): Run[] {
  const runs: Run[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) runs.push({ text: text.slice(last, match.index) });
    const token = match[0];
    if (token.startsWith('**')) runs.push({ text: token.slice(2, -2), bold: true });
    else if (token.startsWith('*') || token.startsWith('_'))
      runs.push({ text: token.slice(1, -1), italic: true });
    else if (token.startsWith('`')) runs.push({ text: token.slice(1, -1), font: 'Consolas' });
    else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) runs.push({ text: link[1] ?? '', link: link[2] });
      else runs.push({ text: token });
    }
    last = match.index + token.length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs.length > 0 ? runs : [{ text: '' }];
}

function tableToMarkdown(table: Table): string {
  if (table.rows.length === 0) return '';
  const lines: string[] = [];
  const first = table.rows[0];
  if (first !== undefined) {
    lines.push(markdownTableRow(first));
    const cols = Math.max(1, first.cells.length);
    lines.push(`| ${Array.from({ length: cols }, () => '---').join(' | ')} |`);
  }
  for (let i = 1; i < table.rows.length; i++) {
    const row = table.rows[i];
    if (row !== undefined) lines.push(markdownTableRow(row));
  }
  return lines.join('\n');
}

function markdownTableRow(row: TableRow): string {
  const cells = row.cells.map((cell) => escapeMarkdownTableCell(cellText(cell)));
  return `| ${cells.join(' | ')} |`;
}

function cellText(cell: TableCell): string {
  return cell.blocks
    .filter((b): b is Paragraph => b.type === 'paragraph')
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join(' ');
}

function escapeMarkdownTableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
}

function runsToMarkdown(runs: Run[]): string {
  return runs
    .map((run) => {
      let t = run.text;
      if (run.bold === true) t = `**${t}**`;
      else if (run.italic === true) t = `*${t}*`;
      if (run.link !== undefined) t = `[${run.text}](${run.link})`;
      return t;
    })
    .join('');
}

export type { Paragraph };
