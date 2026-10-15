/**
 * Writes a DocumentModel to a .docx package (OOXML WordprocessingML + DrawingML).
 */

import {
  DEFAULT_PAGE_SETUP,
  type Align,
  type Block,
  type ChartBlock,
  type DocumentModel,
  type FieldCode,
  type FormFieldBlock,
  type HeaderFooter,
  type Paragraph,
  type Run,
  type Section,
  type Table,
  type TableCell,
} from '@pageforge/model';

import { decodeBase64 } from './base64.js';
import { linearToOmml } from '@pageforge/model';

import {
  chartDrawingXml,
  imageDrawingXml,
  minimalChartPartXml,
  resetDrawingIds,
  shapeDrawingXml,
  textBoxDrawingXml,
} from './drawing.js';
import { emptyReport, mark, type CompatibilityReport } from './report.js';
import { escapeXml } from './xml.js';
import { writeText, zip, type ZipEntries } from './zip.js';

export interface WriteResult {
  bytes: Uint8Array;
  report: CompatibilityReport;
}

interface WriteContext {
  report: CompatibilityReport;
  entries: ZipEntries;
  rels: Array<{ id: string; type: string; target: string; targetMode?: string }>;
  mediaIndex: number;
  headerIndex: number;
  footerIndex: number;
  contentTypes: string[];
  bookmarkId: number;
  /** bookmark name → id so bookmarkEnd reuses the start id. */
  bookmarkIdByName: Map<string, string>;
  hyperlinkRels: Map<string, string>;
  /** media id → package path under word/ (dedup on write). */
  mediaPathById: Map<string, string>;
  /** media id → relationship id for image blips (document part). */
  mediaRidById: Map<string, string>;
  chartIndex: number;
  doc: DocumentModel;
  /**
   * When writing a header/footer part, image relationships go here instead of
   * document.xml.rels (and a word/_rels/headerN.xml.rels file is written).
   */
  partRels?: Array<{ id: string; type: string; target: string; targetMode?: string }>;
  /** media id → rId within the current partRels (header/footer). */
  partMediaRidById?: Map<string, string>;
}

/** Serialises `doc` to OOXML WordprocessingML bytes. */
export function writeDocument(doc: DocumentModel): WriteResult {
  const report = emptyReport();
  const entries: ZipEntries = {};
  resetDrawingIds();

  const ctx: WriteContext = {
    report,
    entries,
    rels: [
      {
        id: 'rId1',
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
        target: 'styles.xml',
      },
    ],
    mediaIndex: 0,
    headerIndex: 0,
    footerIndex: 0,
    contentTypes: [
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`,
      `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`,
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`,
      `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>`,
    ],
    bookmarkId: 1,
    bookmarkIdByName: new Map(),
    hyperlinkRels: new Map(),
    mediaPathById: new Map(),
    mediaRidById: new Map(),
    chartIndex: 0,
    doc,
  };

  const mediaExt = new Set<string>();
  for (const media of doc.media) {
    const ext = media.extension ?? extensionFor(media.contentType);
    mediaExt.add(ext);
  }

  const opaqueByPath = new Map((doc.opaqueParts ?? []).map((p) => [p.path, p]));

  const hasOpaqueNumbering = opaqueByPath.has('word/numbering.xml');
  if (hasOpaqueNumbering || (doc.numberingInstances !== undefined && doc.numberingInstances.length > 0)) {
    if (!hasOpaqueNumbering) {
      writeText(entries, 'word/numbering.xml', numberingXml(doc));
    }
    ctx.contentTypes.push(
      `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
      'numbering.xml',
    );
    mark(report, 'preserved', 'lists');
  }

  writeText(entries, 'word/document.xml', documentXml(doc, ctx));
  if (!opaqueByPath.has('word/styles.xml')) {
    writeText(entries, 'word/styles.xml', stylesXml(doc));
  }
  writeText(entries, 'docProps/core.xml', coreXml(doc));
  writeText(entries, 'docProps/app.xml', appXml());

  // Word freezes if settings.xml declares footnotePr/endnotePr without the
  // corresponding part (separator ids -1/0). Emit those parts whenever the
  // opaque settings reference them, even if the document has no user notes.
  const settingsXmlText = opaqueSettingsText(opaqueByPath.get('word/settings.xml'));
  const settingsWantsFootnotes =
    settingsXmlText !== undefined && settingsXmlText.includes('footnotePr');
  const settingsWantsEndnotes =
    settingsXmlText !== undefined && settingsXmlText.includes('endnotePr');
  const writeFootnotes = doc.footnotes.length > 0 || settingsWantsFootnotes;
  const writeEndnotes = doc.endnotes.length > 0 || settingsWantsEndnotes;

  if (writeFootnotes) {
    writeText(entries, 'word/footnotes.xml', notesXml(doc.footnotes, 'footnote', ctx));
    ctx.contentTypes.push(
      `<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes',
      'footnotes.xml',
    );
    if (doc.footnotes.length > 0) mark(report, 'preserved', 'footnotes');
  }
  if (writeEndnotes) {
    writeText(entries, 'word/endnotes.xml', notesXml(doc.endnotes, 'endnote', ctx));
    ctx.contentTypes.push(
      `<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes',
      'endnotes.xml',
    );
    if (doc.endnotes.length > 0) mark(report, 'preserved', 'endnotes');
  }
  if (doc.comments.length > 0) {
    writeText(entries, 'word/comments.xml', commentsXml(doc, ctx));
    ctx.contentTypes.push(
      `<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments',
      'comments.xml',
    );
    mark(report, 'preserved', 'comments');
  }

  // Opaque parts (charts, themes, original styles/numbering/settings…)
  for (const part of doc.opaqueParts ?? []) {
    entries[part.path] = decodeBase64(part.dataBase64);
    if (part.path.startsWith('word/charts/')) {
      mark(report, 'preserved', 'embeddedObjects');
    }
    if (part.path === 'word/settings.xml') {
      ctx.contentTypes.push(
        `<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>`,
      );
      addRel(
        ctx,
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
        'settings.xml',
      );
    }
    if (part.path === 'word/fontTable.xml') {
      ctx.contentTypes.push(
        `<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>`,
      );
      addRel(
        ctx,
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable',
        'fontTable.xml',
      );
    }
    if (part.path === 'word/webSettings.xml') {
      ctx.contentTypes.push(
        `<Override PartName="/word/webSettings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.webSettings+xml"/>`,
      );
      addRel(
        ctx,
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/webSettings',
        'webSettings.xml',
      );
    }
    if (part.path === 'word/theme/theme1.xml') {
      ctx.contentTypes.push(
        `<Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>`,
      );
      addRel(
        ctx,
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
        'theme/theme1.xml',
      );
    }
  }

  writeText(entries, '[Content_Types].xml', contentTypesXml(ctx, mediaExt));
  writeText(entries, 'word/_rels/document.xml.rels', relsXml(ctx.rels));
  writeText(entries, '_rels/.rels', rootRelsXml());

  report.parts.push(
    '[Content_Types].xml',
    'word/document.xml',
    'word/styles.xml',
    'docProps/core.xml',
  );
  mark(report, 'preserved', 'paragraphs');
  mark(report, 'preserved', 'runs');
  mark(report, 'preserved', 'styles');
  mark(report, 'preserved', 'alignment');
  mark(report, 'dropped', 'macros');

  if (doc.body.some((b) => b.type === 'table')) mark(report, 'preserved', 'tables');
  if (doc.revisions.length > 0 || doc.trackChanges === true) {
    mark(report, 'preserved', 'trackedChanges');
  }

  return { bytes: zip(entries), report };
}

