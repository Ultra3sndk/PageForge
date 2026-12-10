/**
 * Writes a DocumentModel to a .docx package (OOXML WordprocessingML + DrawingML).
 */

import {
  DEFAULT_PAGE_SETUP,
  linearToOmml,
  type Align,
  type Block,
  type ChartBlock,
  type DocumentModel,
  type FieldCode,
  type FormFieldBlock,
  type HeaderFooter,
  type Paragraph,
  type RawRelInfo,
  type Run,
  type Section,
  type Table,
  type TableCell,
} from '@pageforge/model';

import { decodeBase64 } from './base64.js';
import {
  chartDrawingXml,
  imageDrawingXml,
  minimalChartPartXml,
  shapeDrawingXml,
  textBoxDrawingXml,
} from './drawing.js';
import {
  imageMatchesRawDrawing,
  mergePPrWithRaw,
  mergeRPrWithRaw,
  mergeSectPrWithRaw,
  mergeTblPrWithRaw,
  mergeTcPrWithRaw,
  mergeTrPrWithRaw,
  replaceTextBoxContentInRawDrawing,
  shapeMatchesRawDrawing,
} from './raw-merge.js';
import { emptyReport, mark, type CompatibilityReport } from './report.js';
import { OOXML_NAMESPACES, attr, descendants, escapeXml, parseXml, serializeXml } from './xml.js';
import { writeText, zip, type ZipEntries } from './zip.js';

export interface WriteResult {
  bytes: Uint8Array;
  report: CompatibilityReport;
}

interface WriteContext {
  report: CompatibilityReport;
  entries: ZipEntries;
  rels: Array<{ id: string; type: string; target: string; targetMode?: string }>;
  rootRels: Array<{ id: string; type: string; target: string; targetMode?: string }>;
  mediaIndex: number;
  headerIndex: number;
  footerIndex: number;
  drawingId: number;
  contentTypes: string[];
  extraDefaultExts: Set<string>;
  bookmarkId: number;
  /** bookmark name → id so bookmarkEnd reuses the start id. */
  bookmarkIdByName: Map<string, string>;
  hyperlinkRels: Map<string, string>;
  /** media id → package path under word/ (dedup on write). */
  mediaPathById: Map<string, string>;
  /** media id → relationship id for image blips (document part). */
  mediaRidById: Map<string, string>;
  chartIndex: number;
  revisionNumericIds: Map<string, string>;
  nextRevisionNumericId: number;
  doc: DocumentModel;
  /**
   * When writing a header/footer/notes/comments part, relationships go here
   * instead of document.xml.rels (and a word/_rels/<part>.rels file is written).
   */
  partRels?: Array<{ id: string; type: string; target: string; targetMode?: string }>;
  /** media id → rId within the current partRels. */
  partMediaRidById?: Map<string, string>;
  /** hyperlink URL → rId within the current partRels. */
  partHyperlinkRels?: Map<string, string>;
}

function nextDrawingId(ctx: WriteContext): number {
  const id = ctx.drawingId;
  ctx.drawingId += 1;
  return id;
}

function hasAnyListBlocks(blocks: Block[]): boolean {
  for (const b of blocks) {
    if (b.type === 'paragraph' && b.list !== undefined) return true;
    if (b.type === 'table') {
      for (const row of b.rows) {
        for (const cell of row.cells) {
          if (hasAnyListBlocks(cell.blocks)) return true;
        }
      }
    }
    if (b.type === 'textBox' && hasAnyListBlocks(b.blocks)) return true;
  }
  return false;
}

