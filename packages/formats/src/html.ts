/**
 * HTML subset: paragraphs, headings, bold/italic/underline, lists, links, simple tables.
 * Scripts and event handlers are stripped on read and never written.
 */

import {
  createEmptyDocument,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';

export function readHtml(html: string, title = 'Untitled'): DocumentModel {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '');
  const doc = createEmptyDocument(title);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(cleaned);
  if (titleMatch?.[1]) doc.meta.title = decodeEntities(stripTags(titleMatch[1])).trim();

  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(cleaned);
  const bodyHtml = bodyMatch?.[1] ?? cleaned;
  const body = parseBlocks(bodyHtml);
  return { ...doc, body: body.length > 0 ? body : doc.body };
}

export function writeHtml(doc: DocumentModel): string {
  const parts: string[] = [];
  for (const block of doc.body) {
    if (block.type === 'paragraph') parts.push(paragraphHtml(block));
    else if (block.type === 'table') parts.push(tableHtml(block));
    else if (block.type === 'pageBreak') parts.push('<hr data-page-break="true"/>');
    else if (block.type === 'image') {
      parts.push(`<p><img alt="${escapeAttr(block.alt ?? '')}" data-media="${escapeAttr(block.mediaId)}"/></p>`);
    } else if (block.type === 'toc') parts.push('<nav data-toc="true">Table of contents</nav>');
  }
  const title = escapeHtml(doc.meta.title ?? 'Untitled');
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${title}</title></head>` +
    `<body>${parts.join('\n')}</body></html>`
  );
}

function parseBlocks(html: string): DocumentModel['body'] {
  const blocks: DocumentModel['body'] = [];
  const re =
    /<(h[1-3]|p|ul|ol|table|hr)(\s[^>]*)?>([\s\S]*?)<\/\1>|<hr\b[^>]*\/?>/gi;
  let match: RegExpExecArray | null;
  let matched = false;
  while ((match = re.exec(html)) !== null) {
    matched = true;
    const tag = (match[1] ?? 'hr').toLowerCase();
    const inner = match[3] ?? '';
    if (tag === 'hr') {
      blocks.push({ type: 'pageBreak' });
      continue;
    }
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      blocks.push({
        type: 'paragraph',
        styleId: tag === 'h1' ? 'Heading1' : tag === 'h2' ? 'Heading2' : 'Heading3',
        runs: htmlToRuns(inner),
      });
    } else if (tag === 'p') {
      blocks.push({ type: 'paragraph', styleId: 'Normal', runs: htmlToRuns(inner) });
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [...inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)];
      for (const item of items) {
        blocks.push({
          type: 'paragraph',
          styleId: 'Normal',
          list: { type: tag === 'ul' ? 'bullet' : 'number', level: 0 },
          runs: htmlToRuns(item[1] ?? ''),
        });
      }
    } else if (tag === 'table') {
      blocks.push(parseTable(inner));
    }
  }
  if (!matched) {
    const text = decodeEntities(stripTags(html)).trim();
    if (text !== '') blocks.push({ type: 'paragraph', runs: [{ text }] });
  }
  return blocks;
}

function parseTable(inner: string): Table {
  const rows: TableRow[] = [];
  for (const rowMatch of inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells: TableCell[] = [];
    for (const cellMatch of (rowMatch[1] ?? '').matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)) {
      cells.push({
        blocks: [{ type: 'paragraph', runs: htmlToRuns(cellMatch[1] ?? '') }],
      });
    }
    rows.push({ cells });
  }
  return { type: 'table', rows };
}

function htmlToRuns(html: string): Run[] {
  // Flatten a few inline tags into runs.
  const runs: Run[] = [];
  const tokenRe = /<(strong|b|em|i|u|a)(\s[^>]*)?>([\s\S]*?)<\/\1>|<br\s*\/?>|([^<]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    if (match[4] !== undefined) {
      const text = decodeEntities(match[4]);
      if (text !== '') runs.push({ text });
      continue;
    }
    if (match[0].toLowerCase().startsWith('<br')) {
      runs.push({ text: '\n' });
      continue;
    }
    const tag = (match[1] ?? '').toLowerCase();
    const inner = decodeEntities(stripTags(match[3] ?? ''));
    if (tag === 'strong' || tag === 'b') runs.push({ text: inner, bold: true });
    else if (tag === 'em' || tag === 'i') runs.push({ text: inner, italic: true });
    else if (tag === 'u') runs.push({ text: inner, underline: true });
    else if (tag === 'a') {
      const href = /href="([^"]*)"/i.exec(match[2] ?? '')?.[1];
      runs.push({ text: inner, link: href });
    }
  }
  return runs.length > 0 ? runs : [{ text: decodeEntities(stripTags(html)) }];
}

function paragraphHtml(p: Paragraph): string {
  const tag =
    p.styleId === 'Heading1' ? 'h1' : p.styleId === 'Heading2' ? 'h2' : p.styleId === 'Heading3' ? 'h3' : 'p';
  const style: string[] = [];
  if (p.align !== undefined) style.push(`text-align:${p.align}`);
  const styleAttr = style.length > 0 ? ` style="${style.join(';')}"` : '';
  const content = p.runs.map(runHtml).join('');
  if (p.list?.type === 'bullet') return `<ul><li>${content}</li></ul>`;
  if (p.list?.type === 'number') return `<ol><li>${content}</li></ol>`;
  return `<${tag}${styleAttr}>${content}</${tag}>`;
}

function runHtml(run: Run): string {
  let t = escapeHtml(run.text);
  if (run.bold === true) t = `<strong>${t}</strong>`;
  if (run.italic === true) t = `<em>${t}</em>`;
  if (run.underline === true) t = `<u>${t}</u>`;
  if (run.link !== undefined) t = `<a href="${escapeAttr(run.link)}">${escapeHtml(run.text)}</a>`;
  return t;
}

function tableHtml(table: Table): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells.map((cell) => tableCellHtml(cell)).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table>${rows}</table>`;
}

function tableCellHtml(cell: TableCell): string {
  const paras = cell.blocks.filter((b): b is Paragraph => b.type === 'paragraph');
  if (paras.length === 0) return '<td></td>';
  const inner = paras
    .map((p) => {
      const content = p.runs.map(runHtml).join('');
      return `<p>${content}</p>`;
    })
    .join('');
  return `<td>${inner}</td>`;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, '');
}

function decodeEntities(value: string): string {
  return value
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}
