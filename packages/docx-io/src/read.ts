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
  type HeaderFooter,
  type Paragraph,
  type Run,
  type StyleDefinition,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';

import { encodeBase64 } from './base64.js';
import {
  detectDrawingKind,
  parseBlipRid,
  parseExtent,
  parseShapeType,
  parseWrapMode,
} from './drawing.js';
import { emptyReport, mark, type CompatibilityReport } from './report.js';
import { attr, childElements, collectText, firstChildInner } from './xml.js';
import { readText, unzip, type ZipEntries } from './zip.js';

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

  const rels = parseRels(readText(entries, 'word/_rels/document.xml.rels'));
  const bodyInner = firstChildInner(documentXml, 'body') ?? documentXml;
  const media: DocumentModel['media'] = [];
  const body = parseBody(bodyInner, report, entries, rels, media);
  const styles = parseStyles(readText(entries, 'word/styles.xml'), report);
  const meta = parseCore(readText(entries, 'docProps/core.xml'));
  const pageSetup = parseSectPr(bodyInner) ?? cloneJson(DEFAULT_PAGE_SETUP);
  const sectionExtras = parseSectionHeaders(bodyInner, entries, rels, report);

  const footnotes = parseNotes(readText(entries, 'word/footnotes.xml'), 'footnote', report);
  const endnotes = parseNotes(readText(entries, 'word/endnotes.xml'), 'endnote', report);
  const comments = parseComments(readText(entries, 'word/comments.xml'), report);

  mark(report, 'preserved', 'paragraphs');
  mark(report, 'preserved', 'runs');
  mark(report, 'preserved', 'pageSetup');

  const document: DocumentModel = {
    meta,
    styles: styles.length > 0 ? styles : cloneJson(BUILTIN_STYLES),
    body: body.length > 0 ? body : createEmptyDocument().body,
    sections: [{ pageSetup, ...sectionExtras }],
    footnotes,
    endnotes,
    comments,
    revisions: [],
    media,
    indexMarks: [],
  };

  return { document, report };
}

function parseRels(xml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (xml === undefined) return map;
  for (const rel of childElements(xml, 'Relationship')) {
    const id = attr(rel, 'Id');
    const target = attr(rel, 'Target');
    if (id !== undefined && target !== undefined) map.set(id, target);
  }
  return map;
}