/** Serialises `doc` to OOXML WordprocessingML bytes. */
export function writeDocument(doc: DocumentModel): WriteResult {
  const report = emptyReport();
  const entries: ZipEntries = {};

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
    rootRels: [
      {
        id: 'rId1',
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
        target: 'word/document.xml',
      },
      {
        id: 'rId2',
        type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
        target: 'docProps/core.xml',
      },
      {
        id: 'rId3',
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
        target: 'docProps/app.xml',
      },
    ],
    mediaIndex: 0,
    headerIndex: 0,
    footerIndex: 0,
    drawingId: 1,
    contentTypes: [
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`,
      `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`,
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`,
      `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>`,
    ],
    extraDefaultExts: new Set<string>(),
    bookmarkId: 1,
    bookmarkIdByName: new Map(),
    hyperlinkRels: new Map(),
    mediaPathById: new Map(),
    mediaRidById: new Map(),
    chartIndex: 0,
    revisionNumericIds: new Map(),
    nextRevisionNumericId: 1,
    doc,
  };

  const mediaExt = new Set<string>();
  for (const media of doc.media) {
    const ext = (media.extension ?? extensionFor(media.contentType)).toLowerCase();
    mediaExt.add(ext);
  }

  const opaqueByPath = new Map((doc.opaqueParts ?? []).map((p) => [p.path, p]));

  const hasOpaqueNumbering = opaqueByPath.has('word/numbering.xml');
  const docUsesLists =
    (doc.numberingInstances !== undefined && doc.numberingInstances.length > 0) ||
    hasAnyListBlocks(doc.body);
  if (hasOpaqueNumbering || docUsesLists) {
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

  // Emit minimal settings.xml when even/odd headers are enabled on a new document.
  const needsEvenOddSettings =
    !opaqueByPath.has('word/settings.xml') &&
    doc.sections.some((s) => s.differentOddEven === true);
  if (needsEvenOddSettings) {
    writeText(
      entries,
      'word/settings.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:evenAndOddHeaders/></w:settings>`,
    );
    ctx.contentTypes.push(
      `<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>`,
    );
    addRel(
      ctx,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
      'settings.xml',
    );
  }

  // Word freezes if settings.xml declares footnotePr/endnotePr without the
  // corresponding part (separator ids -1/0). Emit those parts whenever the
  // opaque settings reference them, even if the document has no user notes.
  const settingsXmlText = opaqueSettingsText(opaqueByPath.get('word/settings.xml'));
  const settingsWantsFootnotes =
    settingsXmlText !== undefined && settingsXmlText.includes('footnotePr');
  const settingsWantsEndnotes =
    settingsXmlText !== undefined && settingsXmlText.includes('endnotePr');
  const writeFootnotes =
    doc.footnotes.length > 0 || settingsWantsFootnotes || doc.footnotesSpecialXml !== undefined;
  const writeEndnotes =
    doc.endnotes.length > 0 || settingsWantsEndnotes || doc.endnotesSpecialXml !== undefined;

  if (writeFootnotes) {
    writeText(
      entries,
      'word/footnotes.xml',
      notesXml(doc.footnotes, 'footnote', ctx, doc.footnotesSpecialXml),
    );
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
    writeText(
      entries,
      'word/endnotes.xml',
      notesXml(doc.endnotes, 'endnote', ctx, doc.endnotesSpecialXml),
    );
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

  // Opaque parts (charts, themes, embedded fonts, SmartArt diagrams, stylesWithEffects, customXml, settings/fontTable rels…)
  const KNOWN_OPAQUE: Record<string, { ct: string; relType?: string; relScope?: 'root' | 'document' }> = {
    'word/settings.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
      relType: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
      relScope: 'document',
    },
    'word/fontTable.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml',
      relType: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable',
      relScope: 'document',
    },
    'word/webSettings.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.wordprocessingml.webSettings+xml',
      relType: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/webSettings',
      relScope: 'document',
    },
    'word/theme/theme1.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.theme+xml',
      relType: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
      relScope: 'document',
    },
    'word/stylesWithEffects.xml': {
      ct: 'application/vnd.ms-word.stylesWithEffects+xml',
      relType: 'http://schemas.microsoft.com/office/2007/relationships/stylesWithEffects',
      relScope: 'document',
    },
    'word/commentsExtended.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml',
      relType: 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended',
      relScope: 'document',
    },
    'word/commentsIds.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsIds+xml',
      relType: 'http://schemas.microsoft.com/office/2016/09/relationships/commentsIds',
      relScope: 'document',
    },
    'word/people.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.wordprocessingml.people+xml',
      relType: 'http://schemas.microsoft.com/office/2011/relationships/people',
      relScope: 'document',
    },
    'docProps/custom.xml': {
      ct: 'application/vnd.openxmlformats-officedocument.custom-properties+xml',
      relType: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties',
      relScope: 'root',
    },
  };

  // Track origRelId → live rId for document-scoped opaque parts (e.g. SmartArt diagramDrawing relId inside data*.xml).
  const docOpaqueRidMap = new Map<string, string>();
  const diagramDataPaths: string[] = [];

  for (const part of doc.opaqueParts ?? []) {
    if (part.path.startsWith('word/charts/') && entries[part.path] !== undefined) {
      // Already written by ensureChartPart (preserves chart edits).
      mark(report, 'preserved', 'embeddedObjects');
      continue;
    }
    entries[part.path] = decodeBase64(part.dataBase64);
    if (/^word\/diagrams\/data\d*\.xml$/i.test(part.path)) {
      diagramDataPaths.push(part.path);
    }

    // Track non-xml binary extensions (odttf, bin, emf, wmf, jpeg…) for [Content_Types].xml <Default>.
    const ext = part.path.split('.').pop()?.toLowerCase() ?? '';
    if (ext !== '' && ext !== 'xml' && ext !== 'rels') {
      ctx.extraDefaultExts.add(ext);
    }

    if (part.path.startsWith('word/charts/') || part.path.startsWith('word/embeddings/') || part.path.startsWith('word/diagrams/')) {
      mark(report, 'preserved', 'embeddedObjects');
    }

    const known = KNOWN_OPAQUE[part.path];
    const overrideCt =
      part.contentType ??
      known?.ct ??
      (part.path.startsWith('word/charts/')
        ? 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
        : undefined);
    if (overrideCt !== undefined && !part.path.endsWith('.rels')) {
      const partNameAttr = `PartName="/${part.path}"`;
      if (!ctx.contentTypes.some((c) => c.includes(partNameAttr))) {
        ctx.contentTypes.push(
          `<Override PartName="/${escapeXml(part.path)}" ContentType="${escapeXml(overrideCt)}"/>`,
        );
      }
    }

    const relScope = part.relScope ?? known?.relScope;
    const relType = part.relType ?? known?.relType;
    if (
      relType !== undefined &&
      part.path !== 'word/styles.xml' &&
      part.path !== 'word/numbering.xml'
    ) {
      if (relScope === 'document' && part.path.startsWith('word/')) {
        const target = part.path.slice('word/'.length);
        const liveRid = getOrAddDocRel(ctx, relType, target);
        if (part.origRelId !== undefined && part.origRelId !== liveRid) {
          docOpaqueRidMap.set(part.origRelId, liveRid);
        }
      } else if (relScope === 'root') {
        if (!ctx.rootRels.some((r) => r.target === part.path && r.type === relType)) {
          ctx.rootRels.push({
            id: `rId${String(ctx.rootRels.length + 1)}`,
            type: relType,
            target: part.path,
          });
        }
      }
    }
  }

  // Remap SmartArt <dsp:dataModelExt relId="..."/> references inside word/diagrams/data*.xml via DOM.
  if (docOpaqueRidMap.size > 0 && diagramDataPaths.length > 0) {
    for (const dataPath of diagramDataPaths) {
      const raw = entries[dataPath];
      if (raw === undefined) continue;
      try {
        const xmlText = new TextDecoder('utf-8').decode(raw);
        const dom = parseXml(xmlText);
        let changed = false;
        for (const ext of descendants(dom, 'dataModelExt')) {
          const oldId = attr(ext, 'relId');
          const mapped = oldId !== undefined ? docOpaqueRidMap.get(oldId) : undefined;
          if (mapped !== undefined) {
            ext.setAttribute('relId', mapped);
            changed = true;
          }
        }
        if (changed) {
          writeText(entries, dataPath, serializeXml(dom));
        }
      } catch {
        /* keep original diagram data bytes */
      }
    }
  }

  writeText(entries, '[Content_Types].xml', contentTypesXml(ctx, mediaExt));
  writeText(entries, 'word/_rels/document.xml.rels', relsXml(ctx.rels));
  writeText(entries, '_rels/.rels', relsXml(ctx.rootRels));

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

function addActiveRel(
  ctx: WriteContext,
  type: string,
  target: string,
  targetMode?: string,
): string {
  if (ctx.partRels !== undefined) {
    const id = `rId${String(ctx.partRels.length + 1)}`;
    ctx.partRels.push({ id, type, target, targetMode });
    return id;
  }
  return addRel(ctx, type, target, targetMode);
}

function getOrAddHyperlinkRel(ctx: WriteContext, link: string): string {
  const map = ctx.partRels !== undefined ? (ctx.partHyperlinkRels ??= new Map()) : ctx.hyperlinkRels;
  const existing = map.get(link);
  if (existing !== undefined) return existing;
  const rid = addActiveRel(
    ctx,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
    link,
    'External',
  );
  map.set(link, rid);
  return rid;
}

function getOrAddMediaRel(ctx: WriteContext, mediaId: string, doc: DocumentModel): string | undefined {
  const media = doc.media.find((m) => m.id === mediaId);
  if (media === undefined) return undefined;
  const ext = media.extension ?? extensionFor(media.contentType);
  let mediaPath = ctx.mediaPathById.get(mediaId);
  if (mediaPath === undefined) {
    ctx.mediaIndex += 1;
    mediaPath = `media/image${String(ctx.mediaIndex)}.${ext}`;
    ctx.mediaPathById.set(mediaId, mediaPath);
    ctx.entries[`word/${mediaPath}`] = decodeBase64(media.dataBase64);
  }
  const imageType = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
  if (ctx.partRels !== undefined) {
    const partMap = (ctx.partMediaRidById ??= new Map());
    const existing = partMap.get(mediaId);
    if (existing !== undefined) return existing;
    const rid = addActiveRel(ctx, imageType, mediaPath);
    partMap.set(mediaId, rid);
    return rid;
  }
  const existing = ctx.mediaRidById.get(mediaId);
  if (existing !== undefined) return existing;
  const rid = addRel(ctx, imageType, mediaPath);
  ctx.mediaRidById.set(mediaId, rid);
  return rid;
}

function getOrAddDocRel(
  ctx: WriteContext,
  type: string,
  target: string,
  targetMode?: string,
): string {
  const existing = ctx.rels.find(
    (r) => r.type === type && r.target === target && r.targetMode === targetMode,
  );
  if (existing !== undefined) return existing.id;
  return addRel(ctx, type, target, targetMode);
}

