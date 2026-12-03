/**
 * HTML subset: paragraphs, headings, bold/italic/underline, grouped lists,
 * sanitized links, and tables. Scripts, event handlers, and unsafe URI schemes
 * are stripped on read and never emitted on write.
 */

import {
  createEmptyDocument,
  resolveOutlineLevel,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';

function stripControlAndWhitespace(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) continue;
    out += s[i];
  }
  return out;
}

function sanitizeHref(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  // Strip control characters and whitespace when checking protocol scheme.
  const normalized = stripControlAndWhitespace(trimmed).toLowerCase();
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  ) {
    return undefined;
  }
  return trimmed;
}

export function readHtml(html: string, title = 'Untitled'): DocumentModel {
  const cleaned = html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  const doc = createEmptyDocument(title);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title\s*>/i.exec(cleaned);
  if (titleMatch?.[1]) doc.meta.title = decodeEntities(stripTags(titleMatch[1])).trim();

  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body\s*>/i.exec(cleaned);
  const bodyHtml = bodyMatch?.[1] ?? cleaned;
  const body = parseBlocks(bodyHtml);
  return { ...doc, body: body.length > 0 ? body : doc.body };
}

export function writeHtml(doc: DocumentModel): string {
  const parts: string[] = [];
  let i = 0;
  while (i < doc.body.length) {
    const block = doc.body[i]!;
    if (block.type === 'paragraph' && block.list !== undefined) {
      const listType = block.list.type;
      const listTag = listType === 'bullet' ? 'ul' : 'ol';
      const items: string[] = [];
      while (i < doc.body.length) {
        const cur = doc.body[i];
        if (cur?.type !== 'paragraph' || cur.list?.type !== listType) break;
        items.push(`<li>${cur.runs.map(runHtml).join('')}</li>`);
        i += 1;
      }
      parts.push(`<${listTag}>${items.join('')}</${listTag}>`);
      continue;
    }
    parts.push(blockToHtml(block, doc));
    i += 1;
  }
  const title = escapeHtml(doc.meta.title ?? 'Untitled');
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${title}</title></head>` +
    `<body>${parts.filter((p) => p.length > 0).join('\n')}</body></html>`
  );
}

function blockToHtml(block: Block, doc: DocumentModel): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphHtml(block, doc);
    case 'table':
      return tableHtml(block, doc);
    case 'pageBreak':
      return '<hr data-page-break="true"/>';
    case 'sectionBreak':
      return '<hr data-section-break="true"/>';
    case 'image':
      return `<p><img alt="${escapeAttr(block.alt ?? '')}" data-media="${escapeAttr(block.mediaId)}"/></p>`;
    case 'toc':
      return '<nav data-toc="true">Table of contents</nav>';
    case 'index':
      return '<section data-index="true">Index</section>';
    case 'crossRef':
      return `<p><span data-xref="${escapeAttr(block.target)}">${escapeHtml(block.result ?? block.target)}</span></p>`;
    case 'formField':
      return `<p><span data-form="${escapeAttr(block.name)}">${escapeHtml(String(block.value ?? ''))}</span></p>`;
    case 'equation':
      return `<p data-equation="true">${escapeHtml(block.linear)}</p>`;
    case 'chart':
      return `<figure data-chart="${escapeAttr(block.chartType)}"><figcaption>${escapeHtml(block.title ?? block.chartType)}</figcaption></figure>`;
    case 'shape':
      return `<div data-shape="${escapeAttr(block.shapeType)}"></div>`;
    case 'textBox':
      return `<aside data-textbox="true">${block.blocks.map((b) => blockToHtml(b, doc)).join('')}</aside>`;
  }
}

function findMatchingTagEnd(
  html: string,
  tag: string,
  from: number,
): { contentEnd: number; afterClose: number } {
  const re = new RegExp(`<(\\/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[1] === '/') {
      depth -= 1;
      if (depth === 0) return { contentEnd: m.index, afterClose: m.index + m[0].length };
    } else if (!m[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return { contentEnd: html.length, afterClose: html.length };
}

function parseBlocks(html: string): DocumentModel['body'] {
  const blocks: DocumentModel['body'] = [];
  const openRe = /<(h[1-6]|p|ul|ol|table|hr)(\s[^>]*)?\/?>/gi;
  let pos = 0;
  let matched = false;
  while (pos < html.length) {
    openRe.lastIndex = pos;
    const match = openRe.exec(html);
    if (match === null) break;
    matched = true;
    const tag = match[1]!.toLowerCase();
    const afterOpen = match.index + match[0].length;
    if (tag === 'hr') {
      blocks.push({ type: 'pageBreak' });
      pos = afterOpen;
      continue;
    }
    const end = findMatchingTagEnd(html, tag, afterOpen);
    const inner = html.slice(afterOpen, end.contentEnd);
    pos = end.afterClose;

    if (tag.startsWith('h')) {
      const level = Math.min(3, Math.max(1, Number.parseInt(tag.slice(1), 10) || 1));
      blocks.push({
        type: 'paragraph',
        styleId: level === 1 ? 'Heading1' : level === 2 ? 'Heading2' : 'Heading3',
        runs: htmlToRuns(inner),
      });
    } else if (tag === 'p') {
      blocks.push({ type: 'paragraph', styleId: 'Normal', runs: htmlToRuns(inner) });
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi)];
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
  let pos = 0;
  const trRe = /<tr\b[^>]*>/gi;
  while (pos < inner.length) {
    trRe.lastIndex = pos;
    const rm = trRe.exec(inner);
    if (rm === null) break;
    const trEnd = findMatchingTagEnd(inner, 'tr', rm.index + rm[0].length);
    const rowHtml = inner.slice(rm.index + rm[0].length, trEnd.contentEnd);
    pos = trEnd.afterClose;

    const cells: TableCell[] = [];
    let cpos = 0;
    const cellRe = /<(t[hd])(\s[^>]*)?>/gi;
    while (cpos < rowHtml.length) {
      cellRe.lastIndex = cpos;
      const cm = cellRe.exec(rowHtml);
      if (cm === null) break;
      const cTag = cm[1]!.toLowerCase();
      const cAttrs = cm[2] ?? '';
      const spanMatch = /colspan\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))/i.exec(cAttrs);
      const colSpan = Number.parseInt(spanMatch?.[1] ?? spanMatch?.[2] ?? spanMatch?.[3] ?? '1', 10);
      const cEnd = findMatchingTagEnd(rowHtml, cTag, cm.index + cm[0].length);
      const cellInner = rowHtml.slice(cm.index + cm[0].length, cEnd.contentEnd);
      cpos = cEnd.afterClose;

      const parsed = /<(?:p|table|ul|ol|h[1-6])\b/i.test(cellInner)
        ? parseBlocks(cellInner)
        : [{ type: 'paragraph' as const, runs: htmlToRuns(cellInner) }];
      cells.push({
        blocks: parsed.length > 0 ? parsed : [{ type: 'paragraph', runs: [{ text: '' }] }],
        colSpan: colSpan > 1 ? colSpan : undefined,
      });
    }
    rows.push({ cells });
  }
  return { type: 'table', rows };
}