function parseBody(
  bodyXml: string,
  report: CompatibilityReport,
  entries: ZipEntries,
  rels: Map<string, string>,
  media: DocumentModel['media'],
): Block[] {
  const blocks: Block[] = [];
  const siblings = splitTopLevel(bodyXml, ['p', 'tbl']);
  for (const sibling of siblings) {
    if (sibling.tag === 'tbl') {
      blocks.push(parseTable(sibling.xml, report));
      mark(report, 'preserved', 'tables');
    } else if (sibling.tag === 'p') {
      if (/<w:br[^>]*w:type="page"/.test(sibling.xml)) {
        blocks.push({ type: 'pageBreak' });
        continue;
      }
      if (/w:fldChar|w:instrText/.test(sibling.xml)) {
        const instr = /instrText[^>]*>([^<]*)</.exec(sibling.xml)?.[1]?.trim() ?? '';
        if (/^TOC\b/i.test(instr)) {
          mark(report, 'preserved', 'toc');
          mark(report, 'preserved', 'fields');
          blocks.push({
            type: 'toc',
            maxLevel: 3,
            field: { instruction: instr, result: collectText(sibling.xml) },
          });
          continue;
        }
        if (/^INDEX\b/i.test(instr)) {
          mark(report, 'preserved', 'fields');
          blocks.push({
            type: 'index',
            field: { instruction: instr, result: collectText(sibling.xml) },
          });
          continue;
        }
        if (/^REF\b/i.test(instr)) {
          mark(report, 'preserved', 'fields');
          const target = instr.replace(/^REF\s+/i, '').split(/\s+/)[0] ?? '';
          blocks.push({
            type: 'crossRef',
            target,
            kind: 'bookmark',
            display: 'text',
            result: collectText(sibling.xml),
          });
          continue;
        }
      }
      if (/<(?:w:)?drawing\b/.test(sibling.xml)) {
        const drawing = childElements(sibling.xml, 'drawing')[0] ?? sibling.xml;
        const kind = detectDrawingKind(drawing);
        const extent = parseExtent(drawing);
        const wrap = parseWrapMode(drawing);
        if (kind === 'image') {
          const rid = parseBlipRid(drawing);
          const target = rid !== undefined ? rels.get(rid) : undefined;
          let mediaId = `img${String(media.length + 1)}`;
          if (target !== undefined) {
            const path = target.startsWith('/')
              ? target.slice(1)
              : `word/${target.replace(/^\.\//, '')}`;
            const normalized = path.includes('word/') ? path : `word/${path}`;
            const data = entries[normalized] ?? entries[path];
            if (data !== undefined) {
              const ext = normalized.split('.').pop() ?? 'png';
              media.push({
                id: mediaId,
                contentType: ext === 'jpeg' || ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
                dataBase64: encodeBase64(data),
                extension: ext,
              });
              mark(report, 'preserved', 'images');
            } else {
              mark(report, 'degraded', 'images');
            }
          } else {
            mark(report, 'degraded', 'images');
          }
          blocks.push({
            type: 'image',
            mediaId,
            alt: attr(drawing, 'descr') ?? attr(drawing, 'name'),
            geometry: {
              widthEmu: extent.widthEmu,
              heightEmu: extent.heightEmu,
              wrap,
              name: attr(drawing, 'name'),
              description: attr(drawing, 'descr'),
            },
          });
          continue;
        }
        if (kind === 'textBox') {
          mark(report, 'preserved', 'images');
          const txbx = firstChildInner(drawing, 'txbxContent') ?? '';
          const inner = parseBody(txbx, report, entries, rels, media);
          blocks.push({
            type: 'textBox',
            geometry: {
              widthEmu: extent.widthEmu,
              heightEmu: extent.heightEmu,
              wrap,
              name: 'TextBox',
            },
            blocks: inner.length > 0 ? inner : [{ type: 'paragraph', runs: [{ text: '' }] }],
          });
          continue;
        }
        mark(report, 'preserved', 'images');
        blocks.push({
          type: 'shape',
          shapeType: parseShapeType(drawing),
          geometry: {
            widthEmu: extent.widthEmu,
            heightEmu: extent.heightEmu,
            wrap,
            name: 'Shape',
          },
        });
        continue;
      }
      blocks.push(parseParagraph(sibling.xml, report));
    }
  }
  return blocks;
}

function parseSectionHeaders(
  bodyXml: string,
  entries: ZipEntries,
  rels: Map<string, string>,
  report: CompatibilityReport,
): Partial<DocumentModel['sections'][0]> {
  const sect = childElements(bodyXml, 'sectPr')[0];
  if (sect === undefined) return {};
  const out: Partial<DocumentModel['sections'][0]> = {};
  const titlePg = /<(?:w:)?titlePg\b/.test(sect);
  if (titlePg) out.titlePage = true;

  for (const ref of childElements(sect, 'headerReference')) {
    const type = attr(ref, 'type') ?? 'default';
    const rid = attr(ref, 'id');
    if (rid === undefined) continue;
    const target = rels.get(rid);
    if (target === undefined) continue;
    const path = `word/${target.replace(/^\.\//, '')}`;
    const xml = readText(entries, path);
    if (xml === undefined) continue;
    const hf = parseHeaderFooter(xml, report, entries, rels);
    if (type === 'first') out.headerFirst = hf;
    else if (type === 'even') {
      out.headerEven = hf;
      out.differentOddEven = true;
    } else out.header = hf;
    mark(report, 'preserved', 'headersFooters');
  }
  for (const ref of childElements(sect, 'footerReference')) {
    const type = attr(ref, 'type') ?? 'default';
    const rid = attr(ref, 'id');
    if (rid === undefined) continue;
    const target = rels.get(rid);
    if (target === undefined) continue;
    const path = `word/${target.replace(/^\.\//, '')}`;
    const xml = readText(entries, path);
    if (xml === undefined) continue;
    const hf = parseHeaderFooter(xml, report, entries, rels);
    if (type === 'first') out.footerFirst = hf;
    else if (type === 'even') {
      out.footerEven = hf;
      out.differentOddEven = true;
    } else out.footer = hf;
    mark(report, 'preserved', 'headersFooters');
  }
  return out;
}