function getOrAddActiveRel(
  ctx: WriteContext,
  type: string,
  target: string,
  targetMode?: string,
): string {
  const list = ctx.partRels ?? ctx.rels;
  const existing = list.find(
    (r) => r.type === type && r.target === target && r.targetMode === targetMode,
  );
  if (existing !== undefined) return existing.id;
  return addActiveRel(ctx, type, target, targetMode);
}

/** Remaps raw XML relationship ids (`r:id`, `r:embed`, `r:link`, `r:dm`/`lo`/`qs`/`cs`, `o:relid`) to live rIds. */
function remapRawXmlRels(
  xml: string,
  rawRels: Record<string, RawRelInfo> | undefined,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  if (rawRels === undefined) return xml;
  const idMap = new Map<string, string>();
  for (const [oldId, info] of Object.entries(rawRels)) {
    if (info.kind === 'hyperlink') {
      idMap.set(oldId, getOrAddHyperlinkRel(ctx, info.target));
    } else if (info.kind === 'image' && info.mediaId !== undefined) {
      const rid = getOrAddMediaRel(ctx, info.mediaId, doc);
      if (rid !== undefined) idMap.set(oldId, rid);
    } else if (info.kind === 'oleObject') {
      const relType =
        info.relType ??
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject';
      idMap.set(oldId, getOrAddActiveRel(ctx, relType, info.target, info.targetMode));
    } else if (info.kind === 'diagram') {
      const relType =
        info.relType ??
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData';
      idMap.set(oldId, getOrAddActiveRel(ctx, relType, info.target, info.targetMode));
    } else if (info.relType !== undefined) {
      idMap.set(oldId, getOrAddActiveRel(ctx, info.relType, info.target, info.targetMode));
    }
  }
  if (idMap.size === 0) return xml;
  return xml.replace(
    /\b(r:(?:id|embed|link|dm|lo|qs|cs)|o:relid)="([^"]+)"/g,
    (full, attrName: string, oldId: string) => {
      const mapped = idMap.get(oldId);
      return mapped !== undefined ? `${attrName}="${escapeXml(mapped)}"` : full;
    },
  );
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
    `<w:document ${OOXML_NAMESPACES}>` +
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
  return addActiveRel(
    ctx,
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
    relTarget,
  );
}

function chartRunInner(block: ChartBlock, ctx: WriteContext): string {
  const chartRid = ensureChartPart(block, ctx);
  if (block.rawDrawingXml !== undefined && block.chartPartBase64 !== undefined) {
    // Remap chart rId (and any other raw rels inside the drawing) while keeping exact anchor/size.
    const chartRelEntry = Object.entries(block.rawRels ?? {}).find(
      ([, info]) => info.target.includes('charts/') || (info.relType?.includes('/chart') ?? false),
    );
    let xml = remapRawXmlRels(block.rawDrawingXml, block.rawRels, ctx, ctx.doc);
    if (chartRelEntry !== undefined) {
      xml = xml.replace(
        new RegExp(`\\br:id="${escapeXml(chartRelEntry[0])}"`, 'g'),
        `r:id="${escapeXml(chartRid)}"`,
      );
    }
    return `<w:r>${xml}</w:r>`;
  }
  return `<w:r>${chartDrawingXml(block, chartRid, nextDrawingId(ctx))}</w:r>`;
}

function chartParagraph(block: ChartBlock, ctx: WriteContext): string {
  const pPr = block.paragraphPPrRawXml ?? '';
  return `<w:p>${pPr}${chartRunInner(block, ctx)}</w:p>`;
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
  if (paragraphXmlStr.includes('</w:pPr>')) {
    return paragraphXmlStr.replace('</w:pPr>', `${sectPrInner}</w:pPr>`);
  }
  return paragraphXmlStr.replace('<w:p>', `<w:p><w:pPr>${sectPrInner}</w:pPr>`);
}

