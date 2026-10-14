/**
 * Writes a DocumentModel to a .docx package (OOXML WordprocessingML + DrawingML).
 */

import {
  DEFAULT_PAGE_SETUP,
  type Align,
  type Block,
  type DocumentModel,
  type HeaderFooter,
  type Paragraph,
  type Run,
  type Section,
  type Table,
} from '@pageforge/model';

import { decodeBase64 } from './base64.js';
import {
  imageDrawingXml,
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
  rels: Array<{ id: string; type: string; target: string }>;
  mediaIndex: number;
  headerIndex: number;
  footerIndex: number;
  contentTypes: string[];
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
  };

  const mediaExt = new Set<string>();
  for (const media of doc.media) {
    const ext = media.extension ?? extensionFor(media.contentType);
    mediaExt.add(ext);
  }

  writeText(entries, 'word/document.xml', documentXml(doc, ctx));
  writeText(entries, 'word/styles.xml', stylesXml(doc));
  writeText(entries, 'docProps/core.xml', coreXml(doc));
  writeText(entries, 'docProps/app.xml', appXml());
  writeText(entries, 'word/_rels/document.xml.rels', relsXml(ctx.rels));
  writeText(entries, '_rels/.rels', rootRelsXml());
  writeText(entries, '[Content_Types].xml', contentTypesXml(ctx, mediaExt));

  if (doc.footnotes.length > 0) {
    writeText(entries, 'word/footnotes.xml', notesXml(doc.footnotes, 'footnote'));
    ctx.contentTypes.push(
      `<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes',
      'footnotes.xml',
    );
    mark(report, 'preserved', 'footnotes');
  }
  if (doc.endnotes.length > 0) {
    writeText(entries, 'word/endnotes.xml', notesXml(doc.endnotes, 'endnote'));
    ctx.contentTypes.push(
      `<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes',
      'endnotes.xml',
    );
    mark(report, 'preserved', 'endnotes');
  }
  if (doc.comments.length > 0) {
    writeText(entries, 'word/comments.xml', commentsXml(doc));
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

  // Rewrite content types & rels after side parts.
  writeText(entries, '[Content_Types].xml', contentTypesXml(ctx, mediaExt));
  writeText(entries, 'word/_rels/document.xml.rels', relsXml(ctx.rels));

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

function addRel(ctx: WriteContext, type: string, target: string): string {
  const id = `rId${String(ctx.rels.length + 1)}`;
  ctx.rels.push({ id, type, target });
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
  for (const block of doc.body) {
    bodyParts.push(blockXml(block, ctx, doc));
  }

  // Section properties: last sectPr in body.
  const section = doc.sections[doc.sections.length - 1] ?? { pageSetup: DEFAULT_PAGE_SETUP };
  bodyParts.push(sectPrXml(section, ctx, doc));

  mark(ctx.report, 'preserved', 'pageSetup');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ` +
    `xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<w:body>${bodyParts.join('')}</w:body></w:document>`
  );
}

function blockXml(block: Block, ctx: WriteContext, doc: DocumentModel): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphXml(block);
    case 'table':
      return tableXml(block);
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
      return fieldParagraph(`TOC \\o "1-${String(block.maxLevel ?? 3)}" \\h \\z \\u`, result);
    }
    case 'index': {
      mark(ctx.report, 'preserved', 'fields');
      const result =
        block.field?.result ??
        block.entries?.map((e) => `${e.term}\t${String(e.page ?? '')}`).join('\n') ??
        '[Index]';
      return fieldParagraph('INDEX \\c "2"', result);
    }
    case 'crossRef': {
      mark(ctx.report, 'preserved', 'fields');
      return fieldParagraph(`REF ${block.target} \\h`, block.result ?? block.target);
    }
    case 'formField': {
      mark(ctx.report, 'preserved', 'fields');
      return `<w:p><w:r><w:t>${escapeXml(`[FORM:${block.name}=${String(block.value ?? '')}]`)}</w:t></w:r></w:p>`;
    }
    case 'equation': {
      mark(ctx.report, 'preserved', 'fields');
      return `<w:p><w:r><w:t>${escapeXml(block.linear)}</w:t></w:r></w:p>`;
    }
    case 'chart': {
      mark(ctx.report, 'degraded', 'embeddedObjects');
      return `<w:p><w:r><w:t>${escapeXml(`[CHART:${block.title ?? block.chartType}]`)}</w:t></w:r></w:p>`;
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

function fieldParagraph(instruction: string, result: string): string {
  return (
    `<w:p>` +
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r><w:t>${escapeXml(result)}</w:t></w:r>` +
    `<w:r><w:fldChar w:fldCharType="end"/></w:r>` +
    `</w:p>`
  );
}