function htmlToRuns(html: string): Run[] {
  const runs: Run[] = [];
  const tokenRe = /<(strong|b|em|i|u|a)(\s[^>]*)?>([\s\S]*?)<\/\1\s*>|<br\s*\/?>|([^<]+)/gi;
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
    const innerRaw = match[3] ?? '';
    const inner = decodeEntities(stripTags(innerRaw));
    if (tag === 'strong' || tag === 'b') runs.push({ text: inner, bold: true });
    else if (tag === 'em' || tag === 'i') runs.push({ text: inner, italic: true });
    else if (tag === 'u') runs.push({ text: inner, underline: true });
    else if (tag === 'a') {
      const attrStr = match[2] ?? '';
      const rawHref =
        /href\s*=\s*"([^"]*)"/i.exec(attrStr)?.[1] ??
        /href\s*=\s*'([^']*)'/i.exec(attrStr)?.[1];
      const href = sanitizeHref(rawHref !== undefined ? decodeEntities(rawHref) : undefined);
      const subRuns = htmlToRuns(innerRaw);
      for (const sr of subRuns) {
        runs.push({ ...sr, link: href });
      }
    }
  }
  return runs.length > 0 ? runs : [{ text: decodeEntities(stripTags(html)) }];
}

function paragraphHtml(p: Paragraph, doc: DocumentModel): string {
  const level = resolveOutlineLevel(doc, p.styleId);
  const tag = level >= 1 && level <= 6 ? `h${String(level)}` : 'p';
  const style: string[] = [];
  if (p.align !== undefined) style.push(`text-align:${p.align}`);
  const styleAttr = style.length > 0 ? ` style="${style.join(';')}"` : '';
  const content = p.runs.map(runHtml).join('');
  return `<${tag}${styleAttr}>${content}</${tag}>`;
}

function runHtml(run: Run): string {
  let t = escapeHtml(run.text);
  if (run.bold === true) t = `<strong>${t}</strong>`;
  if (run.italic === true) t = `<em>${t}</em>`;
  if (run.underline === true) t = `<u>${t}</u>`;
  if (run.link !== undefined) {
    const safe = sanitizeHref(run.link);
    if (safe !== undefined) {
      t = `<a href="${escapeAttr(safe)}">${t}</a>`;
    }
  }
  return t;
}

function tableHtml(table: Table, doc: DocumentModel): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells.map((cell) => tableCellHtml(cell, doc)).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table>${rows}</table>`;
}

function tableCellHtml(cell: TableCell, doc: DocumentModel): string {
  const spanAttr =
    cell.colSpan !== undefined && cell.colSpan > 1 ? ` colspan="${String(cell.colSpan)}"` : '';
  if (cell.blocks.length === 0) return `<td${spanAttr}></td>`;
  const inner = cell.blocks.map((b) => blockToHtml(b, doc)).join('');
  return `<td${spanAttr}>${inner}</td>`;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, '');
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}