function imageParagraph(
  block: Extract<Block, { type: 'image' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  const pPr = block.paragraphPPrRawXml ?? '';
  return `<w:p>${pPr}<w:r>${drawingForImage(block, ctx, doc)}</w:r></w:p>`;
}

function drawingForImage(
  block: Extract<Block, { type: 'image' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  if (
    block.rawDrawingXml !== undefined &&
    imageMatchesRawDrawing(block.rawDrawingXml, block)
  ) {
    mark(ctx.report, 'preserved', 'images');
    return remapRawXmlRels(block.rawDrawingXml, block.rawRels, ctx, doc);
  }
  const rid = getOrAddMediaRel(ctx, block.mediaId, doc);
  if (rid === undefined) {
    mark(ctx.report, 'degraded', 'images');
    return `<w:t>${escapeXml(`[image:${block.alt ?? block.mediaId}]`)}</w:t>`;
  }
  mark(ctx.report, 'preserved', 'images');
  return imageDrawingXml(block, rid, nextDrawingId(ctx));
}

function shapeParagraph(block: Extract<Block, { type: 'shape' }>, ctx: WriteContext): string {
  mark(ctx.report, 'preserved', 'images');
  const pPr = block.paragraphPPrRawXml ?? '';
  if (block.rawDrawingXml !== undefined && shapeMatchesRawDrawing(block.rawDrawingXml, block)) {
    return `<w:p>${pPr}<w:r>${remapRawXmlRels(block.rawDrawingXml, block.rawRels, ctx, ctx.doc)}</w:r></w:p>`;
  }
  return `<w:p>${pPr}<w:r>${shapeDrawingXml(block, (p) => paragraphXml(p, ctx, ctx.doc), nextDrawingId(ctx))}</w:r></w:p>`;
}

function textBoxParagraph(
  block: Extract<Block, { type: 'textBox' }>,
  ctx: WriteContext,
  doc: DocumentModel,
): string {
  mark(ctx.report, 'preserved', 'images');
  const pPr = block.paragraphPPrRawXml ?? '';
  const inner = block.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
  if (block.rawDrawingXml !== undefined) {
    const merged = replaceTextBoxContentInRawDrawing(block.rawDrawingXml, inner);
    if (merged !== undefined) {
      return `<w:p>${pPr}<w:r>${remapRawXmlRels(merged, block.rawRels, ctx, doc)}</w:r></w:p>`;
    }
  }
  return `<w:p>${pPr}<w:r>${textBoxDrawingXml(block, inner, nextDrawingId(ctx))}</w:r></w:p>`;
}

function buildPPrXml(p: Paragraph, ctx: WriteContext, doc: DocumentModel): string {
  const freshSectPr =
    p.sectionEndIndex !== undefined && doc.sections[p.sectionEndIndex] !== undefined
      ? sectPrXml(doc.sections[p.sectionEndIndex]!, ctx, doc)
      : undefined;

  if (p.pPrRawXml !== undefined) {
    const merged = mergePPrWithRaw(p.pPrRawXml, p, freshSectPr);
    if (merged !== undefined) {
      if (p.paragraphMarkRevision !== undefined) {
        mark(ctx.report, 'preserved', 'trackedChanges');
      }
      return merged;
    }
  }

  // ECMA-376 CT_PPr child order:
  // pStyle, keepNext, keepLines, widowControl, numPr, pBdr, shd, tabs, spacing, ind, jc, rPr, sectPr, pPrChange
  const pPr: string[] = [];
  if (p.styleId !== undefined) pPr.push(`<w:pStyle w:val="${escapeXml(p.styleId)}"/>`);
  if (p.keepNext === true) pPr.push('<w:keepNext/>');
  if (p.keepLines === true) pPr.push('<w:keepLines/>');
  if (p.widowControl === false) pPr.push('<w:widowControl w:val="0"/>');
  else if (p.widowControl === true) pPr.push('<w:widowControl/>');
  if (p.list !== undefined) {
    const numId = p.list.numId ?? (p.list.type === 'bullet' ? '1' : '2');
    pPr.push(
      `<w:numPr><w:ilvl w:val="${String(p.list.level)}"/><w:numId w:val="${escapeXml(numId)}"/></w:numPr>`,
    );
  }
  if (p.border !== undefined && p.border !== 'none') {
    if (p.border === 'bottom') {
      pPr.push('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="94A3B8"/></w:pBdr>');
    } else if (p.border === 'box') {
      const e = 'w:val="single" w:sz="6" w:space="6" w:color="94A3B8"';
      pPr.push(`<w:pBdr><w:top ${e}/><w:left ${e}/><w:bottom ${e}/><w:right ${e}/></w:pBdr>`);
    } else if (p.border === 'left-accent') {
      pPr.push('<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="1D4ED8"/></w:pBdr>');
    }
  }
  if (p.shading !== undefined && /^[0-9A-Fa-f]{6}$/.test(p.shading)) {
    pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(p.shading.toUpperCase())}"/>`);
  }
  if (p.tabs !== undefined && p.tabs.length > 0) {
    const tabItems = p.tabs
      .map((t) => {
        const leaderAttr =
          t.leader !== undefined && t.leader !== 'none'
            ? ` w:leader="${escapeXml(t.leader)}"`
            : '';
        return `<w:tab w:val="${escapeXml(t.align)}"${leaderAttr} w:pos="${String(Math.round(t.posTwips))}"/>`;
      })
      .join('');
    pPr.push(`<w:tabs>${tabItems}</w:tabs>`);
  }
  if (p.spacing !== undefined) {
    const attrs: string[] = [];
    if (p.spacing.before !== undefined) attrs.push(`w:before="${String(p.spacing.before)}"`);
    if (p.spacing.after !== undefined) attrs.push(`w:after="${String(p.spacing.after)}"`);
    if (p.spacing.line !== undefined) attrs.push(`w:line="${String(p.spacing.line)}"`);
    if (p.spacing.lineRule !== undefined) attrs.push(`w:lineRule="${p.spacing.lineRule}"`);
    if (attrs.length > 0) pPr.push(`<w:spacing ${attrs.join(' ')}/>`);
  }
  if (p.indent !== undefined) {
    const attrs: string[] = [];
    if (p.indent.left !== undefined) attrs.push(`w:left="${String(p.indent.left)}"`);
    if (p.indent.right !== undefined) attrs.push(`w:right="${String(p.indent.right)}"`);
    if (p.indent.firstLine !== undefined) attrs.push(`w:firstLine="${String(p.indent.firstLine)}"`);
    if (attrs.length > 0) pPr.push(`<w:ind ${attrs.join(' ')}/>`);
  }
  if (p.align !== undefined) pPr.push(`<w:jc w:val="${alignVal(p.align)}"/>`);
  if (p.pPrRPrXml !== undefined) {
    pPr.push(p.pPrRPrXml);
  } else if (p.paragraphMarkRevision?.rawXml !== undefined) {
    pPr.push(p.paragraphMarkRevision.rawXml);
    mark(ctx.report, 'preserved', 'trackedChanges');
  }
  if (freshSectPr !== undefined) {
    pPr.push(freshSectPr);
  }
  if (p.pPrChangeXml !== undefined) {
    pPr.push(
      p.pPrChangeXml.startsWith('<w:pPrChange')
        ? p.pPrChangeXml
        : `<w:pPrChange>${p.pPrChangeXml}</w:pPrChange>`,
    );
  }
  return pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
}

function paragraphXml(p: Paragraph, ctx: WriteContext, doc: DocumentModel): string {
  if (p.bodyXml !== undefined) {
    mark(ctx.report, 'preserved', 'fields');
    const pPrOut = buildPPrXml(p, ctx, doc);
    const remappedBody = remapRawXmlRels(p.bodyXml, p.rawRels, ctx, doc);
    return `<w:p>${pPrOut}${remappedBody}</w:p>`;
  }

  const pPrXml = buildPPrXml(p, ctx, doc);
  const runs = paragraphRunsXml(p.runs, ctx, doc);
  const formField =
    p.formField !== undefined && p.runs.length > 0 ? formFieldRunsXml(p.formField) : '';

  // Emit paragraph-level bookmarks (e.g. from TOC/Caption helpers) not already on runs.
  const runBookmarks = new Set<string>();
  for (const r of p.runs) {
    for (const bm of r.bookmarkStart ?? []) runBookmarks.add(bm);
  }
  const extraBookmarks: string[] = [];
  if (p.bookmark !== undefined && !runBookmarks.has(p.bookmark)) {
    extraBookmarks.push(p.bookmark);
  }
  for (const bm of p.bookmarks ?? []) {
    if (!runBookmarks.has(bm) && !extraBookmarks.includes(bm)) {
      extraBookmarks.push(bm);
    }
  }
  if (extraBookmarks.length > 0) {
    const starts: string[] = [];
    const ends: string[] = [];
    for (const name of extraBookmarks) {
      let id = ctx.bookmarkIdByName.get(name);
      if (id === undefined) {
        id = String(ctx.bookmarkId);
        ctx.bookmarkId += 1;
        ctx.bookmarkIdByName.set(name, id);
      }
      starts.push(`<w:bookmarkStart w:id="${id}" w:name="${escapeXml(name)}"/>`);
      ends.push(`<w:bookmarkEnd w:id="${id}"/>`);
    }
    return `<w:p>${pPrXml}${starts.join('')}${formField}${runs}${ends.join('')}</w:p>`;
  }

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
    run.rPrRawXml ?? '',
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
    if (run.breakClear !== undefined) {
      contentNodes.push(`<w:br w:type="textWrapping" w:clear="${run.breakClear}"/>`);
    } else {
      const brType =
        run.break === 'page' ? 'page' : run.break === 'column' ? 'column' : undefined;
      contentNodes.push(
        brType !== undefined ? `<w:br w:type="${brType}"/>` : '<w:br/>',
      );
    }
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

/** Field + revision + hyperlink + plain runs (used inside w:hyperlink or w:ins/w:del). */
function runsXmlInner(
  runs: Run[],
  ctx: WriteContext,
  doc: DocumentModel,
  insideDelete = false,
  allowLinks = false,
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
      if (allowLinks && fieldRun.link !== undefined) {
        parts.push(hyperlinkRunsXml(fieldRun.link, [{ ...fieldRun, field: undefined }], ctx, doc, insideDelete));
      } else {
        parts.push(runXml({ ...fieldRun, field: undefined }, ctx, doc, insideDelete));
      }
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
    if (allowLinks) {
      const link = runs[i]?.link;
      if (link !== undefined) {
        const group: Run[] = [];
        while (i < runs.length && runs[i]?.link === link) {
          const r = runs[i];
          if (r !== undefined) group.push(r);
          i++;
        }
        parts.push(hyperlinkRunsXml(link, group, ctx, doc, insideDelete));
        continue;
      }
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
      if (fieldRun.link !== undefined) {
        parts.push(hyperlinkRunsXml(fieldRun.link, [{ ...fieldRun, field: undefined }], ctx, doc));
      } else {
        parts.push(runXml({ ...fieldRun, field: undefined }, ctx, doc));
      }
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

function allocateRevisionXmlId(ctx: WriteContext, revisionId: string): string {
  const existing = ctx.revisionNumericIds.get(revisionId);
  if (existing !== undefined) return existing;
  const preferred = revisionId.replace(/\D/g, '');
  const usedValues = new Set(ctx.revisionNumericIds.values());
  let candidate = preferred.length > 0 && !usedValues.has(preferred)
    ? preferred
    : String(ctx.nextRevisionNumericId);
  while (usedValues.has(candidate)) {
    ctx.nextRevisionNumericId += 1;
    candidate = String(ctx.nextRevisionNumericId);
  }
  ctx.revisionNumericIds.set(revisionId, candidate);
  return candidate;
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
    true,
  );
  const author = escapeXml(rev?.author ?? 'PageForge');
  const date = escapeXml(rev?.dateIso ?? new Date().toISOString());
  const id = escapeXml(allocateRevisionXmlId(ctx, revisionId));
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
  insideDelete = false,
): string {
  const inner = runsXmlInner(
    runs.map((r) => ({ ...r, link: undefined })),
    ctx,
    doc,
    insideDelete,
    false,
  );
  mark(ctx.report, 'preserved', 'hyperlinks');
  if (link.startsWith('#')) {
    return `<w:hyperlink w:anchor="${escapeXml(link.slice(1))}">${inner}</w:hyperlink>`;
  }
  const rid = getOrAddHyperlinkRel(ctx, link);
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
  const bmPrefix = bookmarkBits.join('');
  if (
    bmPrefix.length > 0 &&
    run.text === '' &&
    run.drawing === undefined &&
    run.field === undefined &&
    run.tab !== true &&
    run.break === undefined &&
    run.noteRef === undefined &&
    run.commentRef === undefined &&
    run.rawXml === undefined
  ) {
    return bmPrefix;
  }

  if (run.commentRef !== undefined) {
    const id = run.commentRef.id.replace(/\D/g, '') || '0';
    if (run.commentRef.edge === 'start') {
      return `${bmPrefix}<w:commentRangeStart w:id="${id}"/>`;
    }
    if (run.commentRef.edge === 'end') {
      return `${bmPrefix}<w:commentRangeEnd w:id="${id}"/>`;
    }
    return `${bmPrefix}<w:r><w:commentReference w:id="${id}"/></w:r>`;
  }

  if (run.opaqueBlock === true && run.rawXml !== undefined) {
    mark(ctx.report, 'preserved', 'fields');
    return `${bmPrefix}${remapRawXmlRels(run.rawXml, run.rawRels, ctx, doc)}`;
  }
  if (run.rawXml !== undefined && run.rawXml.includes('oMath')) {
    return `${bmPrefix}${run.rawXml}`;
  }
  if (run.rawXml !== undefined && run.rawXml.includes('fldSimple')) {
    return `${bmPrefix}${remapRawXmlRels(run.rawXml, run.rawRels, ctx, doc)}`;
  }
  if (run.rawXml !== undefined && (run.rawXml.includes('<w:sdt') || run.rawXml.includes(':sdt'))) {
    mark(ctx.report, 'preserved', 'fields');
    return `${bmPrefix}${remapRawXmlRels(run.rawXml, run.rawRels, ctx, doc)}`;
  }
  if (run.rawXml !== undefined && run.rawXml.includes('AlternateContent')) {
    mark(ctx.report, 'preserved', 'images');
    const rPr = rPrXmlFromRun(run, insideDelete);
    return `${bmPrefix}<w:r>${rPr}${remapRawXmlRels(run.rawXml, run.rawRels, ctx, doc)}</w:r>`;
  }
  if (
    run.rawXml !== undefined &&
    (run.rawXml.includes(':object') ||
      run.rawXml.includes(':pict') ||
      run.rawXml.includes(':drawing') ||
      run.rawXml.includes(':sym') ||
      run.rawXml.includes(':noBreakHyphen') ||
      run.rawXml.includes(':softHyphen') ||
      run.rawXml.includes(':cr'))
  ) {
    if (run.rawXml.includes(':object') || run.rawXml.includes('dgm:')) {
      mark(ctx.report, 'preserved', 'embeddedObjects');
    } else if (run.rawXml.includes(':pict') || run.rawXml.includes(':drawing')) {
      mark(ctx.report, 'preserved', 'images');
    }
    const rPr = rPrXmlFromRun(run, insideDelete);
    return `${bmPrefix}<w:r>${rPr}${remapRawXmlRels(run.rawXml, run.rawRels, ctx, doc)}</w:r>`;
  }

  if (run.drawing !== undefined) {
    const d = run.drawing;
    if (d.type === 'image') return `${bmPrefix}<w:r>${drawingForImage(d, ctx, doc)}</w:r>`;
    if (d.type === 'shape') {
      mark(ctx.report, 'preserved', 'images');
      if (d.rawDrawingXml !== undefined && shapeMatchesRawDrawing(d.rawDrawingXml, d)) {
        return `${bmPrefix}<w:r>${remapRawXmlRels(d.rawDrawingXml, d.rawRels, ctx, doc)}</w:r>`;
      }
      return `${bmPrefix}<w:r>${shapeDrawingXml(d, (p) => paragraphXml(p, ctx, doc), nextDrawingId(ctx))}</w:r>`;
    }
    if (d.type === 'textBox') {
      mark(ctx.report, 'preserved', 'images');
      const inner = d.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
      if (d.rawDrawingXml !== undefined) {
        const merged = replaceTextBoxContentInRawDrawing(d.rawDrawingXml, inner);
        if (merged !== undefined) {
          return `${bmPrefix}<w:r>${remapRawXmlRels(merged, d.rawRels, ctx, doc)}</w:r>`;
        }
      }
      return `${bmPrefix}<w:r>${textBoxDrawingXml(d, inner, nextDrawingId(ctx))}</w:r>`;
    }
    if (d.type === 'chart') {
      mark(ctx.report, 'preserved', 'embeddedObjects');
      return `${bmPrefix}${chartRunInner(d, ctx)}`;
    }
  }

  const rPrXml = rPrXmlFromRun(run, insideDelete);

  if (run.field !== undefined) {
    if (run.field.instruction === 'OMATH' && run.rawXml !== undefined) return `${bmPrefix}${run.rawXml}`;
    if (run.field.result !== undefined && run.text.length === 0 && run.tab !== true) {
      return (
        bmPrefix +
        fieldOpenXml(run.field, rPrXml) +
        `<w:r>${rPrXml}${fieldResultContentXml(run.field.result)}</w:r>` +
        fieldEndXml(run.field)
      );
    }
  }

  if (run.noteRef !== undefined) {
    const tag = run.noteRef.kind === 'footnote' ? 'footnoteReference' : 'endnoteReference';
    const id = run.noteRef.id.replace(/\D/g, '') || '1';
    return `${bmPrefix}<w:r>${rPrXml}<w:${tag} w:id="${escapeXml(id)}"/></w:r>`;
  }

  const contentNodes = runContentNodesXml(run, insideDelete);
  return `${bmPrefix}<w:r>${rPrXml}${contentNodes}</w:r>`;
}

function rPrXmlFromRun(run: Run, insideDelete = false): string {
  const inDel = runIsDeleted(run, insideDelete);
  if (run.rPrRawXml !== undefined) {
    const merged = mergeRPrWithRaw(run.rPrRawXml, run, inDel);
    if (merged !== undefined) return merged;
  }
  // ECMA-376 CT_RPr child order:
  // rFonts, b, i, caps, smallCaps, strike, dstrike, color, sz, szCs, highlight, u, shd, vertAlign, rPrChange
  const rPr: string[] = [];
  if (run.font !== undefined) {
    rPr.push(
      `<w:rFonts w:ascii="${escapeXml(run.font)}" w:hAnsi="${escapeXml(run.font)}"/>`,
    );
  }
  if (run.bold === true) rPr.push('<w:b/>');
  if (run.italic === true) rPr.push('<w:i/>');
  if (run.caps === true) rPr.push('<w:caps/>');
  if (run.smallCaps === true) rPr.push('<w:smallCaps/>');
  if (run.strike === true && !inDel) rPr.push('<w:strike/>');
  if (run.doubleStrike === true && !inDel) rPr.push('<w:dstrike/>');
  if (run.color !== undefined) {
    rPr.push(`<w:color w:val="${escapeXml(run.color)}"/>`);
  }
  if (run.sizePt !== undefined) {
    rPr.push(`<w:sz w:val="${String(Math.round(run.sizePt * 2))}"/>`);
    rPr.push(`<w:szCs w:val="${String(Math.round(run.sizePt * 2))}"/>`);
  }
  if (run.highlight !== undefined) {
    rPr.push(`<w:highlight w:val="${escapeXml(run.highlight)}"/>`);
  }
  if (run.underline === true) rPr.push('<w:u w:val="single"/>');
  if (run.shading !== undefined) {
    rPr.push(
      `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(run.shading)}"/>`,
    );
  }
  if (run.vertAlign === 'superscript') {
    rPr.push('<w:vertAlign w:val="superscript"/>');
  } else if (run.vertAlign === 'subscript') {
    rPr.push('<w:vertAlign w:val="subscript"/>');
  }
  if (run.rPrChangeXml !== undefined) {
    rPr.push(run.rPrChangeXml);
  }
  return rPr.length > 0 ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
}

function buildTableBordersXml(table: Table): string | undefined {
  if (table.borderStyle === undefined) return undefined;
  const kind = table.borderKind ?? 'single';
  const color =
    table.borderColor !== undefined && /^[0-9A-Fa-f]{6}$/.test(table.borderColor)
      ? table.borderColor.toUpperCase()
      : table.borderStyle === 'outer' || table.borderStyle === 'header'
        ? '1F2937'
        : 'D0D7DE';
  const sz = Math.max(
    2,
    Math.min(
      48,
      Math.round((table.borderSizePt ?? (table.borderStyle === 'outer' ? 1 : 0.5)) * 8),
    ),
  );
  const edge = `w:val="${escapeXml(kind)}" w:sz="${String(sz)}" w:space="0" w:color="${escapeXml(color)}"`;
  const none = 'w:val="none" w:sz="0" w:space="0" w:color="auto"';
  if (table.borderStyle === 'grid') {
    return `<w:tblBorders><w:top ${edge}/><w:left ${edge}/><w:bottom ${edge}/><w:right ${edge}/><w:insideH ${edge}/><w:insideV ${edge}/></w:tblBorders>`;
  }
  if (table.borderStyle === 'outer') {
    return `<w:tblBorders><w:top ${edge}/><w:left ${edge}/><w:bottom ${edge}/><w:right ${edge}/><w:insideH ${none}/><w:insideV ${none}/></w:tblBorders>`;
  }
  if (table.borderStyle === 'horizontal') {
    return `<w:tblBorders><w:top ${edge}/><w:left ${none}/><w:bottom ${edge}/><w:right ${none}/><w:insideH ${edge}/><w:insideV ${none}/></w:tblBorders>`;
  }
  if (table.borderStyle === 'header') {
    return `<w:tblBorders><w:top ${edge}/><w:left ${none}/><w:bottom ${edge}/><w:right ${none}/><w:insideH ${none}/><w:insideV ${none}/></w:tblBorders>`;
  }
  if (table.borderStyle === 'none') {
    return `<w:tblBorders><w:top ${none}/><w:left ${none}/><w:bottom ${none}/><w:right ${none}/><w:insideH ${none}/><w:insideV ${none}/></w:tblBorders>`;
  }
  return undefined;
}

function tableXml(table: Table, ctx: WriteContext, doc: DocumentModel): string {
  let tblPr: string | undefined;
  if (table.tblPrRawXml !== undefined) {
    tblPr = mergeTblPrWithRaw(table.tblPrRawXml, table, buildTableBordersXml);
  }
  if (tblPr === undefined) {
    const tblPrBits: string[] = [];
    if (table.styleId !== undefined) {
      tblPrBits.push(`<w:tblStyle w:val="${escapeXml(table.styleId)}"/>`);
    }
    if (table.widthTwips !== undefined) {
      tblPrBits.push(`<w:tblW w:w="${String(table.widthTwips)}" w:type="dxa"/>`);
    } else {
      tblPrBits.push(`<w:tblW w:w="0" w:type="auto"/>`);
    }
    const bordersXml = buildTableBordersXml(table);
    if (bordersXml !== undefined) tblPrBits.push(bordersXml);
    tblPr = `<w:tblPr>${tblPrBits.join('')}</w:tblPr>`;
  }

  let tblGrid = '<w:tblGrid/>';
  if (table.tblGridRawXml !== undefined) {
    tblGrid = table.tblGridRawXml;
  } else if (table.columnWidthsTwips !== undefined && table.columnWidthsTwips.length > 0) {
    tblGrid = `<w:tblGrid>${table.columnWidthsTwips
      .map((w) => `<w:gridCol w:w="${String(w)}"/>`)
      .join('')}</w:tblGrid>`;
  }

  const rows = table.rows
    .map((row) => {
      let trPr =
        row.trPrRawXml !== undefined ? mergeTrPrWithRaw(row.trPrRawXml, row) : undefined;
      if (trPr === undefined) {
        // ECMA-376 CT_TrPr order: cantSplit, trHeight, tblHeader
        const trPrBits: string[] = [];
        if (row.cantSplit === true) trPrBits.push('<w:cantSplit/>');
        if (row.heightTwips !== undefined) {
          trPrBits.push(`<w:trHeight w:val="${String(row.heightTwips)}"/>`);
        }
        if (row.isHeader === true) trPrBits.push('<w:tblHeader/>');
        trPr = trPrBits.length > 0 ? `<w:trPr>${trPrBits.join('')}</w:trPr>` : '';
      }
      const cells = row.cells.map((cell) => tableCellXml(cell, ctx, doc)).join('');
      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join('');
  mark(ctx.report, 'preserved', 'tables');
  return `<w:tbl>${tblPr}${tblGrid}${rows}</w:tbl>`;
}

function tableCellXml(cell: TableCell, ctx: WriteContext, doc: DocumentModel): string {
  let tcPrXml =
    cell.tcPrRawXml !== undefined ? mergeTcPrWithRaw(cell.tcPrRawXml, cell) : undefined;
  if (tcPrXml === undefined) {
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
    tcPrXml = tcPr.length > 0 ? `<w:tcPr>${tcPr.join('')}</w:tcPr>` : '<w:tcPr/>';
  }
  const inner =
    cell.blocks.length > 0
      ? cell.blocks.map((b) => blockXml(b, ctx, doc)).join('')
      : '<w:p/>';
  return `<w:tc>${tcPrXml}${inner}</w:tc>`;
}

function vmlWatermarkParagraphXml(
  watermark: NonNullable<Section['pageSetup']['watermark']>,
  seq: number,
): string {
  const text = escapeXml(watermark.text ?? '');
  const color = escapeXml((watermark.color ?? 'C0C0C0').replace(/^#/, ''));
  const font = escapeXml(watermark.font ?? 'Calibri');
  const rawRot = watermark.rotationDeg ?? -45;
  const rot = ((rawRot % 360) + 360) % 360;
  const opacity = Math.max(0.05, Math.min(1, watermark.opacity ?? 0.35)).toFixed(2);
  const objId = `PowerPlusWaterMarkObject${String(seq)}`;
  const spid = `_x0000_s${String(2048 + seq)}`;
  return (
    `<w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:pict>` +
    `<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e">` +
    `<v:formulas>` +
    `<v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/>` +
    `<v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/>` +
    `<v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/>` +
    `<v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/>` +
    `<v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/>` +
    `</v:formulas>` +
    `<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/>` +
    `<v:textpath on="t" fitshape="t"/>` +
    `<v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles>` +
    `<o:lock v:ext="edit" text="t" shapetype="t"/>` +
    `</v:shapetype>` +
    `<v:shape id="${objId}" o:spid="${spid}" type="#_x0000_t136" ` +
    `style="position:absolute;margin-left:0;margin-top:0;width:468pt;height:117pt;rotation:${String(rot)};z-index:-251658240;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" ` +
    `o:allowincell="f" fillcolor="#${color}" stroked="f">` +
    `<v:fill opacity="${opacity}"/>` +
    `<v:textpath style="font-family:&quot;${font}&quot;;font-size:1pt" string="${text}"/>` +
    `</v:shape></w:pict></w:r></w:p>`
  );
}

function writeHeaderFooterPart(
  ctx: WriteContext,
  kind: 'header' | 'footer',
  hf: HeaderFooter,
  doc: DocumentModel,
  watermark?: Section['pageSetup']['watermark'],
): string {
  if (kind === 'header') ctx.headerIndex += 1;
  else ctx.footerIndex += 1;
  const index = kind === 'header' ? ctx.headerIndex : ctx.footerIndex;
  const path = `${kind}${String(index)}.xml`;
  const savedPartRels = ctx.partRels;
  const savedPartMedia = ctx.partMediaRidById;
  const savedPartLinks = ctx.partHyperlinkRels;
  ctx.partRels = [];
  ctx.partMediaRidById = new Map();
  ctx.partHyperlinkRels = new Map();
  const hasTextWatermark =
    kind === 'header' &&
    watermark?.kind === 'text' &&
    (watermark.text ?? '').trim() !== '';
  const bodyBlocksXml = hf.blocks.map((b) => blockXml(b, ctx, doc)).join('');
  const wmXml = hasTextWatermark ? vmlWatermarkParagraphXml(watermark, index) : '';
  const inner = `${wmXml}${bodyBlocksXml}` || '<w:p/>';
  if (ctx.partRels.length > 0) {
    writeText(ctx.entries, `word/_rels/${path}.rels`, relsXml(ctx.partRels));
  }
  ctx.partRels = savedPartRels;
  ctx.partMediaRidById = savedPartMedia;
  ctx.partHyperlinkRels = savedPartLinks;
  const root = kind === 'header' ? 'hdr' : 'ftr';
  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:${root} ${OOXML_NAMESPACES}>` +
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
  const hfRefs: string[] = [];
  const hasTextWatermark =
    setup.watermark?.kind === 'text' && (setup.watermark.text ?? '').trim() !== '';

  // 1. headerReference* — emit every defined header (even if titlePg is off, matching Word)
  if (section.header !== undefined || hasTextWatermark) {
    const rid = writeHeaderFooterPart(
      ctx,
      'header',
      section.header ?? { blocks: [] },
      doc,
      hasTextWatermark ? setup.watermark : undefined,
    );
    hfRefs.push(`<w:headerReference w:type="default" r:id="${rid}"/>`);
    if (section.header !== undefined) mark(ctx.report, 'preserved', 'headersFooters');
    if (hasTextWatermark) mark(ctx.report, 'preserved', 'watermark');
  }
  if (section.headerFirst !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'header', section.headerFirst, doc);
    hfRefs.push(`<w:headerReference w:type="first" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  if (section.headerEven !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'header', section.headerEven, doc);
    hfRefs.push(`<w:headerReference w:type="even" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  // 2. footerReference*
  if (section.footer !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'footer', section.footer, doc);
    hfRefs.push(`<w:footerReference w:type="default" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  if (section.footerFirst !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'footer', section.footerFirst, doc);
    hfRefs.push(`<w:footerReference w:type="first" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  if (section.footerEven !== undefined) {
    const rid = writeHeaderFooterPart(ctx, 'footer', section.footerEven, doc);
    hfRefs.push(`<w:footerReference w:type="even" r:id="${rid}"/>`);
    mark(ctx.report, 'preserved', 'headersFooters');
  }

  let freshPgBordersXml: string | undefined;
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
    if (borderBits !== '') freshPgBordersXml = `<w:pgBorders>${borderBits}</w:pgBorders>`;
  }

  let freshPgNumXml: string | undefined;
  if (setup.pageNumbering !== undefined) {
    const fmt = setup.pageNumbering.format ?? 'decimal';
    const start =
      setup.pageNumbering.start !== undefined
        ? ` w:start="${String(setup.pageNumbering.start)}"`
        : '';
    freshPgNumXml = `<w:pgNumType w:fmt="${fmt}"${start}/>`;
  }

  let freshColsXml: string | undefined;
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
    const sep = setup.columns.separator === true ? ' w:sep="1"' : '';
    if (
      setup.columns.equalWidth === false &&
      setup.columns.widthsTwips !== undefined &&
      setup.columns.widthsTwips.length > 0
    ) {
      const colKids = setup.columns.widthsTwips
        .map((w) => `<w:col w:w="${String(w)}"/>`)
        .join('');
      freshColsXml = `<w:cols${numAttr} w:space="${String(setup.columns.spaceTwips ?? 720)}"${eq}${sep}>${colKids}</w:cols>`;
    } else {
      freshColsXml = `<w:cols${numAttr} w:space="${String(setup.columns.spaceTwips ?? 720)}"${eq}${sep}/>`;
    }
  }

  if (setup.watermark !== undefined && !hasTextWatermark) {
    // Image watermarks (or empty text watermarks) are not emitted as VML WordArt.
    mark(ctx.report, 'degraded', 'watermark');
  }

  if (section.sectPrRawXml !== undefined) {
    const merged = mergeSectPrWithRaw(
      section.sectPrRawXml,
      section,
      hfRefs.join(''),
      freshPgBordersXml,
      freshPgNumXml,
      freshColsXml,
    );
    if (merged !== undefined) return merged;
  }

  const bits: string[] = [...hfRefs];
  // 5. type
  if (section.sectionType !== undefined) {
    bits.push(`<w:type w:val="${escapeXml(section.sectionType)}"/>`);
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
  if (freshPgBordersXml !== undefined) bits.push(freshPgBordersXml);
  if (freshPgNumXml !== undefined) bits.push(freshPgNumXml);
  if (freshColsXml !== undefined) bits.push(freshColsXml);
  if (section.titlePage === true) bits.push('<w:titlePg/>');
  if (setup.docGridLinePitch !== undefined) {
    bits.push(`<w:docGrid w:linePitch="${String(setup.docGridLinePitch)}"/>`);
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

const PART_XML_NS = OOXML_NAMESPACES;

function notesXml(
  notes: DocumentModel['footnotes'],
  tag: 'footnote' | 'endnote',
  ctx: WriteContext,
  specialXml?: string,
): string {
  const root = tag === 'footnote' ? 'footnotes' : 'endnotes';
  const savedPartRels = ctx.partRels;
  const savedPartMedia = ctx.partMediaRidById;
  const savedPartLinks = ctx.partHyperlinkRels;
  ctx.partRels = [];
  ctx.partMediaRidById = new Map();
  ctx.partHyperlinkRels = new Map();
  const usedIds = new Set<string>(['-1', '0']);
  let fallbackId = 1;
  const items = notes
    .map((note) => {
      const digits = note.id.replace(/\D/g, '');
      let id = digits.length > 0 && !usedIds.has(digits) ? digits : String(fallbackId);
      while (usedIds.has(id)) {
        fallbackId += 1;
        id = String(fallbackId);
      }
      usedIds.add(id);
      const inner =
        note.blocks.map((b) => blockXml(b, ctx, ctx.doc)).join('') || '<w:p/>';
      return `<w:${tag} w:id="${id}">${inner}</w:${tag}>`;
    })
    .join('');
  if (ctx.partRels.length > 0) {
    writeText(ctx.entries, `word/_rels/${root}.xml.rels`, relsXml(ctx.partRels));
  }
  ctx.partRels = savedPartRels;
  ctx.partMediaRidById = savedPartMedia;
  ctx.partHyperlinkRels = savedPartLinks;
  const special =
    specialXml !== undefined && specialXml.length > 0
      ? specialXml
      : `<w:${tag} w:id="-1" w:type="separator"><w:p/></w:${tag}>` +
        `<w:${tag} w:id="0" w:type="continuationSeparator"><w:p/></w:${tag}>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:${root} ${PART_XML_NS}>` +
    `${special}${items}</w:${root}>`
  );
}

function commentsXml(doc: DocumentModel, ctx: WriteContext): string {
  const savedPartRels = ctx.partRels;
  const savedPartMedia = ctx.partMediaRidById;
  const savedPartLinks = ctx.partHyperlinkRels;
  ctx.partRels = [];
  ctx.partMediaRidById = new Map();
  ctx.partHyperlinkRels = new Map();
  const usedIds = new Set<string>();
  let fallbackId = 0;
  const items = doc.comments
    .map((c) => {
      const digits = c.id.replace(/\D/g, '');
      let id = digits.length > 0 && !usedIds.has(digits) ? digits : String(fallbackId);
      while (usedIds.has(id)) {
        fallbackId += 1;
        id = String(fallbackId);
      }
      usedIds.add(id);
      const inner =
        c.blocks.map((b) => blockXml(b, ctx, doc)).join('') || '<w:p/>';
      return (
        `<w:comment w:id="${id}" w:author="${escapeXml(c.author)}" ` +
        `w:date="${escapeXml(c.dateIso)}" w:initials="${escapeXml(c.author.slice(0, 2))}">` +
        `${inner}</w:comment>`
      );
    })
    .join('');
  if (ctx.partRels.length > 0) {
    writeText(ctx.entries, 'word/_rels/comments.xml.rels', relsXml(ctx.partRels));
  }
  ctx.partRels = savedPartRels;
  ctx.partMediaRidById = savedPartMedia;
  ctx.partHyperlinkRels = savedPartLinks;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:comments ${PART_XML_NS}>${items}</w:comments>`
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
  const abstractsList =
    doc.numberingAbstracts !== undefined && doc.numberingAbstracts.length > 0
      ? doc.numberingAbstracts
      : [
          {
            abstractId: '0',
            levels: [{ ilvl: 0, numFmt: 'bullet', lvlText: '•', start: 1 }],
          },
          {
            abstractId: '1',
            levels: [{ ilvl: 0, numFmt: 'decimal', lvlText: '%1.', start: 1 }],
          },
        ];
  const instancesList =
    doc.numberingInstances !== undefined && doc.numberingInstances.length > 0
      ? doc.numberingInstances
      : [
          { numId: '1', abstractId: '0' },
          { numId: '2', abstractId: '1' },
        ];
  const abstracts = abstractsList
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
  const nums = instancesList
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
  const extras: string[] = [];
  if (doc.meta.subject !== undefined) {
    extras.push(`<dc:subject>${escapeXml(doc.meta.subject)}</dc:subject>`);
  }
  if (doc.meta.keywords !== undefined) {
    extras.push(`<cp:keywords>${escapeXml(doc.meta.keywords)}</cp:keywords>`);
  }
  if (doc.meta.language !== undefined) {
    extras.push(`<dc:language>${escapeXml(doc.meta.language)}</dc:language>`);
  }
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ` +
    `xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${title}</dc:title><dc:creator>${creator}</dc:creator>${extras.join('')}` +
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
  const allExts = new Set<string>([...mediaExt, ...ctx.extraDefaultExts]);
  for (const rawExt of allExts) {
    const ext = rawExt.toLowerCase();
    if (ext === 'rels' || ext === 'xml' || ext === '') continue;
    const ct =
      ext === 'png'
        ? 'image/png'
        : ext === 'jpeg' || ext === 'jpg'
          ? 'image/jpeg'
          : ext === 'gif'
            ? 'image/gif'
            : ext === 'svg'
              ? 'image/svg+xml'
              : ext === 'tif' || ext === 'tiff'
                ? 'image/tiff'
                : ext === 'emf'
                  ? 'image/x-emf'
                  : ext === 'wmf'
                    ? 'image/x-wmf'
                    : ext === 'odttf'
                      ? 'application/vnd.openxmlformats-officedocument.obfuscatedFont'
                      : ext === 'bin'
                        ? 'application/vnd.openxmlformats-officedocument.oleObject'
                        : ext === 'xlsx'
                          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                          : ext === 'vml'
                            ? 'application/vnd.openxmlformats-officedocument.vmlDrawing'
                            : `image/${ext}`;
    defaults.push(`<Default Extension="${escapeXml(ext)}" ContentType="${ct}"/>`);
  }
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `${defaults.join('')}${ctx.contentTypes.join('')}</Types>`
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