function addRel(
  ctx: WriteContext,
  type: string,
  target: string,
  targetMode?: string,
): string {
  const id = `rId${String(ctx.rels.length + 1)}`;
  ctx.rels.push({ id, type, target, targetMode });
  return id;
}

function extensionFor(contentType: string): string {
  if (contentType.includes('jpeg')) return 'jpeg';
  if (contentType.includes('gif')) return 'gif';
  if (contentType.includes('bmp')) return 'bmp';
  if (contentType.includes('webp')) return 'webp';
  return 'png';
}

function documentXml(doc: DocumentModel, ctx: WriteContext): string {
  const bodyParts: string[] = [];
  let sectionCursor = 0;

  for (const block of doc.body) {
    if (block.type === 'sectionBreak') {
      const section = doc.sections[block.sectionIndex] ?? doc.sections[sectionCursor];
      if (section !== undefined) {
        const sect = sectPrXml(section, ctx, doc);
        const prev = bodyParts.length > 0 ? bodyParts[bodyParts.length - 1] : undefined;
        if (prev !== undefined && prev.startsWith('<w:p>') && prev.endsWith('</w:p>')) {
          bodyParts[bodyParts.length - 1] = mergeSectPrIntoParagraph(prev, sect);
        } else {
          bodyParts.push(`<w:p><w:pPr>${sect}</w:pPr></w:p>`);
        }
        sectionCursor = block.sectionIndex + 1;
      }
      continue;
    }
    bodyParts.push(blockXml(block, ctx, doc));
  }

  const lastSection =
    doc.sections[doc.sections.length - 1] ?? { pageSetup: DEFAULT_PAGE_SETUP };
  bodyParts.push(sectPrXml(lastSection, ctx, doc));

  mark(ctx.report, 'preserved', 'pageSetup');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ` +
    `xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ` +
    `xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ` +
    `xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">` +
    `<w:body>${bodyParts.join('')}</w:body></w:document>`
  );
}

function blockXml(block: Block, ctx: WriteContext, doc: DocumentModel): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphXml(block, ctx, doc);
    case 'table':
      return tableXml(block, ctx, doc);
    case 'pageBreak':
      return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
    case 'sectionBreak':
      return '';
    case 'toc': {
      mark(ctx.report, 'preserved', 'toc');
      mark(ctx.report, 'preserved', 'fields');
      const result =
        block.field?.result ??
        block.entries?.map((e) => `${e.text}\t${String(e.page ?? '')}`).join('\n') ??
        '[Table of contents]';
      const tocField: FieldCode =
        block.field ?? { instruction: `TOC \\o "1-${String(block.maxLevel ?? 3)}" \\h \\z \\u` };
      return fieldParagraph(tocField, result);
    }
    case 'index': {
      mark(ctx.report, 'preserved', 'fields');
      const result =
        block.field?.result ??
        block.entries?.map((e) => `${e.term}\t${String(e.page ?? '')}`).join('\n') ??
        '[Index]';
      const indexField: FieldCode = block.field ?? { instruction: 'INDEX \\c "2"' };
      return fieldParagraph(indexField, result);
    }
    case 'crossRef': {
      mark(ctx.report, 'preserved', 'fields');
      const field: FieldCode =
        block.field ?? { instruction: `REF ${block.target} \\h` };
      return fieldParagraph(field, block.result ?? block.target);
    }
    case 'formField': {
      mark(ctx.report, 'preserved', 'fields');
      return formFieldXml(block);
    }
    case 'equation': {
      mark(ctx.report, 'preserved', 'fields');
      const omml =
        block.omml !== undefined && block.omml.includes('oMath')
          ? block.omml
          : linearToOmml(block.linear);
      return `<w:p>${omml}</w:p>`;
    }
    case 'chart': {
      mark(ctx.report, 'preserved', 'embeddedObjects');
      return chartParagraph(block, ctx);
    }
    case 'image':
      return imageParagraph(block, ctx, doc);
    case 'shape':
      return shapeParagraph(block, ctx);
    case 'textBox':
      return textBoxParagraph(block, ctx, doc);
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
}

function formFieldRunsXml(field: FormFieldBlock): string {
  if (field.kind === 'checkbox') {
    const checked = field.value === true ? '<w:checked w:val="1"/>' : '<w:checked w:val="0"/>';
    return (
      `<w:r><w:fldChar w:fldCharType="begin">` +
      `<w:ffData><w:name w:val="${escapeXml(field.name)}"/><w:enabled/><w:calcOnExit w:val="0"/>` +
      `<w:checkBox>${checked}<w:sizeAuto/></w:checkBox></w:ffData></w:fldChar></w:r>` +
      `<w:r><w:instrText xml:space="preserve"> FORMCHECKBOX </w:instrText></w:r>` +
      `<w:r><w:fldChar w:fldCharType="end"/></w:r>`
    );
  }
  const val = String(field.value ?? '');
  const instr = field.kind === 'dropdown' ? 'FORMDROPDOWN' : 'FORMTEXT';
  return (
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r><w:t>${escapeXml(val)}</w:t></w:r>` +
    `<w:r><w:fldChar w:fldCharType="end"/></w:r>`
  );
}

function formFieldXml(block: Extract<Block, { type: 'formField' }>): string {
  return `<w:p>${formFieldRunsXml(block)}</w:p>`;
}

function ensureChartPart(block: ChartBlock, ctx: WriteContext): string {
  ctx.chartIndex += 1;
  const partPath =
    block.chartPartPath !== undefined && block.chartPartPath.startsWith('word/')
      ? block.chartPartPath
      : `word/charts/chart${String(ctx.chartIndex)}.xml`;
  if (ctx.entries[partPath] === undefined) {
    if (block.chartPartBase64 !== undefined) {
      ctx.entries[partPath] = decodeBase64(block.chartPartBase64);
    } else {
      ctx.entries[partPath] = new TextEncoder().encode(
        minimalChartPartXml(block.title, block.categories, block.series, block.chartType),
      );
    }
  }
  const relTarget = partPath.replace(/^word\//, '');
  if (!ctx.contentTypes.some((c) => c.includes(partPath))) {
    ctx.contentTypes.push(
      `<Override PartName="/${partPath}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`,
    );
  }
  return addRel(
    ctx,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
    relTarget,
  );
}

function chartRunInner(block: ChartBlock, ctx: WriteContext): string {
  const chartRid = ensureChartPart(block, ctx);
  return `<w:r>${chartDrawingXml(block, chartRid)}</w:r>`;
}

function chartParagraph(block: ChartBlock, ctx: WriteContext): string {
  return `<w:p>${chartRunInner(block, ctx)}</w:p>`;
}

function fieldResultContentXml(result: string): string {
  const parts = result.split('\t');
  if (parts.length <= 1) {
    const space =
      result.startsWith(' ') || result.endsWith(' ') ? ' xml:space="preserve"' : '';
    return `<w:t${space}>${escapeXml(result)}</w:t>`;
  }
  const nodes: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) nodes.push('<w:tab/>');
    const chunk = parts[i] ?? '';
    if (chunk.length === 0) continue;
    const space = chunk.startsWith(' ') || chunk.endsWith(' ') ? ' xml:space="preserve"' : '';
    nodes.push(`<w:t${space}>${escapeXml(chunk)}</w:t>`);
  }
  return nodes.join('');
}