function parseHeaderFooter(
  xml: string,
  report: CompatibilityReport,
  entries: ZipEntries,
  rels: Map<string, string>,
): HeaderFooter {
  const inner = firstChildInner(xml, 'hdr') ?? firstChildInner(xml, 'ftr') ?? xml;
  const media: DocumentModel['media'] = [];
  const blocks = parseBody(inner, report, entries, rels, media);
  return { blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', runs: [{ text: '' }] }] };
}

function parseNotes(
  xml: string | undefined,
  tag: 'footnote' | 'endnote',
  report: CompatibilityReport,
): DocumentModel['footnotes'] {
  if (xml === undefined) return [];
  const notes: DocumentModel['footnotes'] = [];
  for (const noteXml of childElements(xml, tag)) {
    const type = attr(noteXml, 'type');
    if (type === 'separator' || type === 'continuationSeparator') continue;
    const id = attr(noteXml, 'id') ?? String(notes.length + 1);
    const paras = childElements(noteXml, 'p').map((p) => parseParagraph(p, emptyReport()));
    notes.push({
      id: tag === 'footnote' ? `fn${id}` : `en${id}`,
      blocks: paras.length > 0 ? paras : [{ type: 'paragraph', runs: [{ text: '' }] }],
    });
  }
  if (notes.length > 0) mark(report, 'preserved', tag === 'footnote' ? 'footnotes' : 'endnotes');
  return notes;
}

function parseComments(
  xml: string | undefined,
  report: CompatibilityReport,
): DocumentModel['comments'] {
  if (xml === undefined) return [];
  const comments: DocumentModel['comments'] = [];
  for (const cXml of childElements(xml, 'comment')) {
    const id = attr(cXml, 'id') ?? String(comments.length);
    const author = attr(cXml, 'author') ?? 'Unknown';
    const dateIso = attr(cXml, 'date') ?? new Date().toISOString();
    const paras = childElements(cXml, 'p').map((p) => parseParagraph(p, emptyReport()));
    comments.push({
      id: `c${id}`,
      author,
      dateIso,
      blocks: paras.length > 0 ? paras : [{ type: 'paragraph', runs: [{ text: '' }] }],
      startBlock: 0,
      endBlock: 0,
    });
  }
  if (comments.length > 0) mark(report, 'preserved', 'comments');
  return comments;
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

  const bookmark = attr(childElements(pXml, 'bookmarkStart')[0] ?? '', 'name');
  const runs = parseRuns(pXml, report);
  return {
    type: 'paragraph',
    styleId,
    align,
    indent,
    spacing,
    list,
    bookmark,
    runs: runs.length > 0 ? runs : [{ text: collectText(pXml) }],
  };
}

function parseRuns(pXml: string, report: CompatibilityReport): Run[] {
  const runs: Run[] = [];
  for (const rXml of childElements(pXml, 'r')) {
    if (/<(?:w:)?fldChar\b/.test(rXml) || /<(?:w:)?instrText\b/.test(rXml)) continue;
    if (/<(?:w:)?drawing\b/.test(rXml)) {
      mark(report, 'preserved', 'images');
      continue;
    }
    const rPr = firstChildInner(rXml, 'rPr') ?? '';
    const bold = /<(?:w:)?b\b/.test(rPr) && !/<(?:w:)?b\b[^>]*w:val="0"/.test(rPr);
    const italic = /<(?:w:)?i\b/.test(rPr) && !/<(?:w:)?i\b[^>]*w:val="0"/.test(rPr);
    const underline = /<(?:w:)?u\b/.test(rPr);
    const font = attr(childElements(rPr, 'rFonts')[0] ?? '', 'ascii');
    const sz = numAttr(childElements(rPr, 'sz')[0] ?? '', 'val');
    const color = attr(childElements(rPr, 'color')[0] ?? '', 'val');
    const text = collectText(rXml);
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
      const paras = childElements(inner, 'p').map((p) => parseParagraph(p, emptyReport()));
      cells.push({
        blocks: paras.length > 0 ? paras : [{ type: 'paragraph', runs: [{ text: '' }] }],
      });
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
  const cols = childElements(sect, 'cols')[0];
  const columns =
    cols === undefined
      ? undefined
      : {
          count: numAttr(cols, 'num') ?? 1,
          spaceTwips: numAttr(cols, 'space'),
          equalWidth: attr(cols, 'equalWidth') !== '0',
        };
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
    columns,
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
