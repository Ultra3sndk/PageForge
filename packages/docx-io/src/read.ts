/**
 * Reads a .docx package into a DocumentModel + CompatibilityReport.
 */

import {
  BUILTIN_STYLES,
  DEFAULT_PAGE_SETUP,
  createEmptyDocument,
  type Align,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Run,
  type StyleDefinition,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';

import { emptyReport, mark, type CompatibilityReport } from './report.js';
import { attr, childElements, collectText, firstChildInner } from './xml.js';
import { readText, unzip } from './zip.js';

export interface ReadResult {
  document: DocumentModel;
  report: CompatibilityReport;
}

/** Parses OOXML bytes into a document model. */
export function readDocument(bytes: Uint8Array): ReadResult {
  const report = emptyReport();
  const entries = unzip(bytes);
  report.parts.push(...Object.keys(entries).sort());

  if (Object.keys(entries).some((p) => p.toLowerCase().includes('vbaproject'))) {
    mark(report, 'dropped', 'macros');
  }

  const documentXml = readText(entries, 'word/document.xml');
  if (documentXml === undefined) {
    mark(report, 'dropped', 'otherParts');
    return { document: createEmptyDocument(), report };
  }

  const bodyInner = firstChildInner(documentXml, 'body') ?? documentXml;
  const body = parseBody(bodyInner, report);
  const styles = parseStyles(readText(entries, 'word/styles.xml'), report);
  const meta = parseCore(readText(entries, 'docProps/core.xml'));
  const pageSetup = parseSectPr(bodyInner) ?? cloneJson(DEFAULT_PAGE_SETUP);

  mark(report, 'preserved', 'paragraphs');
  mark(report, 'preserved', 'runs');
  mark(report, 'preserved', 'pageSetup');

  if (entries['word/header1.xml'] !== undefined || entries['word/footer1.xml'] !== undefined) {
    mark(report, 'degraded', 'headersFooters');
  }
  if (entries['word/footnotes.xml'] !== undefined) mark(report, 'degraded', 'footnotes');
  if (entries['word/comments.xml'] !== undefined) mark(report, 'degraded', 'comments');

  const document: DocumentModel = {
    meta,
    styles: styles.length > 0 ? styles : cloneJson(BUILTIN_STYLES),
    body: body.length > 0 ? body : createEmptyDocument().body,
    sections: [{ pageSetup }],
    footnotes: [],
    comments: [],
    revisions: [],
    media: [],
  };

  return { document, report };
}

function parseBody(bodyXml: string, report: CompatibilityReport): Block[] {
  const blocks: Block[] = [];
  const siblings = splitTopLevel(bodyXml, ['p', 'tbl']);
  for (const sibling of siblings) {
    if (sibling.tag === 'tbl') {
      blocks.push(parseTable(sibling.xml, report));
      mark(report, 'preserved', 'tables');
    } else if (sibling.tag === 'p') {
      const paragraph = parseParagraph(sibling.xml, report);
      if (paragraph.runs.some((r) => r.text.includes('\u000c')) || /w:type="page"/.test(sibling.xml)) {
        if (/<w:br[^>]*w:type="page"/.test(sibling.xml)) {
          blocks.push({ type: 'pageBreak' });
          continue;
        }
      }
      blocks.push(paragraph);
    }
  }
  return blocks;
}

function splitTopLevel(
  xml: string,
  tags: string[],
): Array<{ tag: string; xml: string }> {
  const out: Array<{ tag: string; xml: string }> = [];
  const open = new RegExp(`<(?:w:)?(${tags.join('|')})\\b([^>]*)>`, 'g');
  let match: RegExpExecArray | null;
  while ((match = open.exec(xml)) !== null) {
    const tag = match[1] ?? 'p';
    const start = match.index;
    if (match[0].endsWith('/>') || (match[2] ?? '').includes('/')) {
      out.push({ tag, xml: match[0] });
      continue;
    }
    let depth = 1;
    let end = -1;
    let closeMatch: RegExpExecArray | null;
    const finder = new RegExp(`</?(?:w:)?${tag}\\b[^>]*>`, 'g');
    finder.lastIndex = open.lastIndex;
    while ((closeMatch = finder.exec(xml)) !== null) {
      if (closeMatch[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) {
          end = closeMatch.index + closeMatch[0].length;
          break;
        }
      } else if (!closeMatch[0].endsWith('/>')) {
        depth += 1;
      }
    }
    if (end < 0) {
      out.push({ tag, xml: match[0] });
      continue;
    }
    out.push({ tag, xml: xml.slice(start, end) });
    open.lastIndex = end;
  }
  return out;
}

function parseParagraph(pXml: string, report: CompatibilityReport): Paragraph {
  const pPr = firstChildInner(pXml, 'pPr') ?? '';
  const styleId = attr(childElements(pPr, 'pStyle')[0] ?? '', 'val');
  const jc = attr(childElements(pPr, 'jc')[0] ?? '', 'val');
  const align = jcToAlign(jc);
  if (align !== undefined) mark(report, 'preserved', 'alignment');
  if (styleId !== undefined) mark(report, 'preserved', 'styles');

  const numPr = firstChildInner(pPr, 'numPr');
  let list: Paragraph['list'];
  if (numPr !== undefined) {
    const level = Number.parseInt(attr(childElements(numPr, 'ilvl')[0] ?? '', 'val') ?? '0', 10);
    const numId = attr(childElements(numPr, 'numId')[0] ?? '', 'val') ?? '1';
    list = { type: numId === '1' ? 'bullet' : 'number', level: Number.isFinite(level) ? level : 0 };
    mark(report, 'preserved', 'lists');
  }

  const indEl = childElements(pPr, 'ind')[0];
  const indent =
    indEl === undefined
      ? undefined
      : {
          left: numAttr(indEl, 'left'),
          right: numAttr(indEl, 'right'),
          firstLine: numAttr(indEl, 'firstLine'),
        };

  const spEl = childElements(pPr, 'spacing')[0];
  const spacing =
    spEl === undefined
      ? undefined
      : {
          before: numAttr(spEl, 'before'),
          after: numAttr(spEl, 'after'),
          line: numAttr(spEl, 'line'),
          lineRule: attr(spEl, 'lineRule') as 'auto' | 'exact' | 'atLeast' | undefined,
        };

  const runs = parseRuns(pXml, report);
  return {
    type: 'paragraph',
    styleId,
    align,
    indent,
    spacing,
    list,
    runs: runs.length > 0 ? runs : [{ text: collectText(pXml) }],
  };
}

function parseRuns(pXml: string, report: CompatibilityReport): Run[] {
  const runs: Run[] = [];
  for (const rXml of childElements(pXml, 'r')) {
    const rPr = firstChildInner(rXml, 'rPr') ?? '';
    const bold = /<(?:w:)?b\b/.test(rPr) && !/<(?:w:)?b\b[^>]*w:val="0"/.test(rPr);
    const italic = /<(?:w:)?i\b/.test(rPr) && !/<(?:w:)?i\b[^>]*w:val="0"/.test(rPr);
    const underline = /<(?:w:)?u\b/.test(rPr);
    const font = attr(childElements(rPr, 'rFonts')[0] ?? '', 'ascii');
    const sz = numAttr(childElements(rPr, 'sz')[0] ?? '', 'val');
    const color = attr(childElements(rPr, 'color')[0] ?? '', 'val');
    const text = collectText(rXml);
    if (/<(?:w:)?drawing\b/.test(rXml)) mark(report, 'degraded', 'images');
    runs.push({
      text,
      bold: bold || undefined,
      italic: italic || undefined,
      underline: underline || undefined,
      font,
      sizePt: sz !== undefined ? sz / 2 : undefined,
      color: color === 'auto' ? undefined : color,
    });
  }
  // Hyperlinks wrap runs.
  for (const hyper of childElements(pXml, 'hyperlink')) {
    mark(report, 'preserved', 'hyperlinks');
    const innerRuns = parseRuns(hyper, report);
    for (const run of innerRuns) runs.push({ ...run, link: attr(hyper, 'anchor') ?? '#' });
  }
  return runs;
}

function parseTable(tblXml: string, _report: CompatibilityReport): Table {
  const rows: TableRow[] = [];
  for (const trXml of childElements(tblXml, 'tr')) {
    const cells: TableCell[] = [];
    for (const tcXml of childElements(trXml, 'tc')) {
      const inner = firstChildInner(tcXml, 'tc') ?? tcXml;
      // paragraphs inside cell
      const paras = childElements(inner, 'p').map((p) => parseParagraph(p, emptyReport()));
      cells.push({ blocks: paras.length > 0 ? paras : [{ type: 'paragraph', runs: [{ text: '' }] }] });
    }
    rows.push({ cells });
  }
  return { type: 'table', rows };
}

function parseStyles(xml: string | undefined, report: CompatibilityReport): StyleDefinition[] {
  if (xml === undefined) return cloneJson(BUILTIN_STYLES);
  const styles: StyleDefinition[] = [];
  for (const styleXml of childElements(xml, 'style')) {
    if (attr(styleXml, 'type') !== undefined && attr(styleXml, 'type') !== 'paragraph') continue;
    const id = attr(styleXml, 'styleId');
    if (id === undefined) continue;
    const name = attr(childElements(styleXml, 'name')[0] ?? '', 'val') ?? id;
    const basedOn = attr(childElements(styleXml, 'basedOn')[0] ?? '', 'val');
    styles.push({ id, name, basedOn });
  }
  if (styles.length > 0) mark(report, 'preserved', 'styles');
  return styles.length > 0 ? styles : cloneJson(BUILTIN_STYLES);
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function parseCore(xml: string | undefined): DocumentModel['meta'] {
  if (xml === undefined) return {};
  const title = firstChildInner(xml, 'title') ?? undefined;
  const creator = firstChildInner(xml, 'creator') ?? undefined;
  return {
    title: title !== undefined ? stripTags(title) : undefined,
    author: creator !== undefined ? stripTags(creator) : undefined,
  };
}

function parseSectPr(bodyXml: string): DocumentModel['sections'][0]['pageSetup'] | undefined {
  const sect = childElements(bodyXml, 'sectPr')[0];
  if (sect === undefined) return undefined;
  const pgSz = childElements(sect, 'pgSz')[0];
  const pgMar = childElements(sect, 'pgMar')[0];
  const width = numAttr(pgSz ?? '', 'w') ?? DEFAULT_PAGE_SETUP.widthTwips;
  const height = numAttr(pgSz ?? '', 'h') ?? DEFAULT_PAGE_SETUP.heightTwips;
  const orient = attr(pgSz ?? '', 'orient') === 'landscape' ? 'landscape' : 'portrait';
  return {
    widthTwips: width,
    heightTwips: height,
    orientation: orient,
    margins: {
      top: numAttr(pgMar ?? '', 'top') ?? 1440,
      right: numAttr(pgMar ?? '', 'right') ?? 1440,
      bottom: numAttr(pgMar ?? '', 'bottom') ?? 1440,
      left: numAttr(pgMar ?? '', 'left') ?? 1440,
    },
  };
}

function jcToAlign(jc: string | undefined): Align | undefined {
  switch (jc) {
    case 'left':
    case 'start':
      return 'left';
    case 'center':
      return 'center';
    case 'right':
    case 'end':
      return 'right';
    case 'both':
    case 'justify':
      return 'justify';
    default:
      return undefined;
  }
}

function numAttr(el: string, name: string): number | undefined {
  const raw = attr(el, name);
  if (raw === undefined) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, '').trim();
}