function fieldOpenXml(field: FieldCode, rPr: string): string {
  if (field.prefixXml !== undefined && field.prefixXml.length > 0) {
    return field.prefixXml;
  }
  return (
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${rPr}<w:instrText xml:space="preserve"> ${escapeXml(field.instruction)} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>`
  );
}

function fieldEndXml(field: FieldCode): string {
  if (field.suffixXml !== undefined && field.suffixXml.length > 0) {
    return field.suffixXml;
  }
  return `<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
}

function fieldParagraph(fieldOrInstr: FieldCode | string, result: string): string {
  const field: FieldCode =
    typeof fieldOrInstr === 'string' ? { instruction: fieldOrInstr } : fieldOrInstr;
  return (
    `<w:p>` +
    fieldOpenXml(field, '') +
    `<w:r>${fieldResultContentXml(result)}</w:r>` +
    fieldEndXml(field) +
    `</w:p>`
  );
}

function mergeSectPrIntoParagraph(paragraphXmlStr: string, sectPrInner: string): string {
  if (paragraphXmlStr.includes('<w:pPr>')) {
    return paragraphXmlStr.replace('<w:pPr>', `<w:pPr>${sectPrInner}`);
  }
  return paragraphXmlStr.replace('<w:p>', `<w:p><w:pPr>${sectPrInner}</w:pPr>`);
}

function imageParagraph(
  block: Extract<Block, { type: 'image' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  return `<w:p><w:r>${drawingForImage(block, ctx, doc)}</w:r></w:p>`;
}

function drawingForImage(
  block: Extract<Block, { type: 'image' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  const media = doc.media.find((m) => m.id === block.mediaId);
  if (media === undefined) {
    mark(ctx.report, 'degraded', 'images');
    return `<w:t>${escapeXml(`[image:${block.alt ?? block.mediaId}]`)}</w:t>`;
  }
  const ext = media.extension ?? extensionFor(media.contentType);
  let mediaPath = ctx.mediaPathById.get(block.mediaId);
  if (mediaPath === undefined) {
    ctx.mediaIndex += 1;
    mediaPath = `media/image${String(ctx.mediaIndex)}.${ext}`;
    ctx.mediaPathById.set(block.mediaId, mediaPath);
    ctx.entries[`word/${mediaPath}`] = decodeBase64(media.dataBase64);
  }
  const imageType =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
  let rid: string;
  if (ctx.partRels !== undefined) {
    const partMap = ctx.partMediaRidById ?? new Map<string, string>();
    ctx.partMediaRidById = partMap;
    const existing = partMap.get(block.mediaId);
    if (existing !== undefined) {
      rid = existing;
    } else {
      rid = `rId${String(ctx.partRels.length + 1)}`;
      ctx.partRels.push({ id: rid, type: imageType, target: mediaPath });
      partMap.set(block.mediaId, rid);
    }
  } else {
    const existing = ctx.mediaRidById.get(block.mediaId);
    if (existing !== undefined) {
      rid = existing;
    } else {
      rid = addRel(ctx, imageType, mediaPath);
      ctx.mediaRidById.set(block.mediaId, rid);
    }
  }
  mark(ctx.report, 'preserved', 'images');
  return imageDrawingXml(block, rid);
}

function shapeParagraph(block: Extract<Block, { type: 'shape' }>, ctx: WriteContext): string {
  mark(ctx.report, 'preserved', 'images');
  return `<w:p><w:r>${shapeDrawingXml(block, (p) => paragraphXml(p, ctx, ctx.doc))}</w:r></w:p>`;
}

function textBoxParagraph(
  block: Extract<Block, { type: 'textBox' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  mark(ctx.report, 'preserved', 'images');
  const inner = block.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
  return `<w:p><w:r>${textBoxDrawingXml(block, inner)}</w:r></w:p>`;
}

function paragraphXml(p: Paragraph, ctx: WriteContext, doc: DocumentModel): string {
  const pPr: string[] = [];
  if (p.styleId !== undefined) pPr.push(`<w:pStyle w:val="${escapeXml(p.styleId)}"/>`);
  if (p.align !== undefined) pPr.push(`<w:jc w:val="${alignVal(p.align)}"/>`);
  if (p.list !== undefined) {
    const numId = p.list.numId ?? (p.list.type === 'bullet' ? '1' : '2');
    pPr.push(
      `<w:numPr><w:ilvl w:val="${String(p.list.level)}"/><w:numId w:val="${escapeXml(numId)}"/></w:numPr>`,
    );
  }
  if (p.indent !== undefined) {
    const attrs: string[] = [];
    if (p.indent.left !== undefined) attrs.push(`w:left="${String(p.indent.left)}"`);
    if (p.indent.right !== undefined) attrs.push(`w:right="${String(p.indent.right)}"`);
    if (p.indent.firstLine !== undefined) attrs.push(`w:firstLine="${String(p.indent.firstLine)}"`);
    if (attrs.length > 0) pPr.push(`<w:ind ${attrs.join(' ')}/>`);
  }
  if (p.spacing !== undefined) {
    const attrs: string[] = [];
    if (p.spacing.before !== undefined) attrs.push(`w:before="${String(p.spacing.before)}"`);
    if (p.spacing.after !== undefined) attrs.push(`w:after="${String(p.spacing.after)}"`);
    if (p.spacing.line !== undefined) attrs.push(`w:line="${String(p.spacing.line)}"`);
    if (p.spacing.lineRule !== undefined) attrs.push(`w:lineRule="${p.spacing.lineRule}"`);
    if (attrs.length > 0) pPr.push(`<w:spacing ${attrs.join(' ')}/>`);
  }
  if (p.keepNext === true) pPr.push('<w:keepNext/>');
  if (p.keepLines === true) pPr.push('<w:keepLines/>');
  if (p.widowControl === false) pPr.push('<w:widowControl w:val="0"/>');
  else if (p.widowControl === true) pPr.push('<w:widowControl/>');
  if (p.pPrRPrXml !== undefined) {
    pPr.push(p.pPrRPrXml);
  } else if (p.paragraphMarkRevision?.rawXml !== undefined) {
    pPr.push(p.paragraphMarkRevision.rawXml);
    mark(ctx.report, 'preserved', 'trackedChanges');
  }
  if (p.pPrChangeXml !== undefined) {
    pPr.push(
      p.pPrChangeXml.startsWith('<w:pPrChange')
        ? p.pPrChangeXml
        : `<w:pPrChange>${p.pPrChangeXml}</w:pPrChange>`,
    );
  }
  if (p.sectionEndIndex !== undefined) {
    const section = doc.sections[p.sectionEndIndex];
    if (section !== undefined) {
      pPr.push(sectPrXml(section, ctx, doc));
    }
  }
  const pPrXml = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';

  if (p.bodyXml !== undefined) {
    mark(ctx.report, 'preserved', 'fields');
    let pPrOut = pPrXml;
    if (p.pPrRawXml !== undefined) {
      pPrOut = p.pPrRawXml;
      if (p.sectionEndIndex !== undefined && !pPrOut.includes('<w:sectPr')) {
        const section = doc.sections[p.sectionEndIndex];
        if (section !== undefined) {
          pPrOut = pPrOut.replace('</w:pPr>', `${sectPrXml(section, ctx, doc)}</w:pPr>`);
        }
      }
    }
    return `<w:p>${pPrOut}${p.bodyXml}</w:p>`;
  }

  const runs = paragraphRunsXml(p.runs, ctx, doc);
  const formField =
    p.formField !== undefined && p.runs.length > 0 ? formFieldRunsXml(p.formField) : '';
  return `<w:p>${pPrXml}${formField}${runs}</w:p>`;
}

/** Only runs marked as field result (read path) may continue inside fldChar…end. */
function isFieldResultContinuation(r: Run | undefined): boolean {
  if (r === undefined) return false;
  if (r.field !== undefined) return false;
  return r.fieldResult === true;
}

function runFormatKey(run: Run): string {
  return [
    run.bold === true ? 'b' : '',
    run.italic === true ? 'i' : '',
    run.underline === true ? 'u' : '',
    run.strike === true ? 's' : '',
    run.doubleStrike === true ? 'ds' : '',
    run.shading ?? '',
    run.caps === true ? 'c' : '',
    run.smallCaps === true ? 'sc' : '',
    run.vertAlign ?? '',
    run.highlight ?? '',
    run.font ?? '',
    run.sizePt !== undefined ? String(run.sizePt) : '',
    run.color ?? '',
    run.rPrChangeXml ?? '',
    run.link ?? '',
    run.revisionId ?? '',
  ].join('|');
}

function isMergeablePlainRun(run: Run | undefined): boolean {
  if (run === undefined) return false;
  if (run.drawing !== undefined || run.field !== undefined) return false;
  if (run.fieldResult === true) return false;
  if (run.noteRef !== undefined || run.commentRef !== undefined) return false;
  if (run.opaqueBlock === true) return false;
  // Never merge across fldChar / instrText / fldSimple raw fragments.
  if (run.rawXml !== undefined) return false;
  if (run.bookmarkStart !== undefined || run.bookmarkEnd !== undefined) return false;
  return true;
}

function textNodeXml(text: string, asDeleted: boolean): string {
  const space =
    text.startsWith(' ') || text.endsWith(' ') ? ' xml:space="preserve"' : '';
  const tag = asDeleted ? 'delText' : 't';
  return `<w:${tag}${space}>${escapeXml(text)}</w:${tag}>`;
}

function runIsDeleted(run: Run, insideDelete = false): boolean {
  return (
    insideDelete ||
    (run.revisionId !== undefined && run.revisionId.startsWith('del'))
  );
}

function runContentNodesXml(run: Run, insideDelete = false): string {
  const contentNodes: string[] = [];
  if (run.lastRenderedPageBreak === true) {
    contentNodes.push('<w:lastRenderedPageBreak/>');
  }
  if (run.tab === true) {
    contentNodes.push('<w:tab/>');
  }
  if (run.break !== undefined) {
    const brType =
      run.break === 'page' ? 'page' : run.break === 'column' ? 'column' : undefined;
    contentNodes.push(
      brType !== undefined ? `<w:br w:type="${brType}"/>` : '<w:br/>',
    );
  }
  if (run.text.length > 0) {
    contentNodes.push(textNodeXml(run.text, runIsDeleted(run, insideDelete)));
  }
  return contentNodes.join('');
}

/** Merge consecutive plain runs that share formatting into one w:r (avoids bold/rPrChange inflation). */
function mergedPlainRunsXml(runs: Run[], insideDelete = false): string {
  if (runs.length === 0) return '';
  const head = runs[0]!;
  const rPrXml = rPrXmlFromRun(head, insideDelete);
  const content = runs.map((run) => runContentNodesXml(run, insideDelete)).join('');
  if (content.length === 0 && rPrXml.length === 0) {
    return '<w:r/>';
  }
  return `<w:r>${rPrXml}${content}</w:r>`;
}

function takeMergeablePlainGroup(runs: Run[], start: number): { group: Run[]; next: number } {
  const first = runs[start];
  if (!isMergeablePlainRun(first) || first === undefined) {
    return { group: [], next: start };
  }
  const key = runFormatKey(first);
  const group: Run[] = [first];
  let i = start + 1;
  while (i < runs.length) {
    const r = runs[i];
    if (!isMergeablePlainRun(r) || r === undefined || runFormatKey(r) !== key) break;
    group.push(r);
    i++;
  }
  return { group, next: i };
}

/** Field + revision + plain runs — no hyperlink grouping (used inside w:hyperlink). */
function runsXmlInner(
  runs: Run[],
  ctx: WriteContext,
  doc: DocumentModel,
  insideDelete = false,
): string {
  const parts: string[] = [];
  let i = 0;
  while (i < runs.length) {
    const fieldRun = runs[i];
    if (fieldRun?.field !== undefined) {
      if (fieldRun.rawXml !== undefined && fieldRun.rawXml.includes('fldSimple')) {
        parts.push(fieldRun.rawXml);
        i++;
        mark(ctx.report, 'preserved', 'fields');
        continue;
      }
      const field = fieldRun.field;
      const rPr = rPrXmlFromRun(fieldRun, insideDelete);
      parts.push(fieldOpenXml(field, rPr));
      parts.push(runXml({ ...fieldRun, field: undefined }, ctx, doc, insideDelete));
      i++;
      while (i < runs.length && isFieldResultContinuation(runs[i])) {
        const r = runs[i];
        if (r !== undefined) parts.push(runXml(r, ctx, doc, insideDelete));
        i++;
      }
      parts.push(fieldEndXml(field));
      mark(ctx.report, 'preserved', 'fields');
      continue;
    }
    // When already inside w:del, do not nest another revision wrapper.
    const revisionId = insideDelete ? undefined : runs[i]?.revisionId;
    if (revisionId !== undefined) {
      const group: Run[] = [];
      while (i < runs.length && runs[i]?.revisionId === revisionId) {
        const r = runs[i];
        if (r !== undefined) group.push(r);
        i++;
      }
      parts.push(revisionRunsXml(revisionId, group, ctx, doc));
      continue;
    }
    const merged = takeMergeablePlainGroup(runs, i);
    if (merged.group.length > 0) {
      parts.push(mergedPlainRunsXml(merged.group, insideDelete));
      i = merged.next;
      continue;
    }
    const r = runs[i];
    if (r !== undefined) parts.push(runXml(r, ctx, doc, insideDelete));
    i++;
  }
  return parts.join('');
}

function paragraphRunsXml(runs: Run[], ctx: WriteContext, doc: DocumentModel): string {
  const parts: string[] = [];
  let i = 0;
  while (i < runs.length) {
    const fieldRun = runs[i];
    if (fieldRun?.field !== undefined) {
      // Preserve fldSimple as-is — never wrap with fldChar begin/separate/end.
      if (fieldRun.rawXml !== undefined && fieldRun.rawXml.includes('fldSimple')) {
        parts.push(fieldRun.rawXml);
        i++;
        mark(ctx.report, 'preserved', 'fields');
        continue;
      }
      const field = fieldRun.field;
      const rPr = rPrXmlFromRun(fieldRun);
      parts.push(fieldOpenXml(field, rPr));
      parts.push(runXml({ ...fieldRun, field: undefined }, ctx, doc));
      i++;
      while (i < runs.length && isFieldResultContinuation(runs[i])) {
        const link = runs[i]?.link;
        if (link !== undefined) {
          const group: Run[] = [];
          while (
            i < runs.length &&
            isFieldResultContinuation(runs[i]) &&
            runs[i]?.link === link
          ) {
            const r = runs[i];
            if (r !== undefined) group.push(r);
            i++;
          }
          parts.push(hyperlinkRunsXml(link, group, ctx, doc));
        } else {
          const r = runs[i];
          if (r !== undefined) parts.push(runXml(r, ctx, doc));
          i++;
        }
      }
      parts.push(fieldEndXml(field));
      mark(ctx.report, 'preserved', 'fields');
      continue;
    }
    const revisionId = runs[i]?.revisionId;
    if (revisionId !== undefined) {
      const group: Run[] = [];
      while (i < runs.length && runs[i]?.revisionId === revisionId) {
        const r = runs[i];
        if (r !== undefined) group.push(r);
        i++;
      }
      parts.push(revisionRunsXml(revisionId, group, ctx, doc));
      continue;
    }
    const link = runs[i]?.link;
    if (link !== undefined) {
      const group: Run[] = [];
      while (i < runs.length && runs[i]?.link === link) {
        const r = runs[i];
        if (r !== undefined) group.push(r);
        i++;
      }
      parts.push(hyperlinkRunsXml(link, group, ctx, doc));
      continue;
    }
    const merged = takeMergeablePlainGroup(runs, i);
    if (merged.group.length > 0) {
      parts.push(mergedPlainRunsXml(merged.group));
      i = merged.next;
      continue;
    }
    const r = runs[i];
    if (r !== undefined) parts.push(runXml(r, ctx, doc));
    i++;
  }
  return parts.join('');
}

function revisionRunsXml(
  revisionId: string,
  runs: Run[],
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  const rev = doc.revisions.find((r) => r.id === revisionId);
  const isDelete = revisionId.startsWith('del') || rev?.kind === 'delete';
  // Clear revisionId to avoid nested w:ins/w:del, but keep insideDelete so
  // deleted text is serialized as w:delText (required by OOXML / Word).
  const inner = runsXmlInner(
    runs.map((r) => ({ ...r, revisionId: undefined })),
    ctx,
    doc,
    isDelete,
  );
  const author = escapeXml(rev?.author ?? 'PageForge');
  const date = escapeXml(rev?.dateIso ?? new Date().toISOString());
  const id = escapeXml(revisionId.replace(/\D/g, '') || '1');
  mark(ctx.report, 'preserved', 'trackedChanges');
  if (isDelete) {
    return `<w:del w:id="${id}" w:author="${author}" w:date="${date}">${inner}</w:del>`;
  }
  return `<w:ins w:id="${id}" w:author="${author}" w:date="${date}">${inner}</w:ins>`;
}

function hyperlinkRunsXml(
  link: string,
  runs: Run[],
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  const inner = runsXmlInner(
    runs.map((r) => ({ ...r, link: undefined })),
    ctx,
    doc,
  );
  mark(ctx.report, 'preserved', 'hyperlinks');
  if (link.startsWith('#')) {
    return `<w:hyperlink w:anchor="${escapeXml(link.slice(1))}">${inner}</w:hyperlink>`;
  }
  let rid = ctx.hyperlinkRels.get(link);
  if (rid === undefined) {
    rid = addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
      link,
      'External',
    );
    ctx.hyperlinkRels.set(link, rid);
  }
  return `<w:hyperlink r:id="${rid}">${inner}</w:hyperlink>`;
}

function runXml(
  run: Run,
  ctx: WriteContext,
  doc: DocumentModel,
  insideDelete = false,
): string {
  const bookmarkBits: string[] = [];
  if (run.bookmarkStart !== undefined) {
    for (const name of run.bookmarkStart) {
      let id = ctx.bookmarkIdByName.get(name);
      if (id === undefined) {
        id = String(ctx.bookmarkId);
        ctx.bookmarkId += 1;
        ctx.bookmarkIdByName.set(name, id);
      }
      bookmarkBits.push(`<w:bookmarkStart w:id="${id}" w:name="${escapeXml(name)}"/>`);
    }
  }
  if (run.bookmarkEnd !== undefined) {
    for (const name of run.bookmarkEnd) {
      let id = ctx.bookmarkIdByName.get(name);
      if (id === undefined) {
        id = String(ctx.bookmarkId);
        ctx.bookmarkId += 1;
        ctx.bookmarkIdByName.set(name, id);
      }
      bookmarkBits.push(`<w:bookmarkEnd w:id="${id}"/>`);
    }
  }
  if (bookmarkBits.length > 0 && run.text === '' && run.drawing === undefined && run.field === undefined) {
    return bookmarkBits.join('');
  }

  if (run.commentRef !== undefined) {
    const id = run.commentRef.id.replace(/\D/g, '') || '0';
    if (run.commentRef.edge === 'start') {
      return `<w:commentRangeStart w:id="${id}"/>`;
    }
    if (run.commentRef.edge === 'end') {
      return `<w:commentRangeEnd w:id="${id}"/>`;
    }
    return `<w:r><w:commentReference w:id="${id}"/></w:r>`;
  }

  if (run.opaqueBlock === true && run.rawXml !== undefined) {
    mark(ctx.report, 'preserved', 'fields');
    return run.rawXml;
  }
  if (run.rawXml !== undefined && run.rawXml.includes('oMath')) {
    return run.rawXml;
  }
  if (run.rawXml !== undefined && run.rawXml.includes('fldSimple')) {
    return run.rawXml;
  }
  if (run.rawXml !== undefined && (run.rawXml.includes('<w:sdt') || run.rawXml.includes(':sdt'))) {
    mark(ctx.report, 'preserved', 'fields');
    return run.rawXml;
  }
  if (run.rawXml !== undefined && run.rawXml.includes('AlternateContent')) {
    mark(ctx.report, 'preserved', 'images');
    return `<w:r>${run.rawXml}</w:r>`;
  }

  if (run.drawing !== undefined) {
    const d = run.drawing;
    if (d.type === 'image') return `<w:r>${drawingForImage(d, ctx, doc)}</w:r>`;
    if (d.type === 'shape') {
      mark(ctx.report, 'preserved', 'images');
      return `<w:r>${shapeDrawingXml(d, (p) => paragraphXml(p, ctx, doc))}</w:r>`;
    }
    if (d.type === 'textBox') {
      mark(ctx.report, 'preserved', 'images');
      const inner = d.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
      return `<w:r>${textBoxDrawingXml(d, inner)}</w:r>`;
    }
    if (d.type === 'chart') {
      mark(ctx.report, 'preserved', 'embeddedObjects');
      return chartRunInner(d, ctx);
    }
  }

  const rPrXml = rPrXmlFromRun(run, insideDelete);

  if (run.field !== undefined) {
    if (run.field.instruction === 'OMATH' && run.rawXml !== undefined) return run.rawXml;
    if (run.field.result !== undefined && run.text.length === 0 && run.tab !== true) {
      return (
        fieldOpenXml(run.field, rPrXml) +
        `<w:r>${rPrXml}${fieldResultContentXml(run.field.result)}</w:r>` +
        fieldEndXml(run.field)
      );
    }
  }

  if (run.noteRef !== undefined) {
    const tag = run.noteRef.kind === 'footnote' ? 'footnoteReference' : 'endnoteReference';
    const id = run.noteRef.id.replace(/\D/g, '') || '1';
    return `<w:r>${rPrXml}<w:${tag} w:id="${escapeXml(id)}"/></w:r>`;
  }

  const contentNodes = runContentNodesXml(run, insideDelete);

  let inner = `<w:r>${rPrXml}${contentNodes}</w:r>`;
  if (bookmarkBits.length > 0) {
    inner = `${bookmarkBits.join('')}${inner}`;
  }

  return inner;
}

function rPrXmlFromRun(run: Run, insideDelete = false): string {
  const rPr: string[] = [];
  if (run.bold === true) rPr.push('<w:b/>');
  if (run.italic === true) rPr.push('<w:i/>');
  if (run.underline === true) rPr.push('<w:u w:val="single"/>');
  const inDel = runIsDeleted(run, insideDelete);
  if (run.strike === true && !inDel) rPr.push('<w:strike/>');
  if (run.doubleStrike === true && !inDel) rPr.push('<w:dstrike/>');
  if (run.caps === true) rPr.push('<w:caps/>');
  if (run.smallCaps === true) rPr.push('<w:smallCaps/>');
  if (run.vertAlign === 'superscript') {
    rPr.push('<w:vertAlign w:val="superscript"/>');
  } else if (run.vertAlign === 'subscript') {
    rPr.push('<w:vertAlign w:val="subscript"/>');
  }
  if (run.rPrChangeXml !== undefined) {
    rPr.push(run.rPrChangeXml);
  }
  if (run.highlight !== undefined) {
    rPr.push(`<w:highlight w:val="${escapeXml(run.highlight)}"/>`);
  }
  if (run.shading !== undefined) {
    rPr.push(
      `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(run.shading)}"/>`,
    );
  }
  if (run.font !== undefined) {
    rPr.push(
      `<w:rFonts w:ascii="${escapeXml(run.font)}" w:hAnsi="${escapeXml(run.font)}"/>`,
    );
  }
  if (run.sizePt !== undefined) {
    rPr.push(`<w:sz w:val="${String(Math.round(run.sizePt * 2))}"/>`);
    rPr.push(`<w:szCs w:val="${String(Math.round(run.sizePt * 2))}"/>`);
  }
  if (run.color !== undefined) {
    rPr.push(`<w:color w:val="${escapeXml(run.color)}"/>`);
  }
  return rPr.length > 0 ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
}

function tableXml(table: Table, ctx: WriteContext, doc: DocumentModel): string {
  const tblPrBits: string[] = [];
  if (table.styleId !== undefined) {
    tblPrBits.push(`<w:tblStyle w:val="${escapeXml(table.styleId)}"/>`);
  }
  if (table.widthTwips !== undefined) {
    tblPrBits.push(`<w:tblW w:w="${String(table.widthTwips)}" w:type="dxa"/>`);
  } else {
    tblPrBits.push(`<w:tblW w:w="0" w:type="auto"/>`);
  }
  const tblPr = `<w:tblPr>${tblPrBits.join('')}</w:tblPr>`;

  let tblGrid = '<w:tblGrid/>';
  if (table.columnWidthsTwips !== undefined && table.columnWidthsTwips.length > 0) {
    tblGrid = `<w:tblGrid>${table.columnWidthsTwips
      .map((w) => `<w:gridCol w:w="${String(w)}"/>`)
      .join('')}</w:tblGrid>`;
  }

  const rows = table.rows
    .map((row) => {
      const trPr =
        row.heightTwips !== undefined
          ? `<w:trPr><w:trHeight w:val="${String(row.heightTwips)}"/></w:trPr>`
          : '';
      const cells = row.cells.map((cell) => tableCellXml(cell, ctx, doc)).join('');
      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join('');
  mark(ctx.report, 'preserved', 'tables');
  return `<w:tbl>${tblPr}${tblGrid}${rows}</w:tbl>`;
}

function tableCellXml(cell: TableCell, ctx: WriteContext, doc: DocumentModel): string {
  const tcPr: string[] = [];
  if (cell.widthTwips !== undefined) {
    tcPr.push(`<w:tcW w:w="${String(cell.widthTwips)}" w:type="dxa"/>`);
  }
  if (cell.colSpan !== undefined && cell.colSpan > 1) {
    tcPr.push(`<w:gridSpan w:val="${String(cell.colSpan)}"/>`);
  }
  if (cell.vMerge === 'restart') tcPr.push('<w:vMerge w:val="restart"/>');
  else if (cell.vMerge === 'continue') tcPr.push('<w:vMerge/>');
  if (cell.shading !== undefined) {
    tcPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(cell.shading)}"/>`);
  }
  const tcPrXml = tcPr.length > 0 ? `<w:tcPr>${tcPr.join('')}</w:tcPr>` : '<w:tcPr/>';
  const inner =
    cell.blocks.length > 0
      ? cell.blocks.map((b) => blockXml(b, ctx, doc)).join('')
      : '<w:p/>';
  return `<w:tc>${tcPrXml}${inner}</w:tc>`;
}

function writeHeaderFooterPart(
  ctx: WriteContext,
  kind: 'header' | 'footer',
  hf: HeaderFooter,
  doc: DocumentModel,
): string {
  if (kind === 'header') ctx.headerIndex += 1;
  else ctx.footerIndex += 1;
  const index = kind === 'header' ? ctx.headerIndex : ctx.footerIndex;
  const path = `${kind}${String(index)}.xml`;
  const savedPartRels = ctx.partRels;
  const savedPartMedia = ctx.partMediaRidById;
  ctx.partRels = [];
  ctx.partMediaRidById = new Map();
  const inner = hf.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
  if (ctx.partRels.length > 0) {
    writeText(ctx.entries, `word/_rels/${path}.rels`, relsXml(ctx.partRels));
  }
  ctx.partRels = savedPartRels;
  ctx.partMediaRidById = savedPartMedia;
  const root = kind === 'header' ? 'hdr' : 'ftr';
  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ` +
    `xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `${inner}</w:${root}>`;
  writeText(ctx.entries, `word/${path}`, xml);
  const contentType =
    kind === 'header'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
  ctx.contentTypes.push(`<Override PartName="/word/${path}" ContentType="${contentType}"/>`);
  const relType =
    kind === 'header'
      ? 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header'
      : 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer';
  return addRel(ctx, relType, path);
}

/**
 * CT_SectPr child order (ECMA-376 / OOXML):
 * headerReference*, footerReference*, footnotePr?, endnotePr?, type?,
 * pgSz?, pgMar?, paperSrc?, pgBorders?, lnNumType?, pgNumType?, cols?,
 * formProt?, vAlign?, noEndnote?, titlePg?, textDirection?, bidi?,
 * rtlGutter?, docGrid?, printerSettings?, sectPrChange?
 */
function sectPrXml(section: Section, ctx: WriteContext, doc: DocumentModel): string {
  const setup = section.pageSetup;
  const orient = setup.orientation === 'landscape' ? ' w:orient="landscape"' : '';
  const bits: string[] = [];

  // 1. headerReference*
  if (section.header !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'header', section.header, doc);
    bits.push(`<w:headerReference w:type="default" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  if (section.headerFirst !== undefined && section.titlePage === true) {
    const rid = writeHeaderFooterPart(ctx, 'header', section.headerFirst, doc);
    bits.push(`<w:headerReference w:type="first" r:id="${rid}"/>`);
  }
  if (section.headerEven !== undefined && section.differentOddEven === true) {
    const rid = writeHeaderFooterPart(ctx, 'header', section.headerEven, doc);
    bits.push(`<w:headerReference w:type="even" r:id="${rid}"/>`);
  }
  // 2. footerReference*
  if (section.footer !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'footer', section.footer, doc);
    bits.push(`<w:footerReference w:type="default" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  if (section.footerFirst !== undefined && section.titlePage === true) {
    const rid = writeHeaderFooterPart(ctx, 'footer', section.footerFirst, doc);
    bits.push(`<w:footerReference w:type="first" r:id="${rid}"/>`);
  }
  if (section.footerEven !== undefined && section.differentOddEven === true) {
    const rid = writeHeaderFooterPart(ctx, 'footer', section.footerEven, doc);
    bits.push(`<w:footerReference w:type="even" r:id="${rid}"/>`);
  }

  // 6. pgSz, 7. pgMar
  bits.push(
    `<w:pgSz w:w="${String(setup.widthTwips)}" w:h="${String(setup.heightTwips)}"${orient}/>`,
  );
  bits.push(
    `<w:pgMar w:top="${String(setup.margins.top)}" w:right="${String(setup.margins.right)}" ` +
      `w:bottom="${String(setup.margins.bottom)}" w:left="${String(setup.margins.left)}" ` +
      `w:header="${String(setup.margins.header ?? 708)}" w:footer="${String(setup.margins.footer ?? 708)}" ` +
      `w:gutter="${String(setup.margins.gutter ?? 0)}"/>`,
  );

  // 9. pgBorders
  if (setup.pageBorders !== undefined) {
    const sides = ['top', 'left', 'bottom', 'right'] as const;
    const borderBits = sides
      .map((side) => {
        const b = setup.pageBorders?.[side];
        if (b === undefined || b.style === 'none') return '';
        return (
          `<w:${side} w:val="${b.style}" w:sz="${String(b.size ?? 24)}" ` +
          `w:space="${String(b.space ?? 24)}" w:color="${escapeXml(b.color ?? 'auto')}"/>`
        );
      })
      .join('');
    if (borderBits !== '') bits.push(`<w:pgBorders>${borderBits}</w:pgBorders>`);
  }

  // 11. pgNumType
  if (setup.pageNumbering !== undefined) {
    const fmt = setup.pageNumbering.format ?? 'decimal';
    const start =
      setup.pageNumbering.start !== undefined
        ? ` w:start="${String(setup.pageNumbering.start)}"`
        : '';
    bits.push(`<w:pgNumType w:fmt="${fmt}"${start}/>`);
  }

  // 12. cols
  if (
    setup.columns !== undefined &&
    (setup.columns.count > 1 ||
      setup.columns.spaceTwips !== undefined ||
      setup.columns.separator === true)
  ) {
    const numAttr =
      setup.columns.count > 1 ? ` w:num="${String(setup.columns.count)}"` : '';
    const eq =
      setup.columns.count > 1
        ? ` w:equalWidth="${setup.columns.equalWidth === false ? '0' : '1'}"`
        : '';
    bits.push(
      `<w:cols${numAttr} w:space="${String(setup.columns.spaceTwips ?? 720)}"${eq}/>`,
    );
  }

  // 16. titlePg
  if (section.titlePage === true) bits.push('<w:titlePg/>');

  // 20. docGrid
  if (setup.docGridLinePitch !== undefined) {
    bits.push(`<w:docGrid w:linePitch="${String(setup.docGridLinePitch)}"/>`);
  }

  if (setup.watermark?.kind === 'text' && setup.watermark.text !== undefined) {
    mark(ctx.report, 'preserved', 'headersFooters');
  }

  return `<w:sectPr>${bits.join('')}</w:sectPr>`;
}

function opaqueSettingsText(
  part: { path: string; dataBase64: string } | undefined,
): string | undefined {
  if (part === undefined) return undefined;
  try {
    return new TextDecoder('utf-8').decode(decodeBase64(part.dataBase64));
  } catch {
    return undefined;
  }
}

function notesXml(
  notes: DocumentModel['footnotes'],
  tag: 'footnote' | 'endnote',
  ctx: WriteContext,
): string {
  const items = notes
    .map((note) => {
      const id = note.id.replace(/\D/g, '') || '1';
      const inner =
        note.blocks.map((b) => blockXml(b, ctx, ctx.doc)).join('') || '<w:p/>';
      return `<w:${tag} w:id="${id}">${inner}</w:${tag}>`;
    })
    .join('');
  const root = tag === 'footnote' ? 'footnotes' : 'endnotes';
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:${tag} w:id="-1" w:type="separator"><w:p/></w:${tag}>` +
    `<w:${tag} w:id="0" w:type="continuationSeparator"><w:p/></w:${tag}>` +
    `${items}</w:${root}>`
  );
}

function commentsXml(doc: DocumentModel, ctx: WriteContext): string {
  const items = doc.comments
    .map((c) => {
      const id = c.id.replace(/\D/g, '') || '0';
      const inner =
        c.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
      return (
        `<w:comment w:id="${id}" w:author="${escapeXml(c.author)}" ` +
        `w:date="${escapeXml(c.dateIso)}" w:initials="${escapeXml(c.author.slice(0, 2))}">` +
        `${inner}</w:comment>`
      );
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${items}</w:comments>`
  );
}

function alignVal(align: Align): string {
  switch (align) {
    case 'left':
      return 'left';
    case 'center':
      return 'center';
    case 'right':
      return 'right';
    case 'justify':
      return 'both';
  }
}

function stylesXml(doc: DocumentModel): string {
  // Ensure builtins + every style referenced in the body are present (python-docx).
  const byId = new Map(doc.styles.map((s) => [s.id, s]));
  for (const builtin of [
    { id: 'Normal', name: 'Normal', outlineLevel: 0 },
    { id: 'Heading1', name: 'heading 1', outlineLevel: 1 },
    { id: 'Heading2', name: 'heading 2', outlineLevel: 2 },
    { id: 'Heading3', name: 'heading 3', outlineLevel: 3 },
  ]) {
    if (!byId.has(builtin.id)) {
      byId.set(builtin.id, {
        id: builtin.id,
        name: builtin.name,
        kind: 'paragraph',
        outlineLevel: builtin.outlineLevel,
        basedOn: builtin.id === 'Normal' ? undefined : 'Normal',
        run: { font: 'Calibri', sizePt: builtin.outlineLevel > 0 ? 16 - builtin.outlineLevel : 11, bold: builtin.outlineLevel > 0 },
      });
    }
  }
  for (const block of doc.body) {
    if (block.type === 'paragraph' && block.styleId !== undefined && !byId.has(block.styleId)) {
      byId.set(block.styleId, {
        id: block.styleId,
        name: block.styleId,
        kind: 'paragraph',
        basedOn: 'Normal',
      });
    }
  }

  const styles = [...byId.values()]
    .map((style) => {
      const kind = style.kind ?? 'paragraph';
      const bits: string[] = [`<w:name w:val="${escapeXml(style.name)}"/>`];
      if (style.basedOn !== undefined) {
        bits.push(`<w:basedOn w:val="${escapeXml(style.basedOn)}"/>`);
      }
      if (kind === 'paragraph') {
        bits.push('<w:qFormat/>');
        const pPr: string[] = [];
        if (style.outlineLevel !== undefined && style.outlineLevel > 0) {
          pPr.push(`<w:outlineLvl w:val="${String(style.outlineLevel - 1)}"/>`);
        }
        if (style.align !== undefined) pPr.push(`<w:jc w:val="${alignVal(style.align)}"/>`);
        if (style.spacing !== undefined) {
          const attrs: string[] = [];
          if (style.spacing.before !== undefined) {
            attrs.push(`w:before="${String(style.spacing.before)}"`);
          }
          if (style.spacing.after !== undefined) {
            attrs.push(`w:after="${String(style.spacing.after)}"`);
          }
          if (style.spacing.line !== undefined) attrs.push(`w:line="${String(style.spacing.line)}"`);
          if (style.spacing.lineRule !== undefined) {
            attrs.push(`w:lineRule="${style.spacing.lineRule}"`);
          }
          if (attrs.length > 0) pPr.push(`<w:spacing ${attrs.join(' ')}/>`);
        }
        if (style.indent !== undefined) {
          const attrs: string[] = [];
          if (style.indent.left !== undefined) attrs.push(`w:left="${String(style.indent.left)}"`);
          if (style.indent.right !== undefined) attrs.push(`w:right="${String(style.indent.right)}"`);
          if (style.indent.firstLine !== undefined) {
            attrs.push(`w:firstLine="${String(style.indent.firstLine)}"`);
          }
          if (attrs.length > 0) pPr.push(`<w:ind ${attrs.join(' ')}/>`);
        }
        if (style.keepNext === true) pPr.push('<w:keepNext/>');
        if (style.keepLines === true) pPr.push('<w:keepLines/>');
        if (style.widowControl === false) pPr.push('<w:widowControl w:val="0"/>');
        else if (style.widowControl === true) pPr.push('<w:widowControl/>');
        if (pPr.length > 0) bits.push(`<w:pPr>${pPr.join('')}</w:pPr>`);
      }
      const rPr: string[] = [];
      if (style.run?.bold === true) rPr.push('<w:b/>');
      if (style.run?.italic === true) rPr.push('<w:i/>');
      if (style.run?.underline === true) rPr.push('<w:u w:val="single"/>');
      if (style.run?.strike === true) rPr.push('<w:strike/>');
      if (style.run?.font !== undefined) {
        rPr.push(
          `<w:rFonts w:ascii="${escapeXml(style.run.font)}" w:hAnsi="${escapeXml(style.run.font)}"/>`,
        );
      }
      if (style.run?.sizePt !== undefined) {
        const sz = String(Math.round(style.run.sizePt * 2));
        rPr.push(`<w:sz w:val="${sz}"/>`);
        rPr.push(`<w:szCs w:val="${sz}"/>`);
      }
      if (style.run?.color !== undefined) {
        rPr.push(`<w:color w:val="${escapeXml(style.run.color)}"/>`);
      }
      if (rPr.length > 0) bits.push(`<w:rPr>${rPr.join('')}</w:rPr>`);
      return (
        `<w:style w:type="${kind}" w:styleId="${escapeXml(style.id)}">${bits.join('')}</w:style>`
      );
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults>` +
    buildDocDefaultsXml(doc) +
    `</w:docDefaults>` +
    `${styles}</w:styles>`
  );
}

/** Emit w:docDefaults from the model (Word-faithful metrics for print/layout). */
function buildDocDefaultsXml(doc: DocumentModel): string {
  const d = doc.docDefaults;
  const font = d?.run?.font ?? 'Calibri';
  const sz = String(Math.round((d?.run?.sizePt ?? 11) * 2));
  const after = d?.spacing?.after ?? 200;
  const line = d?.spacing?.line ?? 276;
  const lineRule = d?.spacing?.lineRule ?? 'auto';
  const before =
    d?.spacing?.before !== undefined ? ` w:before="${String(d.spacing.before)}"` : '';
  return (
    `<w:rPrDefault><w:rPr>` +
    `<w:rFonts w:ascii="${escapeXml(font)}" w:hAnsi="${escapeXml(font)}"/>` +
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` +
    `</w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr>` +
    `<w:spacing${before} w:after="${String(after)}" w:line="${String(line)}" w:lineRule="${lineRule}"/>` +
    `</w:pPr></w:pPrDefault>`
  );
}

function numberingXml(doc: DocumentModel): string {
  const abstracts = (doc.numberingAbstracts ?? [])
    .map((a) => {
      const lvls = a.levels
        .map(
          (l) =>
            `<w:lvl w:ilvl="${String(l.ilvl)}">` +
            `<w:start w:val="${String(l.start ?? 1)}"/>` +
            `<w:numFmt w:val="${escapeXml(l.numFmt)}"/>` +
            `<w:lvlText w:val="${escapeXml(l.lvlText ?? (l.numFmt === 'bullet' ? '•' : `%${String(l.ilvl + 1)}.`))}"/>` +
            `<w:lvlJc w:val="left"/>` +
            `</w:lvl>`,
        )
        .join('');
      return `<w:abstractNum w:abstractNumId="${escapeXml(a.abstractId)}">${lvls}</w:abstractNum>`;
    })
    .join('');
  const nums = (doc.numberingInstances ?? [])
    .map(
      (n) =>
        `<w:num w:numId="${escapeXml(n.numId)}"><w:abstractNumId w:val="${escapeXml(n.abstractId)}"/></w:num>`,
    )
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `${abstracts}${nums}</w:numbering>`
  );
}

function coreXml(doc: DocumentModel): string {
  const title = escapeXml(doc.meta.title ?? '');
  const creator = escapeXml(doc.meta.author ?? 'PageForge');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ` +
    `xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${title}</dc:title><dc:creator>${creator}</dc:creator>` +
    `</cp:coreProperties>`
  );
}

function appXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
    `<Application>PageForge</Application></Properties>`
  );
}

function contentTypesXml(ctx: WriteContext, mediaExt: Set<string>): string {
  const defaults = [
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    `<Default Extension="xml" ContentType="application/xml"/>`,
  ];
  for (const ext of mediaExt) {
    const ct =
      ext === 'png'
        ? 'image/png'
        : ext === 'jpeg' || ext === 'jpg'
          ? 'image/jpeg'
          : ext === 'gif'
            ? 'image/gif'
            : `image/${ext}`;
    defaults.push(`<Default Extension="${ext}" ContentType="${ct}"/>`);
  }
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `${defaults.join('')}${ctx.contentTypes.join('')}</Types>`
  );
}

function rootRelsXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
    `</Relationships>`
  );
}

function relsXml(rels: WriteContext['rels']): string {
  const body = rels
    .map((r) => {
      const mode = r.targetMode !== undefined ? ` TargetMode="${escapeXml(r.targetMode)}"` : '';
      return `<Relationship Id="${escapeXml(r.id)}" Type="${escapeXml(r.type)}" Target="${escapeXml(r.target)}"${mode}/>`;
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`
  );
}
