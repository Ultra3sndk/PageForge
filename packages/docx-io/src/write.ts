/**
 * Writes a DocumentModel to a minimal but valid .docx package.
 */

import {
  DEFAULT_PAGE_SETUP,
  type Align,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
} from '@pageforge/model';

import { emptyReport, mark, type CompatibilityReport } from './report.js';
import { escapeXml } from './xml.js';
import { writeText, zip, type ZipEntries } from './zip.js';

export interface WriteResult {
  bytes: Uint8Array;
  report: CompatibilityReport;
}

/** Serialises `doc` to OOXML WordprocessingML bytes. */
export function writeDocument(doc: DocumentModel): WriteResult {
  const report = emptyReport();
  const entries: ZipEntries = {};

  writeText(entries, '[Content_Types].xml', contentTypesXml());
  writeText(entries, '_rels/.rels', rootRelsXml());
  writeText(entries, 'word/_rels/document.xml.rels', documentRelsXml());
  writeText(entries, 'word/document.xml', documentXml(doc, report));
  writeText(entries, 'word/styles.xml', stylesXml(doc));
  writeText(entries, 'docProps/core.xml', coreXml(doc));
  writeText(entries, 'docProps/app.xml', appXml());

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

  if (doc.body.some((b) => b.type === 'table')) mark(report, 'preserved', 'tables');
  if (doc.body.some((b) => b.type === 'image')) {
    mark(report, 'degraded', 'images');
  }
  if (doc.body.some((b) => b.type === 'toc')) mark(report, 'degraded', 'toc');
  if (doc.footnotes.length > 0) mark(report, 'degraded', 'footnotes');
  if (doc.comments.length > 0) mark(report, 'degraded', 'comments');
  if (doc.revisions.length > 0 || doc.trackChanges === true) {
    mark(report, 'degraded', 'trackedChanges');
  }
  if (doc.sections.some((s) => s.header !== undefined || s.footer !== undefined)) {
    mark(report, 'degraded', 'headersFooters');
  }

  // Macros are never written.
  mark(report, 'dropped', 'macros');

  return { bytes: zip(entries), report };
}

function documentXml(doc: DocumentModel, report: CompatibilityReport): string {
  const bodyParts: string[] = [];
  for (const block of doc.body) {
    bodyParts.push(blockXml(block, report));
  }
  const section = doc.sections[0];
  const setup = section?.pageSetup ?? DEFAULT_PAGE_SETUP;
  bodyParts.push(sectPrXml(setup));
  mark(report, 'preserved', 'pageSetup');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>${bodyParts.join('')}</w:body></w:document>`
  );
}

function blockXml(block: Block, report: CompatibilityReport): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphXml(block);
    case 'table':
      return tableXml(block);
    case 'pageBreak':
      return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
    case 'toc':
      mark(report, 'degraded', 'fields');
      return `<w:p><w:r><w:t>${escapeXml('[Table of contents]')}</w:t></w:r></w:p>`;
    case 'image':
      return `<w:p><w:r><w:t>${escapeXml(`[image:${block.alt ?? block.mediaId}]`)}</w:t></w:r></w:p>`;
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
}

function paragraphXml(p: Paragraph): string {
  const pPr: string[] = [];
  if (p.styleId !== undefined) {
    pPr.push(`<w:pStyle w:val="${escapeXml(p.styleId)}"/>`);
  }
  if (p.align !== undefined) {
    pPr.push(`<w:jc w:val="${alignVal(p.align)}"/>`);
  }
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
  const runs = p.runs.map(runXml).join('');
  return `<w:p>${pPrXml}${runs}</w:p>`;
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
  const space = run.text.startsWith(' ') || run.text.endsWith(' ') ? ' xml:space="preserve"' : '';
  const text = `<w:t${space}>${escapeXml(run.text)}</w:t>`;
  if (run.link !== undefined) {
    // Phase 0: emit visible text; hyperlink relationship wiring comes in phase 2/3.
    return `<w:r>${rPrXml}${text}</w:r>`;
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

function sectPrXml(setup: DocumentModel['sections'][0]['pageSetup']): string {
  const orient = setup.orientation === 'landscape' ? ' w:orient="landscape"' : '';
  return (
    `<w:sectPr>` +
    `<w:pgSz w:w="${String(setup.widthTwips)}" w:h="${String(setup.heightTwips)}"${orient}/>` +
    `<w:pgMar w:top="${String(setup.margins.top)}" w:right="${String(setup.margins.right)}" ` +
    `w:bottom="${String(setup.margins.bottom)}" w:left="${String(setup.margins.left)}" ` +
    `w:header="708" w:footer="708" w:gutter="0"/>` +
    `</w:sectPr>`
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
      const type = 'paragraph';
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
        `<w:style w:type="${type}" w:styleId="${escapeXml(style.id)}">` +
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

function contentTypesXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
    `</Types>`
  );
}

function rootRelsXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
    `</Relationships>`
  );
}

function documentRelsXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`
  );
}