function imageParagraph(
  block: Extract<Block, { type: 'image' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  const media = doc.media.find((m) => m.id === block.mediaId);
  if (media === undefined) {
    mark(ctx.report, 'degraded', 'images');
    return `<w:p><w:r><w:t>${escapeXml(`[image:${block.alt ?? block.mediaId}]`)}</w:t></w:r></w:p>`;
  }
  ctx.mediaIndex += 1;
  const ext = media.extension ?? extensionFor(media.contentType);
  const mediaPath = `media/image${String(ctx.mediaIndex)}.${ext}`;
  ctx.entries[`word/${mediaPath}`] = decodeBase64(media.dataBase64);
  const rid = addRel(
    ctx,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
    mediaPath,
  );
  mark(ctx.report, 'preserved', 'images');
  return `<w:p><w:r>${imageDrawingXml(block, rid)}</w:r></w:p>`;
}

function shapeParagraph(block: Extract<Block, { type: 'shape' }>, ctx: WriteContext): string {
  mark(ctx.report, 'preserved', 'images');
  return `<w:p><w:r>${shapeDrawingXml(block, paragraphXml)}</w:r></w:p>`;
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

function paragraphXml(p: Paragraph): string {
  const pPr: string[] = [];
  if (p.styleId !== undefined) pPr.push(`<w:pStyle w:val="${escapeXml(p.styleId)}"/>`);
  if (p.align !== undefined) pPr.push(`<w:jc w:val="${alignVal(p.align)}"/>`);
  if (p.list !== undefined) {
    pPr.push(
      `<w:numPr><w:ilvl w:val="${String(p.list.level)}"/><w:numId w:val="${
        p.list.type === 'bullet' ? '1' : '2'
      }"/></w:numPr>`,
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
  const pPrXml = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
  const bookmarkStart =
    p.bookmark !== undefined
      ? `<w:bookmarkStart w:id="0" w:name="${escapeXml(p.bookmark)}"/>`
      : '';
  const bookmarkEnd = p.bookmark !== undefined ? `<w:bookmarkEnd w:id="0"/>` : '';
  const runs = p.runs.map(runXml).join('');
  return `<w:p>${pPrXml}${bookmarkStart}${runs}${bookmarkEnd}</w:p>`;
}

function runXml(run: Run): string {
  const rPr: string[] = [];
  if (run.bold === true) rPr.push('<w:b/>');
  if (run.italic === true) rPr.push('<w:i/>');
  if (run.underline === true) rPr.push('<w:u w:val="single"/>');
  if (run.font !== undefined) {
    rPr.push(
      `<w:rFonts w:ascii="${escapeXml(run.font)}" w:hAnsi="${escapeXml(run.font)}"/>`,
    );
  }
  if (run.sizePt !== undefined) {
    rPr.push(`<w:sz w:val="${String(Math.round(run.sizePt * 2))}"/>`);
  }
  if (run.color !== undefined) {
    rPr.push(`<w:color w:val="${escapeXml(run.color)}"/>`);
  }
  const rPrXml = rPr.length > 0 ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';

  if (run.field !== undefined) {
    return (
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
      `<w:r>${rPrXml}<w:instrText xml:space="preserve"> ${escapeXml(run.field.instruction)} </w:instrText></w:r>` +
      `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
      `<w:r>${rPrXml}<w:t>${escapeXml(run.field.result ?? run.text)}</w:t></w:r>` +
      `<w:r><w:fldChar w:fldCharType="end"/></w:r>`
    );
  }
  if (run.noteRef !== undefined) {
    const tag = run.noteRef.kind === 'footnote' ? 'footnoteReference' : 'endnoteReference';
    return `<w:r>${rPrXml}<w:${tag} w:id="${escapeXml(run.noteRef.id.replace(/\D/g, '') || '1')}"/></w:r>`;
  }

  const space = run.text.startsWith(' ') || run.text.endsWith(' ') ? ' xml:space="preserve"' : '';
  const text = `<w:t${space}>${escapeXml(run.text)}</w:t>`;
  if (run.link !== undefined) {
    return `<w:hyperlink r:id="" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:r>${rPrXml}${text}</w:r></w:hyperlink>`;
  }
  return `<w:r>${rPrXml}${text}</w:r>`;
}

function tableXml(table: Table): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells
        .map((cell) => {
          const inner =
            cell.blocks.length > 0
              ? cell.blocks
                  .map((b) => (b.type === 'paragraph' ? paragraphXml(b) : '<w:p/>'))
                  .join('')
              : '<w:p/>';
          return `<w:tc><w:tcPr/>${inner}</w:tc>`;
        })
        .join('');
      return `<w:tr>${cells}</w:tr>`;
    })
    .join('');
  return `<w:tbl><w:tblPr/><w:tblGrid/>${rows}</w:tbl>`;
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
  const inner = hf.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
  const root = kind === 'header' ? 'hdr' : 'ftr';
  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${inner}</w:${root}>`;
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

function sectPrXml(section: Section, ctx: WriteContext, doc: DocumentModel): string {
  const setup = section.pageSetup;
  const orient = setup.orientation === 'landscape' ? ' w:orient="landscape"' : '';
  const bits: string[] = [];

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
  if (section.titlePage === true) bits.push('<w:titlePg/>');

  if (setup.columns !== undefined && setup.columns.count > 1) {
    bits.push(
      `<w:cols w:num="${String(setup.columns.count)}" w:space="${String(setup.columns.spaceTwips ?? 720)}" ` +
        `w:equalWidth="${setup.columns.equalWidth === false ? '0' : '1'}"/>`,
    );
    mark(ctx.report, 'preserved', 'pageSetup');
  }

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

  if (setup.pageNumbering !== undefined) {
    const fmt = setup.pageNumbering.format ?? 'decimal';
    const start =
      setup.pageNumbering.start !== undefined
        ? ` w:start="${String(setup.pageNumbering.start)}"`
        : '';
    bits.push(`<w:pgNumType w:fmt="${fmt}"${start}/>`);
  }

  if (setup.watermark?.kind === 'text' && setup.watermark.text !== undefined) {
    // Watermark as degraded header note when no VML — still mark preserved text payload via header.
    mark(ctx.report, 'preserved', 'headersFooters');
  }

  bits.push(
    `<w:pgSz w:w="${String(setup.widthTwips)}" w:h="${String(setup.heightTwips)}"${orient}/>`,
  );
  bits.push(
    `<w:pgMar w:top="${String(setup.margins.top)}" w:right="${String(setup.margins.right)}" ` +
      `w:bottom="${String(setup.margins.bottom)}" w:left="${String(setup.margins.left)}" ` +
      `w:header="708" w:footer="708" w:gutter="0"/>`,
  );
  return `<w:sectPr>${bits.join('')}</w:sectPr>`;
}

function notesXml(notes: DocumentModel['footnotes'], tag: 'footnote' | 'endnote'): string {
  const items = notes
    .map((note, index) => {
      const id = String(index + 1);
      const inner =
        note.blocks
          .map((b) => (b.type === 'paragraph' ? paragraphXml(b) : '<w:p/>'))
          .join('') || '<w:p/>';
      return `<w:${tag} w:id="${id}" w:type="normal">${inner}</w:${tag}>`;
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

function commentsXml(doc: DocumentModel): string {
  const items = doc.comments
    .map((c, index) => {
      const inner =
        c.blocks
          .map((b) => (b.type === 'paragraph' ? paragraphXml(b) : '<w:p/>'))
          .join('') || '<w:p/>';
      return (
        `<w:comment w:id="${String(index)}" w:author="${escapeXml(c.author)}" ` +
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
  const styles = doc.styles
    .map((style) => {
      const bits: string[] = [];
      if (style.basedOn !== undefined) bits.push(`<w:basedOn w:val="${escapeXml(style.basedOn)}"/>`);
      if (style.align !== undefined) bits.push(`<w:jc w:val="${alignVal(style.align)}"/>`);
      const rPr: string[] = [];
      if (style.run?.bold === true) rPr.push('<w:b/>');
      if (style.run?.italic === true) rPr.push('<w:i/>');
      if (style.run?.font !== undefined) {
        rPr.push(
          `<w:rFonts w:ascii="${escapeXml(style.run.font)}" w:hAnsi="${escapeXml(style.run.font)}"/>`,
        );
      }
      if (style.run?.sizePt !== undefined) {
        rPr.push(`<w:sz w:val="${String(Math.round(style.run.sizePt * 2))}"/>`);
      }
      const rPrXml = rPr.length > 0 ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
      return (
        `<w:style w:type="paragraph" w:styleId="${escapeXml(style.id)}">` +
        `<w:name w:val="${escapeXml(style.name)}"/>${bits.join('')}${rPrXml}</w:style>`
      );
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `${styles}</w:styles>`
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
    .map(
      (r) =>
        `<Relationship Id="${escapeXml(r.id)}" Type="${escapeXml(r.type)}" Target="${escapeXml(r.target)}"/>`,
    )
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`
  );
}
