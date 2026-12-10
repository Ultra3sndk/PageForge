/**
 * Reads a .docx package into a DocumentModel via a real OOXML DOM walk.
 */

import {
  BUILTIN_STYLES,
  DEFAULT_PAGE_SETUP,
  createEmptyDocument,
  type Align,
  type Block,
  type DocumentModel,
  type DrawingGeometry,
  type DrawingPosition,
  type ChartBlock,
  type EquationBlock,
  type FieldCode,
  type FormFieldBlock,
  type HeaderFooter,
  type ImageBlock,
  type NumberingAbstract,
  type NumberingInstance,
  type Paragraph,
  type RawRelInfo,
  type Revision,
  type Run,
  type Section,
  type ShapeBlock,
  type DocDefaults,
  type StyleDefinition,
  type Table,
  type TableCell,
  type TableRow,
  type TextBoxBlock,
  type Watermark,
  type WrapMode,
} from '@pageforge/model';

import { encodeBase64 } from './base64.js';
import { stripSectPrFromPPrXml } from './raw-merge.js';
import { emptyReport, mark, type CompatibilityReport } from './report.js';
import {
  attr,
  child,
  childElements,
  children,
  collectText,
  first,
  localName,
  numAttr,
  parseXml,
  serializeXml,
  type XmlDocument,
  type XmlElement,
  type XmlNode,
} from './xml.js';
import { readText, unzip, type ZipEntries } from './zip.js';

export interface ReadResult {
  document: DocumentModel;
  report: CompatibilityReport;
}

/** Raised when a .docx is password-protected / encrypted (OLE CFBF container). */
export class EncryptedDocumentError extends Error {
  readonly code = 'ENCRYPTED_DOCX' as const;
  constructor(message = 'Encrypted or password-protected .docx documents are not supported.') {
    super(message);
    this.name = 'EncryptedDocumentError';
  }
}

/** Detects OLE2 Compound File Binary magic (`D0 CF 11 E0 A1 B1 1A E1`), used by encrypted .docx. */
export function isOleCompoundFile(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

interface RelEntry {
  target: string;
  type: string;
  targetMode?: string;
}

interface ReadCtx {
  report: CompatibilityReport;
  entries: ZipEntries;
  rels: Map<string, string>;
  relEntries: Map<string, RelEntry>;
  media: DocumentModel['media'];
  revisions: Revision[];
  numberingInstances: NumberingInstance[];
  numberingAbstracts: NumberingAbstract[];
  opaqueParts: NonNullable<DocumentModel['opaqueParts']>;
  hyperlinkTargets: Map<string, string>;
  revisionSeq: number;
  chartSeq: number;
  /** Current body block index (for accurate revision blockIndex). */
  currentBlockIndex: number;
  /** package path → media id (dedup repeated blips). */
  mediaByPath: Map<string, string>;
  /** w:bookmarkStart id → name (bookmarkEnd only carries id). */
  bookmarkNamesById: Map<string, string>;
}

/** Parses OOXML bytes into a document model. */
export function readDocument(bytes: Uint8Array): ReadResult {
  if (isOleCompoundFile(bytes)) {
    throw new EncryptedDocumentError();
  }
  const report = emptyReport();
  const entries = unzip(bytes);
  report.parts.push(...Object.keys(entries).sort());

  if (
    entries['EncryptionInfo'] !== undefined ||
    entries['EncryptedPackage'] !== undefined
  ) {
    throw new EncryptedDocumentError();
  }

  if (Object.keys(entries).some((p) => p.toLowerCase().includes('vbaproject'))) {
    mark(report, 'dropped', 'macros');
  }

  const documentXml = readText(entries, 'word/document.xml');
  if (documentXml === undefined) {
    mark(report, 'dropped', 'otherParts');
    return { document: createEmptyDocument(), report };
  }

  const { rels, hyperlinkTargets, relEntries } = parseRelsTyped(
    readText(entries, 'word/_rels/document.xml.rels'),
    report,
  );
  const rootRelsParsed = parseRelsTyped(readText(entries, '_rels/.rels'));
  const contentTypeOverrides = parseContentTypesOverrides(readText(entries, '[Content_Types].xml'));

  const ctx: ReadCtx = {
    report,
    entries,
    rels,
    relEntries,
    media: [],
    revisions: [],
    numberingInstances: [],
    numberingAbstracts: [],
    opaqueParts: [],
    hyperlinkTargets,
    revisionSeq: 0,
    chartSeq: 0,
    currentBlockIndex: 0,
    mediaByPath: new Map(),
    bookmarkNamesById: new Map(),
  };

  parseNumbering(readText(entries, 'word/numbering.xml'), ctx);
  const { styles, docDefaults } = parseStyles(readText(entries, 'word/styles.xml'), ctx);
  const meta = parseCore(readText(entries, 'docProps/core.xml'), report);

  const docDom = parseXml(documentXml);
  const bodyEl = first(docDom, 'body');
  if (bodyEl === undefined) {
    return { document: createEmptyDocument(), report };
  }

  const { blocks, sections } = parseBodyWithSections(bodyEl, ctx);

  const parsedFootnotes = withPartRels(ctx, 'word/_rels/footnotes.xml.rels', () =>
    parseNotes(readText(entries, 'word/footnotes.xml'), 'footnote', ctx),
  );
  const parsedEndnotes = withPartRels(ctx, 'word/_rels/endnotes.xml.rels', () =>
    parseNotes(readText(entries, 'word/endnotes.xml'), 'endnote', ctx),
  );
  const footnotes = parsedFootnotes.notes;
  const endnotes = parsedEndnotes.notes;
  const comments = withPartRels(ctx, 'word/_rels/comments.xml.rels', () =>
    parseComments(readText(entries, 'word/comments.xml'), ctx),
  );
  resolveCommentAnchors(comments, blocks);

  // Build reverse lookup for document & root relationships so preserved opaque parts keep exact rels.
  const docRelByPath = new Map<string, { type: string; id: string }>();
  for (const [id, r] of relEntries.entries()) {
    if (r.targetMode === 'External') continue;
    const p = resolveMediaPath(r.target);
    if (!docRelByPath.has(p)) docRelByPath.set(p, { type: r.type, id });
  }
  const rootRelByPath = new Map<string, { type: string; id: string }>();
  for (const [id, r] of rootRelsParsed.relEntries.entries()) {
    if (r.targetMode === 'External') continue;
    const p = r.target.replace(/^\//, '');
    if (!rootRelByPath.has(p)) rootRelByPath.set(p, { type: r.type, id });
  }

  // Preserve all non-regenerated, non-VBA package parts needed for faithful Word/PDF fidelity
  // (styles, stylesWithEffects, numbering, settings + rels, fontTable + rels + embedded .odttf fonts,
  // themes, SmartArt diagrams, charts, OLE embeddings, customXml, docProps/custom.xml…).
  for (const path of Object.keys(entries)) {
    if (isRegeneratedPart(path)) continue;
    const contentType = contentTypeOverrides.get(`/${path}`);
    if (isMacroOrVbaPart(path, contentType)) continue;
    const data = entries[path];
    if (data === undefined) continue;
    const docRel = docRelByPath.get(path);
    const rootRel = rootRelByPath.get(path);
    ctx.opaqueParts.push({
      path,
      dataBase64: encodeBase64(data),
      contentType,
      relType: docRel?.type ?? rootRel?.type,
      relScope: docRel !== undefined ? 'document' : rootRel !== undefined ? 'root' : undefined,
      origRelId: docRel?.id ?? rootRel?.id,
    });
    if (path.startsWith('word/charts/') || path.startsWith('word/embeddings/') || path.startsWith('word/diagrams/')) {
      mark(report, 'preserved', 'embeddedObjects');
    } else if (path.includes('theme')) {
      mark(report, 'preserved', 'themes');
    } else if (path.startsWith('word/')) {
      mark(report, 'preserved', 'styles');
    }
  }

  mark(report, 'preserved', 'paragraphs');
  mark(report, 'preserved', 'runs');
  mark(report, 'preserved', 'pageSetup');

  if (ctx.revisions.length > 0) {
    mark(report, 'preserved', 'trackedChanges');
  }

  const document: DocumentModel = {
    meta,
    styles: styles.length > 0 ? styles : cloneJson(BUILTIN_STYLES),
    docDefaults,
    body: blocks.length > 0 ? blocks : createEmptyDocument().body,
    sections: sections.length > 0 ? sections : [{ pageSetup: cloneJson(DEFAULT_PAGE_SETUP) }],
    footnotes,
    endnotes,
    footnotesSpecialXml: parsedFootnotes.specialXml,
    endnotesSpecialXml: parsedEndnotes.specialXml,
    comments,
    revisions: ctx.revisions,
    media: ctx.media,
    indexMarks: [],
    numberingAbstracts: ctx.numberingAbstracts,
    numberingInstances: ctx.numberingInstances,
    opaqueParts: ctx.opaqueParts.length > 0 ? ctx.opaqueParts : undefined,
    trackChanges: ctx.revisions.length > 0 ? true : undefined,
  };

  return { document, report };
}

function isRegeneratedPart(path: string): boolean {
  if (
    path === '[Content_Types].xml' ||
    path === '_rels/.rels' ||
    path === 'docProps/core.xml' ||
    path === 'docProps/app.xml' ||
    path === 'word/document.xml' ||
    path === 'word/_rels/document.xml.rels' ||
    path === 'word/footnotes.xml' ||
    path === 'word/_rels/footnotes.xml.rels' ||
    path === 'word/endnotes.xml' ||
    path === 'word/_rels/endnotes.xml.rels' ||
    path === 'word/comments.xml' ||
    path === 'word/_rels/comments.xml.rels'
  ) {
    return true;
  }
  if (path.startsWith('word/media/')) return true;
  if (/^word\/(?:header|footer)\d*\.xml$/i.test(path)) return true;
  if (/^word\/_rels\/(?:header|footer)\d*\.xml\.rels$/i.test(path)) return true;
  return false;
}

function isMacroOrVbaPart(path: string, contentType: string | undefined): boolean {
  const lower = path.toLowerCase();
  if (lower.includes('vbaproject') || lower.includes('vbadata') || lower.includes('activex')) {
    return true;
  }
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('vbaproject') || ct.includes('vbadata') || ct.includes('macroenabled') || ct.includes('activex')) {
    return true;
  }
  return false;
}

function parseContentTypesOverrides(xml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (xml === undefined) return map;
  try {
    const doc = parseXml(xml);
    for (const ov of descendantsAll(doc, 'Override')) {
      const partName = attr(ov, 'PartName');
      const ct = attr(ov, 'ContentType');
      if (partName !== undefined && ct !== undefined) {
        map.set(partName, ct);
      }
    }
  } catch {
    /* ignore malformed content types */
  }
  return map;
}

function descendantsAll(root: XmlDocument | XmlElement, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (node: XmlNode): void => {
    if (node.nodeType === 1 && localName(node) === name) out.push(node as XmlElement);
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids.item(i);
      if (k !== null) walk(k);
    }
  };
  walk(root);
  return out;
}

function parseRelsTyped(
  xml: string | undefined,
  report?: CompatibilityReport,
): {
  rels: Map<string, string>;
  hyperlinkTargets: Map<string, string>;
  relEntries: Map<string, RelEntry>;
} {
  const rels = new Map<string, string>();
  const hyperlinkTargets = new Map<string, string>();
  const relEntries = new Map<string, RelEntry>();
  if (xml === undefined) return { rels, hyperlinkTargets, relEntries };
  try {
    const doc = parseXml(xml);
    for (const rel of descendantsAll(doc, 'Relationship')) {
      const id = attr(rel, 'Id');
      const target = attr(rel, 'Target');
      const type = attr(rel, 'Type') ?? '';
      const targetMode = attr(rel, 'TargetMode');
      if (id === undefined || target === undefined) continue;
      rels.set(id, target);
      relEntries.set(id, { target, type, targetMode });
      if (
        type.includes('hyperlink') ||
        target.startsWith('http') ||
        target.includes('://') ||
        target.startsWith('mailto:')
      ) {
        hyperlinkTargets.set(id, target);
      }
    }
  } catch {
    if (report !== undefined) mark(report, 'degraded', 'otherParts');
  }
  return { rels, hyperlinkTargets, relEntries };
}

function withPartRels<T>(ctx: ReadCtx, relsPath: string, fn: () => T): T {
  const relsXml = readText(ctx.entries, relsPath);
  if (relsXml === undefined) return fn();
  const parsed = parseRelsTyped(relsXml, ctx.report);
  const savedRels = ctx.rels;
  const savedLinks = ctx.hyperlinkTargets;
  const savedEntries = ctx.relEntries;
  if (parsed.rels.size > 0) {
    const mergedRels = new Map(savedRels);
    for (const [id, t] of parsed.rels) mergedRels.set(id, t);
    ctx.rels = mergedRels;
  }
  if (parsed.hyperlinkTargets.size > 0) {
    const mergedLinks = new Map(savedLinks);
    for (const [id, t] of parsed.hyperlinkTargets) mergedLinks.set(id, t);
    ctx.hyperlinkTargets = mergedLinks;
  }
  if (parsed.relEntries.size > 0) {
    const mergedEntries = new Map(savedEntries);
    for (const [id, e] of parsed.relEntries) mergedEntries.set(id, e);
    ctx.relEntries = mergedEntries;
  }
  try {
    return fn();
  } finally {
    ctx.rels = savedRels;
    ctx.hyperlinkTargets = savedLinks;
    ctx.relEntries = savedEntries;
  }
}

function resolveCommentAnchors(comments: DocumentModel['comments'], blocks: Block[]): void {
  if (comments.length === 0) return;
  const startById = new Map<string, number>();
  const endById = new Map<string, number>();
  blocks.forEach((block, idx) => {
    if (block.type !== 'paragraph') return;
    for (const run of block.runs) {
      if (run.commentRef === undefined) continue;
      const cid = run.commentRef.id;
      if (run.commentRef.edge === 'start' && !startById.has(cid)) {
        startById.set(cid, idx);
      } else if (run.commentRef.edge === 'end' || run.commentRef.edge === 'ref') {
        endById.set(cid, idx);
      }
    }
  });
  for (const comment of comments) {
    const start = startById.get(comment.id) ?? endById.get(comment.id);
    const end = endById.get(comment.id) ?? start;
    if (start !== undefined) comment.startBlock = start;
    if (end !== undefined) comment.endBlock = Math.max(comment.startBlock, end);
  }
}

function parseBodyWithSections(
  bodyEl: XmlElement,
  ctx: ReadCtx,
): { blocks: Block[]; sections: Section[] } {
  const blocks: Block[] = [];
  const sections: Section[] = [];

  const handleElement = (el: XmlElement): void => {
    const name = localName(el);
    if (name === 'tbl') {
      ctx.currentBlockIndex = blocks.length;
      blocks.push(parseTable(el, ctx));
      mark(ctx.report, 'preserved', 'tables');
      return;
    }
    if (name === 'sectPr') {
      sections.push(buildSection(el, ctx));
      return;
    }
    if (name === 'sdt') {
      // Unwrap body-level structured document tags (e.g. modern Word TOC / cover pages).
      const content = child(el, 'sdtContent');
      if (content !== undefined) {
        mark(ctx.report, 'preserved', 'fields');
        for (const inner of childElements(content)) handleElement(inner);
      } else {
        mark(ctx.report, 'degraded', 'fields');
      }
      return;
    }
    if (name === 'p') {
      ctx.currentBlockIndex = blocks.length;
      const pPr = child(el, 'pPr');
      const sectPr = pPr !== undefined ? child(pPr, 'sectPr') : undefined;
      const parsed = parseParagraphElement(el, ctx);
      let attachedSection = false;
      for (const b of parsed) {
        if (sectPr !== undefined && !attachedSection && b.type === 'paragraph') {
          const sectionIndex = sections.length;
          b.sectionEndIndex = sectionIndex;
          sections.push(buildSection(sectPr, ctx));
          attachedSection = true;
        }
        blocks.push(b);
      }
      // Preserve section break even if the paragraph was promoted to a non-paragraph block.
      if (sectPr !== undefined && !attachedSection) {
        const sectionIndex = sections.length;
        sections.push(buildSection(sectPr, ctx));
        blocks.push({ type: 'sectionBreak', sectionIndex });
      }
      return;
    }
    if (name === 'bookmarkStart' || name === 'bookmarkEnd' || name === 'proofErr') {
      return;
    }
    mark(ctx.report, 'degraded', 'otherParts');
  };

  for (const el of childElements(bodyEl)) {
    handleElement(el);
  }

  if (sections.length === 0) {
    sections.push({ pageSetup: cloneJson(DEFAULT_PAGE_SETUP) });
  }
  return { blocks, sections };
}

function buildSection(sectPr: XmlElement, ctx: ReadCtx): Section {
  const pageSetup = parseSectPr(sectPr);
  const { partial, watermark } = parseHeaderFooterRefs(sectPr, ctx);
  if (watermark !== undefined) {
    pageSetup.watermark = watermark;
    mark(ctx.report, 'preserved', 'watermark');
  }
  const typeVal = attr(child(sectPr, 'type'), 'val');
  const sectionType: Section['sectionType'] =
    typeVal === 'nextPage' ||
    typeVal === 'continuous' ||
    typeVal === 'evenPage' ||
    typeVal === 'oddPage' ||
    typeVal === 'nextColumn'
      ? typeVal
      : undefined;
  const section: Section = {
    pageSetup,
    ...partial,
    sectionType,
    sectPrRawXml: serializeXml(sectPr),
  };
  if (child(sectPr, 'titlePg') !== undefined) section.titlePage = true;
  return section;
}

function parseHeaderFooterRefs(
  sectPr: XmlElement,
  ctx: ReadCtx,
): { partial: Partial<Section>; watermark?: Watermark } {
  const out: Partial<Section> = {};
  let watermark: Watermark | undefined;
  for (const ref of children(sectPr, 'headerReference')) {
    const type = attr(ref, 'type') ?? 'default';
    const rid = attr(ref, 'id');
    if (rid === undefined) continue;
    const loaded = loadHeaderFooter(rid, ctx);
    if (loaded === undefined) continue;
    if (loaded.watermark !== undefined && watermark === undefined) {
      watermark = loaded.watermark;
    }
    if (loaded.hf !== undefined) {
      if (type === 'first') out.headerFirst = loaded.hf;
      else if (type === 'even') {
        out.headerEven = loaded.hf;
        out.differentOddEven = true;
      } else out.header = loaded.hf;
      mark(ctx.report, 'preserved', 'headersFooters');
    }
  }
  for (const ref of children(sectPr, 'footerReference')) {
    const type = attr(ref, 'type') ?? 'default';
    const rid = attr(ref, 'id');
    if (rid === undefined) continue;
    const loaded = loadHeaderFooter(rid, ctx);
    if (loaded?.hf === undefined) continue;
    if (type === 'first') out.footerFirst = loaded.hf;
    else if (type === 'even') {
      out.footerEven = loaded.hf;
      out.differentOddEven = true;
    } else out.footer = loaded.hf;
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  return { partial: out, watermark };
}

function extractVmlWatermark(el: XmlElement): Watermark | undefined {
  const pict = first(el, 'pict');
  if (pict === undefined) return undefined;
  const shape = first(pict, 'shape');
  if (shape === undefined) return undefined;
  const id = attr(shape, 'id') ?? '';
  if (!/WaterMarkObject/i.test(id)) return undefined;
  const textpath = first(shape, 'textpath');
  const text = textpath !== undefined ? attr(textpath, 'string') : undefined;
  if (text === undefined || text.trim() === '') return undefined;

  const fillColor = attr(shape, 'fillcolor')?.replace(/^#/, '');
  const style = attr(shape, 'style') ?? '';
  const rotMatch = /rotation\s*:\s*(-?\d+(?:\.\d+)?)/i.exec(style);
  const rawRot = rotMatch?.[1] !== undefined ? Number.parseFloat(rotMatch[1]) : undefined;
  const rotationDeg =
    rawRot !== undefined && Number.isFinite(rawRot)
      ? rawRot > 180
        ? rawRot - 360
        : rawRot
      : -45;
  const fillEl = first(shape, 'fill');
  const rawOpacity = fillEl !== undefined ? attr(fillEl, 'opacity') : undefined;
  const parsedOpacity = rawOpacity !== undefined ? Number.parseFloat(rawOpacity) : undefined;
  const tpStyle = textpath !== undefined ? (attr(textpath, 'style') ?? '') : '';
  const fontMatch = /font-family\s*:\s*["']?([^;"']+)/i.exec(tpStyle);

  return {
    kind: 'text',
    text,
    color: fillColor !== undefined && /^[0-9a-fA-F]{6}$/.test(fillColor) ? fillColor : 'C0C0C0',
    rotationDeg,
    opacity:
      parsedOpacity !== undefined && Number.isFinite(parsedOpacity) ? parsedOpacity : 0.35,
    font: fontMatch?.[1]?.trim(),
  };
}

function loadHeaderFooter(
  rid: string,
  ctx: ReadCtx,
): { hf?: HeaderFooter; watermark?: Watermark } | undefined {
  const target = ctx.rels.get(rid);
  if (target === undefined) return undefined;
  const path = `word/${target.replace(/^\.\//, '')}`;
  const xml = readText(ctx.entries, path);
  if (xml === undefined) return undefined;
  // Header/footer images & links live in word/_rels/headerN.xml.rels, not document.xml.rels.
  const baseName = path.replace(/^word\//, '');
  const savedBookmarks = ctx.bookmarkNamesById;
  ctx.bookmarkNamesById = new Map();
  try {
    return withPartRels(ctx, `word/_rels/${baseName}.rels`, () => {
      const dom = parseXml(xml);
      const root = first(dom, 'hdr') ?? first(dom, 'ftr');
      if (root === undefined) {
        return { hf: { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] } };
      }
      let watermark: Watermark | undefined;
      const blocks: Block[] = [];
      for (const el of childElements(root)) {
        const name = localName(el);
        if (name === 'p') {
          const wm = extractVmlWatermark(el);
          if (wm !== undefined && collectText(el).trim() === '') {
            watermark = wm;
            continue;
          }
          blocks.push(...parseParagraphElement(el, ctx));
        } else if (name === 'tbl') {
          blocks.push(parseTable(el, ctx));
          mark(ctx.report, 'preserved', 'tables');
        } else if (name === 'sdt') {
          const content = child(el, 'sdtContent');
          if (content !== undefined) blocks.push(...parseBlockChildren(content, ctx));
        }
      }
      // If the header existed solely to carry a PageForge/Word watermark, don't create a bogus empty header.
      if (blocks.length === 0 && watermark !== undefined) {
        return { watermark };
      }
      return {
        hf: {
          blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', runs: [{ text: '' }] }],
        },
        watermark,
      };
    });
  } catch {
    mark(ctx.report, 'degraded', 'headersFooters');
    return { hf: { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] } };
  } finally {
    ctx.bookmarkNamesById = savedBookmarks;
  }
}

function parseBlockChildren(parent: XmlElement, ctx: ReadCtx): Block[] {
  const blocks: Block[] = [];
  for (const el of childElements(parent)) {
    const name = localName(el);
    if (name === 'tbl') {
      blocks.push(parseTable(el, ctx));
      mark(ctx.report, 'preserved', 'tables');
    } else if (name === 'p') {
      blocks.push(...parseParagraphElement(el, ctx));
    } else if (name === 'sdt') {
      const content = child(el, 'sdtContent');
      if (content !== undefined) {
        blocks.push(...parseBlockChildren(content, ctx));
      }
    }
  }
  return blocks;
}

/** Captures relationship targets (`r:id`, `r:embed`, `r:link`, `r:dm`/`lo`/`qs`/`cs`) referenced in raw XML. */
function captureRawRels(
  rootEl: XmlElement,
  ctx: ReadCtx,
): Record<string, RawRelInfo> | undefined {
  const rels: Record<string, RawRelInfo> = {};
  const recordRel = (rid: string | undefined, preferredKind?: RawRelInfo['kind']): void => {
    if (rid === undefined || rid === '' || rels[rid] !== undefined) return;
    const entry = ctx.relEntries.get(rid);
    const target = entry?.target ?? ctx.hyperlinkTargets.get(rid) ?? ctx.rels.get(rid);
    if (target === undefined) return;
    const relType = entry?.type;
    const targetMode = entry?.targetMode;
    if (
      preferredKind === 'hyperlink' ||
      targetMode === 'External' ||
      (relType !== undefined && relType.includes('hyperlink'))
    ) {
      rels[rid] = { kind: 'hyperlink', target, relType, targetMode: targetMode ?? 'External' };
      return;
    }
    if (
      preferredKind === 'image' ||
      (relType !== undefined && relType.includes('/image')) ||
      target.includes('media/')
    ) {
      const mediaPath = resolveMediaPath(target);
      const data = ctx.entries[mediaPath];
      const mediaId = data !== undefined ? registerMediaFromPath(ctx, mediaPath, data) : undefined;
      rels[rid] = { kind: 'image', target, mediaId, relType };
      return;
    }
    if (
      preferredKind === 'oleObject' ||
      (relType !== undefined && relType.includes('oleObject')) ||
      target.includes('embeddings/')
    ) {
      rels[rid] = { kind: 'oleObject', target, relType };
      return;
    }
    if (
      preferredKind === 'diagram' ||
      (relType !== undefined && relType.includes('diagram')) ||
      target.includes('diagrams/')
    ) {
      rels[rid] = { kind: 'diagram', target, relType };
      return;
    }
    rels[rid] = { kind: 'other', target, relType, targetMode };
  };

  for (const linkEl of descendantsAll(rootEl, 'hyperlink')) {
    recordRel(attr(linkEl, 'id'), 'hyperlink');
  }
  for (const hlink of descendantsAll(rootEl, 'hlinkClick')) {
    recordRel(attr(hlink, 'id'), 'hyperlink');
  }
  for (const blip of descendantsAll(rootEl, 'blip')) {
    recordRel(attr(blip, 'embed'), 'image');
    recordRel(attr(blip, 'link'), 'image');
  }
  for (const imgData of descendantsAll(rootEl, 'imagedata')) {
    recordRel(attr(imgData, 'id'), 'image');
    recordRel(attr(imgData, 'relid'), 'image');
  }
  for (const ole of descendantsAll(rootEl, 'OLEObject')) {
    recordRel(attr(ole, 'id'), 'oleObject');
  }
  for (const dgm of descendantsAll(rootEl, 'relIds')) {
    recordRel(attr(dgm, 'dm'), 'diagram');
    recordRel(attr(dgm, 'lo'), 'diagram');
    recordRel(attr(dgm, 'qs'), 'diagram');
    recordRel(attr(dgm, 'cs'), 'diagram');
  }
  for (const ch of descendantsAll(rootEl, 'chart')) {
    recordRel(attr(ch, 'id'), 'other');
  }
  return Object.keys(rels).length > 0 ? rels : undefined;
}

function extractParagraphBookmarks(runs: Run[]): { bookmark?: string; bookmarks?: string[] } {
  const names: string[] = [];
  for (const r of runs) {
    for (const bm of r.bookmarkStart ?? []) {
      if (!names.includes(bm)) names.push(bm);
    }
  }
  if (names.length === 0) return {};
  return { bookmark: names[0], bookmarks: names };
}

/**
 * Parses a paragraph: keeps text runs AND drawings in order; never drops text
 * when a drawing is present. Section breaks are handled by the caller.
 */
function parseParagraphElement(pEl: XmlElement, ctx: ReadCtx): Block[] {

  // Complex fields spanning the paragraph
  const fieldInstr = extractComplexFieldInstruction(pEl);
  if (fieldInstr !== undefined) {
    const result = collectText(pEl);
    const hasComplexFieldResult =
      childElements(pEl).some((c) => localName(c) === 'hyperlink') ||
      descendantsAll(pEl, 'ins').length > 0 ||
      descendantsAll(pEl, 'del').length > 0 ||
      descendantsAll(pEl, 'tab').length > 0;
    if (/^TOC\b/i.test(fieldInstr) && !hasComplexFieldResult) {
      mark(ctx.report, 'preserved', 'toc');
      mark(ctx.report, 'preserved', 'fields');
      const markup = extractFieldMarkup(pEl);
      return [
        {
          type: 'toc',
          maxLevel: 3,
          field: markup ?? { instruction: fieldInstr, result },
        },
      ];
    }
    if (/^TOC\b/i.test(fieldInstr)) {
      mark(ctx.report, 'preserved', 'toc');
    }
    if (/^INDEX\b/i.test(fieldInstr) && !hasComplexFieldResult) {
      mark(ctx.report, 'preserved', 'fields');
      const markup = extractFieldMarkup(pEl);
      return [{ type: 'index', field: markup ?? { instruction: fieldInstr, result } }];
    }
    // Only collapse to a dedicated crossRef block when the paragraph is the
    // field alone. Mixed text ("Voir le " + REF + " pour…") must stay as runs
    // so surrounding text is never written inside the REF result.
    if (
      /^REF\b/i.test(fieldInstr) &&
      !hasComplexFieldResult &&
      !paragraphHasTextOutsideComplexFields(pEl)
    ) {
      mark(ctx.report, 'preserved', 'fields');
      const target = fieldInstr.replace(/^REF\s+/i, '').split(/\s+/)[0] ?? '';
      const markup = extractFieldMarkup(pEl);
      return [
        {
          type: 'crossRef',
          target,
          kind: 'bookmark',
          display: 'text',
          result,
          field: markup,
        },
      ];
    }
    if (/MERGEFIELD/i.test(fieldInstr) || /^DATE\b/i.test(fieldInstr) || /FORM/i.test(fieldInstr)) {
      mark(ctx.report, 'preserved', 'fields');
      // Fall through to runs so MERGEFIELD / form chars stay on runs
    }
  }

  // Standalone oMath
  const oMath = child(pEl, 'oMath') ?? child(pEl, 'oMathPara');
  if (oMath !== undefined && childElements(pEl).every((c) => ['pPr', 'oMath', 'oMathPara'].includes(localName(c)))) {
    mark(ctx.report, 'preserved', 'fields');
    const eq: EquationBlock = {
      type: 'equation',
      linear: collectText(oMath) || 'equation',
      omml: serializeXml(oMath),
    };
    return [eq];
  }

  const pPr = child(pEl, 'pPr');
  const styleId = attr(child(pPr, 'pStyle'), 'val');
  const jc = attr(child(pPr, 'jc'), 'val');
  const align = jcToAlign(jc);
  if (align !== undefined) mark(ctx.report, 'preserved', 'alignment');
  if (styleId !== undefined) mark(ctx.report, 'preserved', 'styles');

  let list: Paragraph['list'];
  const numPr = child(pPr, 'numPr');
  if (numPr !== undefined) {
    const level = numAttr(child(numPr, 'ilvl'), 'val') ?? 0;
    const numId = attr(child(numPr, 'numId'), 'val') ?? '1';
    const type = resolveListType(numId, level, ctx);
    list = { type, level, numId };
    mark(ctx.report, 'preserved', 'lists');
  }

  const indEl = child(pPr, 'ind');
  const indent =
    indEl === undefined
      ? undefined
      : {
          left: numAttr(indEl, 'left'),
          right: numAttr(indEl, 'right'),
          firstLine: numAttr(indEl, 'firstLine'),
        };

  const tabsEl = child(pPr, 'tabs');
  let tabs: Paragraph['tabs'];
  if (tabsEl !== undefined) {
    const parsedTabs: NonNullable<Paragraph['tabs']> = [];
    for (const tabEl of children(tabsEl, 'tab')) {
      const val = attr(tabEl, 'val');
      const pos = numAttr(tabEl, 'pos');
      if (pos === undefined) continue;
      if (val !== 'left' && val !== 'center' && val !== 'right' && val !== 'decimal') continue;
      const leaderRaw = attr(tabEl, 'leader');
      const leader =
        leaderRaw === 'dot' || leaderRaw === 'hyphen' || leaderRaw === 'underscore'
          ? leaderRaw
          : undefined;
      parsedTabs.push({ posTwips: pos, align: val, leader });
    }
    if (parsedTabs.length > 0) tabs = parsedTabs;
  }

  const spEl = child(pPr, 'spacing');
  const spacing =
    spEl === undefined
      ? undefined
      : {
          before: numAttr(spEl, 'before'),
          after: numAttr(spEl, 'after'),
          line: numAttr(spEl, 'line'),
          lineRule: attr(spEl, 'lineRule') as 'auto' | 'exact' | 'atLeast' | undefined,
        };
  const keepNext = pPr !== undefined && onOff(child(pPr, 'keepNext')) ? true : undefined;
  const keepLines = pPr !== undefined && onOff(child(pPr, 'keepLines')) ? true : undefined;
  const widowEl = pPr !== undefined ? child(pPr, 'widowControl') : undefined;
  const widowControl =
    widowEl === undefined ? undefined : onOff(widowEl) ? true : false;

  const pBdrEl = pPr !== undefined ? child(pPr, 'pBdr') : undefined;
  let border: Paragraph['border'];
  if (pBdrEl !== undefined) {
    const hasTop = attr(child(pBdrEl, 'top'), 'val') !== undefined && attr(child(pBdrEl, 'top'), 'val') !== 'none';
    const hasBottom = attr(child(pBdrEl, 'bottom'), 'val') !== undefined && attr(child(pBdrEl, 'bottom'), 'val') !== 'none';
    const hasLeft = attr(child(pBdrEl, 'left'), 'val') !== undefined && attr(child(pBdrEl, 'left'), 'val') !== 'none';
    const hasRight = attr(child(pBdrEl, 'right'), 'val') !== undefined && attr(child(pBdrEl, 'right'), 'val') !== 'none';
    if (hasTop && hasBottom && hasLeft && hasRight) border = 'box';
    else if (hasLeft && !hasTop && !hasBottom && !hasRight) border = 'left-accent';
    else if (hasBottom && !hasTop && !hasLeft && !hasRight) border = 'bottom';
  }
  const pShdFill = pPr !== undefined ? attr(child(pPr, 'shd'), 'fill') : undefined;
  const shading =
    pShdFill !== undefined && /^[0-9A-Fa-f]{6}$/.test(pShdFill) ? pShdFill.toUpperCase() : undefined;

  let pPrChangeXml: string | undefined;
  let pPrRPrXml: string | undefined;
  let paragraphMarkRevision: Paragraph['paragraphMarkRevision'];
  if (pPr !== undefined) {
    const pPrChange = child(pPr, 'pPrChange');
    if (pPrChange !== undefined) {
      pPrChangeXml = serializeXml(pPrChange);
    }
    const pPrRPr = child(pPr, 'rPr');
    if (pPrRPr !== undefined) {
      pPrRPrXml = serializeXml(pPrRPr);
    }
    const markIns = child(pPr, 'ins') ?? child(pPr, 'del');
    if (markIns !== undefined) {
      const kind = localName(markIns) === 'del' ? 'delete' : 'insert';
      paragraphMarkRevision = {
        kind,
        author: attr(markIns, 'author'),
        dateIso: attr(markIns, 'date'),
        rawXml: serializeXml(markIns),
      };
      ctx.revisionSeq += 1;
      const id = `${kind === 'delete' ? 'del' : 'ins'}${String(ctx.revisionSeq)}`;
      ctx.revisions.push({
        id,
        kind: kind === 'delete' ? 'delete' : 'insert',
        author: attr(markIns, 'author') ?? 'Unknown',
        dateIso: attr(markIns, 'date') ?? new Date().toISOString(),
        blockIndex: ctx.currentBlockIndex,
        text: '',
        status: 'pending',
        rawXml: serializeXml(markIns),
      });
      mark(ctx.report, 'preserved', 'trackedChanges');
    }
  }

  const pPrRawXml = pPr !== undefined ? stripSectPrFromPPrXml(serializeXml(pPr)) : undefined;

  const runs = parseParagraphContent(pEl, ctx);
  const { bookmark, bookmarks } = extractParagraphBookmarks(runs);

  if (paragraphHasFieldMarkup(pEl)) {
    mark(ctx.report, 'preserved', 'fields');
    const para: Paragraph = {
      type: 'paragraph',
      styleId,
      align,
      indent,
      tabs,
      spacing,
      border,
      shading,
      keepNext,
      keepLines,
      widowControl,
      list,
      bookmark,
      bookmarks,
      pPrChangeXml,
      pPrRPrXml,
      paragraphMarkRevision,
      pPrRawXml,
      bodyXml: serializeParagraphBody(pEl),
      rawRels: captureRawRels(pEl, ctx),
      runs: runs.length > 0 ? runs : [{ text: collectText(pEl) }],
    };
    return [para];
  }

  const runHasBody = (r: Run | undefined): boolean => {
    if (r === undefined) return false;
    return (
      r.text.length > 0 ||
      r.drawing !== undefined ||
      r.noteRef !== undefined ||
      r.commentRef !== undefined ||
      r.field !== undefined ||
      r.tab === true ||
      r.break !== undefined ||
      r.bookmarkStart !== undefined ||
      r.bookmarkEnd !== undefined ||
      r.rawXml !== undefined
    );
  };

  // Detect pure page-break-only paragraph (no styling, no other content)
  const hasAnyNonBreakContent = runs.some(
    (r) =>
      r.text.length > 0 ||
      r.drawing !== undefined ||
      r.noteRef !== undefined ||
      r.commentRef !== undefined ||
      r.field !== undefined ||
      r.tab === true ||
      r.bookmarkStart !== undefined ||
      r.bookmarkEnd !== undefined ||
      r.rawXml !== undefined ||
      (r.break !== undefined && r.break !== 'page'),
  );
  const onlyBreak =
    !hasAnyNonBreakContent &&
    runs.some((r) => r.break === 'page') &&
    styleId === undefined &&
    align === undefined &&
    list === undefined &&
    indent === undefined &&
    spacing === undefined &&
    pPrRawXml === undefined &&
    pPrChangeXml === undefined &&
    pPrRPrXml === undefined &&
    paragraphMarkRevision === undefined;
  if (onlyBreak) return [{ type: 'pageBreak' }];

  // Form field paragraph — promote only when no other body content.
  const form = detectFormField(pEl, fieldInstr);
  if (form !== undefined) {
    mark(ctx.report, 'preserved', 'fields');
    const otherRuns = runs.filter(runHasBody);
    if (otherRuns.length === 0) {
      return [form];
    }
  }

  // Promote drawing-only paragraphs to body-level blocks (editor insertImage API),
  // carrying paragraph pPrRawXml so centering / spacing around images stays intact.
  const drawingRuns = runs.filter((r) => r.drawing !== undefined);
  const textish = runs.filter((r) => r.drawing === undefined && runHasBody(r));
  if (
    drawingRuns.length === 1 &&
    textish.length === 0 &&
    drawingRuns[0]?.drawing !== undefined &&
    bookmark === undefined &&
    pPrChangeXml === undefined &&
    paragraphMarkRevision === undefined &&
    form === undefined
  ) {
    const promoted = drawingRuns[0].drawing;
    if (pPrRawXml !== undefined) {
      return [{ ...promoted, paragraphPPrRawXml: pPrRawXml }];
    }
    return [promoted];
  }

  const para: Paragraph = {
    type: 'paragraph',
    styleId,
    align,
    indent,
    tabs,
    spacing,
    border,
    shading,
    keepNext,
    keepLines,
    widowControl,
    list,
    bookmark,
    bookmarks,
    pPrChangeXml,
    pPrRPrXml,
    pPrRawXml,
    paragraphMarkRevision,
    formField: form,
    runs: runs.length > 0 ? runs : [{ text: '' }],
  };
  return [para];
}

function detectFormField(pEl: XmlElement, instr: string | undefined): FormFieldBlock | undefined {
  const ffData = first(pEl, 'ffData');
  if (ffData === undefined && instr === undefined) return undefined;
  const name = attr(child(ffData, 'name'), 'val') ?? 'field';
  if (ffData !== undefined && child(ffData, 'checkBox') !== undefined) {
    const checked = child(child(ffData, 'checkBox'), 'checked');
    return {
      type: 'formField',
      name,
      kind: 'checkbox',
      value: checked !== undefined && attr(checked, 'val') !== '0',
    };
  }
  if (instr !== undefined && /FORMCHECKBOX/i.test(instr)) {
    return { type: 'formField', name, kind: 'checkbox', value: false };
  }
  if (instr !== undefined && /FORMTEXT/i.test(instr)) {
    return { type: 'formField', name, kind: 'text', value: collectText(pEl) };
  }
  if (instr !== undefined && /FORMDROPDOWN/i.test(instr)) {
    return { type: 'formField', name, kind: 'dropdown', value: collectText(pEl) };
  }
  return undefined;
}

function extractComplexFieldInstruction(pEl: XmlElement): string | undefined {
  const parts: string[] = [];
  for (const el of descendantsAll(pEl, 'instrText')) {
    parts.push(el.textContent ?? '');
  }
  const joined = parts.join('').trim();
  return joined.length > 0 ? joined : undefined;
}

/** True when the paragraph has w:t text outside any fldChar begin…end span. */
function paragraphHasTextOutsideComplexFields(pEl: XmlElement): boolean {
  let depth = 0;
  let outside = false;
  const visit = (el: XmlElement): void => {
    if (outside) return;
    const name = localName(el);
    if (name === 'fldSimple') {
      // fldSimple is self-contained — its inner text is not "outside".
      return;
    }
    if (name === 'r') {
      const fldChar = child(el, 'fldChar');
      if (fldChar !== undefined) {
        const typ = attr(fldChar, 'type') ?? attr(fldChar, 'fldCharType');
        if (typ === 'begin') depth += 1;
        else if (typ === 'end' && depth > 0) depth -= 1;
        return;
      }
      if (child(el, 'instrText') !== undefined) return;
      if (depth === 0) {
        for (const t of descendantsAll(el, 't')) {
          if ((t.textContent ?? '').length > 0) {
            outside = true;
            return;
          }
        }
        for (const t of descendantsAll(el, 'delText')) {
          if ((t.textContent ?? '').length > 0) {
            outside = true;
            return;
          }
        }
      }
      return;
    }
    for (const childEl of childElements(el)) visit(childEl);
  };
  for (const el of childElements(pEl)) visit(el);
  return outside;
}

type FieldFrame = {
  instruction: string;
  collecting: boolean;
  prefixXml: string;
  field?: FieldCode;
};

function serializeParagraphBody(pEl: XmlElement): string {
  const parts: string[] = [];
  for (const el of childElements(pEl)) {
    if (localName(el) !== 'pPr') parts.push(serializeXml(el));
  }
  return parts.join('');
}

function paragraphHasFieldMarkup(pEl: XmlElement): boolean {
  if (descendantsAll(pEl, 'fldSimple').length > 0) return true;
  if (descendantsAll(pEl, 'fldChar').length > 0) return true;
  if (descendantsAll(pEl, 'instrText').length > 0) return true;
  return false;
}

function extractFieldMarkup(pEl: XmlElement): Pick<FieldCode, 'instruction' | 'prefixXml' | 'suffixXml'> | undefined {
  let prefixXml = '';
  let suffixXml = '';
  let instruction = '';
  let inField = false;
  let collecting = false;
  let pastSeparate = false;

  const visit = (el: XmlElement): void => {
    const name = localName(el);
    if (name === 'r') {
      const fldChar = child(el, 'fldChar');
      if (fldChar !== undefined) {
        const typ = attr(fldChar, 'type') ?? attr(fldChar, 'fldCharType');
        if (typ === 'begin') {
          inField = true;
          collecting = true;
          pastSeparate = false;
          prefixXml += serializeXml(el);
        } else if (typ === 'separate' && inField) {
          prefixXml += serializeXml(el);
          collecting = false;
          pastSeparate = true;
        } else if (typ === 'end' && inField) {
          suffixXml += serializeXml(el);
          inField = false;
          collecting = false;
          pastSeparate = false;
        }
        return;
      }
      const instrText = child(el, 'instrText');
      if (instrText !== undefined && inField && collecting) {
        instruction += instrText.textContent ?? '';
        prefixXml += serializeXml(el);
        return;
      }
      if (inField && pastSeparate) return;
    }
    for (const childEl of childElements(el)) visit(childEl);
  };

  for (const el of childElements(pEl)) visit(el);
  const trimmed = instruction.trim();
  if (prefixXml.length === 0 || trimmed.length === 0) return undefined;
  return { instruction: trimmed, prefixXml, suffixXml: suffixXml.length > 0 ? suffixXml : undefined };
}

function parseParagraphContent(pEl: XmlElement, ctx: ReadCtx): Run[] {
  const runs: Run[] = [];
  const fieldStack: FieldFrame[] = [];

  const visit = (el: XmlElement, link?: string, revisionId?: string): void => {
    const name = localName(el);
    if (name === 'pPr') return;
    if (name === 'proofErr') return;

    if (name === 'sdt') {
      // Content controls (incl. modern w14:checkbox) — preserve full OOXML.
      const content = child(el, 'sdtContent');
      const text = content !== undefined ? collectText(content) : collectText(el);
      runs.push({
        text,
        rawXml: serializeXml(el),
        opaqueBlock: true,
        link,
        revisionId,
      });
      mark(ctx.report, 'preserved', 'fields');
      return;
    }

    if (name === 'bookmarkStart') {
      const bm = attr(el, 'name');
      const id = attr(el, 'id');
      if (bm !== undefined) {
        if (id !== undefined) ctx.bookmarkNamesById.set(id, bm);
        runs.push({ text: '', bookmarkStart: [bm] });
      }
      return;
    }
    if (name === 'bookmarkEnd') {
      // OOXML bookmarkEnd has w:id only — resolve name from the matching start.
      const id = attr(el, 'id');
      const bm =
        (id !== undefined ? ctx.bookmarkNamesById.get(id) : undefined) ?? attr(el, 'name');
      if (bm !== undefined) {
        runs.push({ text: '', bookmarkEnd: [bm] });
      }
      return;
    }

    if (name === 'hyperlink') {
      mark(ctx.report, 'preserved', 'hyperlinks');
      const rid = attr(el, 'id');
      const anchor = attr(el, 'anchor');
      const href =
        (rid !== undefined ? ctx.hyperlinkTargets.get(rid) : undefined) ??
        (anchor !== undefined ? `#${anchor}` : '#');
      for (const childEl of childElements(el)) visit(childEl, href, revisionId);
      return;
    }

    if (name === 'ins') {
      ctx.revisionSeq += 1;
      const id = `ins${String(ctx.revisionSeq)}`;
      const author = attr(el, 'author') ?? 'Unknown';
      const dateIso = attr(el, 'date') ?? new Date().toISOString();
      const text = collectText(el);
      ctx.revisions.push({
        id,
        kind: 'insert',
        author,
        dateIso,
        blockIndex: ctx.currentBlockIndex,
        text,
        status: 'pending',
        rawXml: serializeXml(el),
      });
      mark(ctx.report, 'preserved', 'trackedChanges');
      for (const childEl of childElements(el)) visit(childEl, link, id);
      return;
    }

    if (name === 'del') {
      ctx.revisionSeq += 1;
      const id = `del${String(ctx.revisionSeq)}`;
      const author = attr(el, 'author') ?? 'Unknown';
      const dateIso = attr(el, 'date') ?? new Date().toISOString();
      let text = '';
      for (const dt of descendantsAll(el, 'delText')) text += dt.textContent ?? '';
      if (text === '') text = collectText(el);
      ctx.revisions.push({
        id,
        kind: 'delete',
        author,
        dateIso,
        blockIndex: ctx.currentBlockIndex,
        text,
        status: 'pending',
        rawXml: serializeXml(el),
      });
      mark(ctx.report, 'preserved', 'trackedChanges');
      for (const childEl of childElements(el)) visit(childEl, link, id);
      return;
    }

    if (name === 'commentRangeStart') {
      const id = attr(el, 'id') ?? '0';
      runs.push({ text: '', commentRef: { id: `c${id}`, edge: 'start' } });
      mark(ctx.report, 'preserved', 'comments');
      return;
    }
    if (name === 'commentRangeEnd') {
      const id = attr(el, 'id') ?? '0';
      runs.push({ text: '', commentRef: { id: `c${id}`, edge: 'end' } });
      return;
    }

    if (name === 'fldSimple') {
      mark(ctx.report, 'preserved', 'fields');
      const instr = attr(el, 'instr') ?? '';
      const result = collectText(el);
      runs.push({
        text: result,
        field: { instruction: instr.trim(), result },
        link,
        revisionId,
        rawXml: serializeXml(el),
      });
      return;
    }

    if (name === 'oMath' || name === 'oMathPara') {
      mark(ctx.report, 'preserved', 'fields');
      runs.push({
        text: collectText(el) || '[EQ]',
        rawXml: serializeXml(el),
      });
      return;
    }

    if (name === 'r') {
      // Field char state machine (stack supports nested fields in TOC / PAGEREF)
      const fldChar = child(el, 'fldChar');
      if (fldChar !== undefined) {
        const typ = attr(fldChar, 'type') ?? attr(fldChar, 'fldCharType');
        if (typ === 'begin') {
          fieldStack.push({ instruction: '', collecting: true, prefixXml: serializeXml(el) });
        } else if (typ === 'separate') {
          const top = fieldStack[fieldStack.length - 1];
          if (top !== undefined) {
            top.prefixXml += serializeXml(el);
            top.collecting = false;
          }
        } else if (typ === 'end') {
          const top = fieldStack.pop();
          if (top !== undefined) {
            const suffix = serializeXml(el);
            if (top.field !== undefined) {
              top.field.suffixXml = (top.field.suffixXml ?? '') + suffix;
            } else if (top.prefixXml.length > 0 && top.instruction.trim().length > 0) {
              runs.push({
                text: '',
                field: {
                  instruction: top.instruction.trim(),
                  prefixXml: top.prefixXml,
                  suffixXml: suffix,
                },
                link,
                revisionId,
              });
              mark(ctx.report, 'preserved', 'fields');
            }
          }
        }
        return;
      }
      const instrText = child(el, 'instrText');
      if (instrText !== undefined) {
        const top = fieldStack[fieldStack.length - 1];
        if (top?.collecting === true) {
          top.instruction += instrText.textContent ?? '';
          top.prefixXml += serializeXml(el);
        }
        return;
      }

      const altContent = childElements(el).find((c) => localName(c) === 'AlternateContent');
      if (altContent !== undefined) {
        mark(ctx.report, 'preserved', 'images');
        const fmt = parseRunFormatting(el, '', link, revisionId);
        runs.push({
          ...fmt,
          text: '',
          rawXml: serializeXml(altContent),
          rawRels: captureRawRels(altContent, ctx),
        });
        return;
      }

      const drawings = children(el, 'drawing');
      let hadDrawing = false;
      for (const drawing of drawings) {
        const drawn = parseDrawing(drawing, ctx);
        if (drawn !== undefined) {
          runs.push({ text: '', drawing: drawn, link, revisionId });
          hadDrawing = true;
        } else {
          // Unrecognized drawing (e.g. SmartArt diagram <dgm:relIds>): preserve verbatim as opaque run.
          const fmt = parseRunFormatting(el, '', link, revisionId);
          runs.push({
            ...fmt,
            text: '',
            rawXml: serializeXml(drawing),
            rawRels: captureRawRels(drawing, ctx),
          });
          mark(ctx.report, 'preserved', 'embeddedObjects');
          hadDrawing = true;
        }
      }
      if (hadDrawing) {
        // Sibling text only — never harvest w:t from inside DrawingML/txbxContent.
        runs.push(...parseRunChildren(el, ctx, link, revisionId));
        return;
      }

      const fnRef = child(el, 'footnoteReference');
      if (fnRef !== undefined) {
        const id = attr(fnRef, 'id') ?? '1';
        runs.push({
          ...parseRunFormatting(el, '', link, revisionId),
          text: '',
          noteRef: { kind: 'footnote', id: `fn${id}` },
        });
        mark(ctx.report, 'preserved', 'footnotes');
        return;
      }
      const enRef = child(el, 'endnoteReference');
      if (enRef !== undefined) {
        const id = attr(enRef, 'id') ?? '1';
        runs.push({
          ...parseRunFormatting(el, '', link, revisionId),
          text: '',
          noteRef: { kind: 'endnote', id: `en${id}` },
        });
        mark(ctx.report, 'preserved', 'endnotes');
        return;
      }
      const cRef = child(el, 'commentReference');
      if (cRef !== undefined) {
        const id = attr(cRef, 'id') ?? '0';
        runs.push({ text: '', commentRef: { id: `c${id}`, edge: 'ref' } });
        mark(ctx.report, 'preserved', 'comments');
        return;
      }

      const top = fieldStack[fieldStack.length - 1];
      if (top !== undefined && !top.collecting) {
        const fieldRuns = parseRunChildren(el, ctx, link, revisionId);
        const resultText = fieldRuns.map((r) => r.text).join('');
        if (resultText.length > 0 || fieldRuns.some((r) => r.tab || r.break)) {
          const isFirstResultRun = top.field === undefined;
          let field = top.field;
          if (field === undefined) {
            field = {
              instruction: top.instruction.trim(),
              result: resultText,
              prefixXml: top.prefixXml,
            };
            top.field = field;
          } else {
            field.result = (field.result ?? '') + resultText;
          }
          for (let fi = 0; fi < fieldRuns.length; fi++) {
            const fr = fieldRuns[fi];
            if (fr === undefined) continue;
            runs.push({
              ...fr,
              text: fr.text ?? '',
              field: isFirstResultRun && fi === 0 ? field : undefined,
              fieldResult: true,
            });
          }
          mark(ctx.report, 'preserved', 'fields');
          return;
        }
      }

      runs.push(...parseRunChildren(el, ctx, link, revisionId));
      return;
    }

    // Nested containers
    for (const childEl of childElements(el)) visit(childEl, link, revisionId);
  };

  for (const el of childElements(pEl)) visit(el);
  return runs.filter(
    (r): r is Run => r !== undefined && typeof r.text === 'string',
  );
}

function parseRunChildren(
  rEl: XmlElement,
  ctx: ReadCtx,
  link?: string,
  revisionId?: string,
): Run[] {
  // Split content nodes for the model, but keep identical formatting (incl. rPrRawXml / rPrChange)
  // so write-time merge reconstitutes a single w:r — no bold/rPrChange inflation.
  const base = parseRunFormatting(rEl, '', link, revisionId);
  const out: Run[] = [];
  let pendingText = '';
  const pushPart = (partial: Partial<Run>): void => {
    out.push({ ...base, text: '', ...partial });
  };
  const flushText = (): void => {
    if (pendingText.length > 0) {
      pushPart({ text: pendingText });
      pendingText = '';
    }
  };
  for (const el of childElements(rEl)) {
    const name = localName(el);
    if (name === 'rPr') continue;
    if (name === 'drawing') continue;
    if (name === 'footnoteReference' || name === 'endnoteReference') continue;
    if (name === 'commentReference' || name === 'fldChar' || name === 'instrText') continue;
    if (name === 'object' || name === 'pict') {
      flushText();
      pushPart({
        rawXml: serializeXml(el),
        rawRels: captureRawRels(el, ctx),
      });
      mark(ctx.report, 'preserved', name === 'object' ? 'embeddedObjects' : 'images');
      continue;
    }
    if (name === 'sym' || name === 'noBreakHyphen' || name === 'softHyphen' || name === 'cr') {
      flushText();
      pushPart({ rawXml: serializeXml(el) });
      continue;
    }
    if (name === 't' || name === 'delText') {
      pendingText += el.textContent ?? '';
      continue;
    }
    if (name === 'lastRenderedPageBreak') {
      flushText();
      pushPart({ lastRenderedPageBreak: true });
      continue;
    }
    if (name === 'tab') {
      flushText();
      pushPart({ tab: true });
      continue;
    }
    if (name === 'br') {
      flushText();
      const brType = attr(el, 'type');
      const brClearRaw = attr(el, 'clear');
      const breakClear: Run['breakClear'] =
        brClearRaw === 'left' || brClearRaw === 'right' || brClearRaw === 'all'
          ? brClearRaw
          : undefined;
      const br: Run['break'] =
        brType === 'page' ? 'page' : brType === 'column' ? 'column' : 'line';
      pushPart({ break: br, breakClear });
      continue;
    }
  }
  flushText();
  if (out.length === 0) {
    out.push({ ...base, text: '' });
  }
  return out;
}

function parseRunFormatting(
  rEl: XmlElement,
  text: string,
  link?: string,
  revisionId?: string,
): Run {
  const rPr = child(rEl, 'rPr');
  const rPrRawXml = rPr !== undefined ? serializeXml(rPr) : undefined;
  const bold = onOff(child(rPr, 'b'));
  const italic = onOff(child(rPr, 'i'));
  const underline = child(rPr, 'u') !== undefined && attr(child(rPr, 'u'), 'val') !== 'none';
  const inDel = revisionId !== undefined && revisionId.startsWith('del');
  const strike = !inDel && onOff(child(rPr, 'strike'));
  const doubleStrike = !inDel && onOff(child(rPr, 'dstrike'));
  const caps = onOff(child(rPr, 'caps'));
  const smallCaps = onOff(child(rPr, 'smallCaps'));
  const vertVal = attr(child(rPr, 'vertAlign'), 'val');
  const vertAlign: Run['vertAlign'] | undefined =
    vertVal === 'superscript' || vertVal === 'subscript' ? vertVal : undefined;
  const rPrChange = child(rPr, 'rPrChange');
  const rPrChangeXml =
    rPrChange !== undefined ? serializeXml(rPrChange) : undefined;
  const highlight = attr(child(rPr, 'highlight'), 'val');
  const shdFill = attr(child(rPr, 'shd'), 'fill');
  const font = attr(child(rPr, 'rFonts'), 'ascii') ?? attr(child(rPr, 'rFonts'), 'hAnsi');
  const sz = numAttr(child(rPr, 'sz'), 'val');
  const color = attr(child(rPr, 'color'), 'val');
  return {
    text,
    bold: bold || undefined,
    italic: italic || undefined,
    underline: underline || undefined,
    strike: strike || undefined,
    doubleStrike: doubleStrike || undefined,
    shading:
      shdFill !== undefined && shdFill !== 'auto' ? shdFill.replace(/^#/, '') : undefined,
    caps: caps || undefined,
    smallCaps: smallCaps || undefined,
    vertAlign,
    rPrChangeXml,
    rPrRawXml,
    highlight,
    font,
    sizePt: sz !== undefined ? sz / 2 : undefined,
    color: color === 'auto' ? undefined : color,
    link,
    revisionId,
  };
}

function onOff(el: XmlElement | undefined): boolean {
  if (el === undefined) return false;
  const v = attr(el, 'val');
  if (v === '0' || v === 'false' || v === 'off') return false;
  return true;
}

function parseChartPartXml(xml: string): {
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  chartType: ChartBlock['chartType'];
} {
  let chartType: ChartBlock['chartType'] = 'bar';
  const categories: string[] = [];
  const series: Array<{ name: string; values: number[] }> = [];
  try {
    const doc = parseXml(xml);
    if (first(doc, 'lineChart') !== undefined) chartType = 'line';
    else if (first(doc, 'pieChart') !== undefined) chartType = 'pie';
    else if (first(doc, 'areaChart') !== undefined) chartType = 'area';

    const firstSer = first(doc, 'ser');
    const cat = firstSer !== undefined ? first(firstSer, 'cat') : first(doc, 'cat');
    const strCache = cat !== undefined ? first(cat, 'strCache') : undefined;
    if (strCache !== undefined) {
      for (const pt of descendantsAll(strCache, 'pt')) {
        categories.push(child(pt, 'v')?.textContent ?? '');
      }
    }

    for (const ser of descendantsAll(doc, 'ser')) {
      const tx = child(ser, 'tx');
      const name =
        (tx !== undefined ? first(tx, 'v')?.textContent : undefined) ??
        (tx !== undefined ? first(tx, 't')?.textContent : undefined) ??
        'Série';
      const values: number[] = [];
      const val = child(ser, 'val');
      const numCache = val !== undefined ? first(val, 'numCache') : undefined;
      if (numCache !== undefined) {
        for (const pt of descendantsAll(numCache, 'pt')) {
          values.push(Number.parseFloat(child(pt, 'v')?.textContent ?? '0') || 0);
        }
      }
      series.push({ name, values });
    }
  } catch {
    /* keep defaults */
  }
  return { categories, series, chartType };
}

function registerMediaFromPath(
  ctx: ReadCtx,
  path: string,
  data: Uint8Array,
): string {
  const existing = ctx.mediaByPath.get(path);
  if (existing !== undefined) return existing;
  const ext = path.split('.').pop() ?? 'png';
  const mediaId = `img${String(ctx.media.length + 1)}`;
  ctx.media.push({
    id: mediaId,
    contentType: ext === 'jpeg' || ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
    dataBase64: encodeBase64(data),
    extension: ext,
    packagePath: path,
  });
  ctx.mediaByPath.set(path, mediaId);
  return mediaId;
}

function parseDrawingPosition(drawing: XmlElement): DrawingPosition | undefined {
  const anchor = first(drawing, 'anchor');
  if (anchor === undefined) return undefined;
  const posH = child(anchor, 'positionH');
  const posV = child(anchor, 'positionV');
  if (posH === undefined && posV === undefined) return undefined;
  const xRaw = child(posH, 'posOffset')?.textContent;
  const yRaw = child(posV, 'posOffset')?.textContent;
  const xEmu = xRaw !== undefined && Number.isFinite(Number(xRaw)) ? Number(xRaw) : undefined;
  const yEmu = yRaw !== undefined && Number.isFinite(Number(yRaw)) ? Number(yRaw) : undefined;
  const relH = attr(posH, 'relativeFrom');
  const relV = attr(posV, 'relativeFrom');
  return {
    xEmu,
    yEmu,
    relativeFromH:
      relH === 'page' || relH === 'margin' || relH === 'column' || relH === 'character'
        ? relH
        : undefined,
    relativeFromV:
      relV === 'page' || relV === 'margin' || relV === 'paragraph' || relV === 'line'
        ? relV
        : undefined,
  };
}

function parseDrawingDist(drawing: XmlElement): DrawingGeometry['distEmu'] {
  const host = first(drawing, 'anchor') ?? first(drawing, 'inline');
  if (host === undefined) return undefined;
  const top = numAttr(host, 'distT');
  const right = numAttr(host, 'distR');
  const bottom = numAttr(host, 'distB');
  const left = numAttr(host, 'distL');
  if (top === undefined && right === undefined && bottom === undefined && left === undefined) {
    return undefined;
  }
  return { top, right, bottom, left };
}

function parseShapeStyle(drawing: XmlElement): {
  fill?: string;
  stroke?: string;
  strokeWidthPt?: number;
} {
  const spPr = first(drawing, 'spPr');
  if (spPr === undefined) return {};
  const solidFill = child(spPr, 'solidFill');
  const fill = attr(child(solidFill, 'srgbClr'), 'val');
  const ln = child(spPr, 'ln');
  const stroke = attr(child(child(ln, 'solidFill'), 'srgbClr'), 'val');
  const wEmu = numAttr(ln, 'w');
  const strokeWidthPt = wEmu !== undefined ? wEmu / 12700 : undefined;
  return { fill, stroke, strokeWidthPt };
}

function parseDrawing(
  drawing: XmlElement,
  ctx: ReadCtx,
): ImageBlock | ShapeBlock | TextBoxBlock | ChartBlock | undefined {
  const rawDrawingXml = serializeXml(drawing);
  const rawRels = captureRawRels(drawing, ctx);
  const extent = parseExtent(drawing);
  const wrap = parseWrapMode(drawing);
  const position = parseDrawingPosition(drawing);
  const distEmu = parseDrawingDist(drawing);
  const docPr = first(drawing, 'docPr');
  const name = attr(docPr, 'name');
  const descr = attr(docPr, 'descr');

  // Chart?
  const chart = first(drawing, 'chart');
  if (chart !== undefined) {
    mark(ctx.report, 'preserved', 'embeddedObjects');
    ctx.chartSeq += 1;
    const rid = attr(chart, 'id');
    const target = rid !== undefined ? ctx.rels.get(rid) : undefined;
    let chartPartBase64: string | undefined;
    let chartPartPath: string | undefined;
    let categories: string[] = [];
    let series: Array<{ name: string; values: number[] }> = [];
    let chartType: ChartBlock['chartType'] = 'bar';
    if (target !== undefined) {
      chartPartPath = resolveMediaPath(target);
      const data = ctx.entries[chartPartPath];
      if (data !== undefined) {
        chartPartBase64 = encodeBase64(data);
        const parsed = parseChartPartXml(new TextDecoder().decode(data));
        categories = parsed.categories;
        series = parsed.series;
        chartType = parsed.chartType;
      }
    }
    const chartBlock: ChartBlock = {
      type: 'chart',
      chartType,
      categories,
      series,
      title: name,
      chartPartBase64,
      chartPartPath,
      rawDrawingXml,
      rawRels,
    };
    return chartBlock;
  }

  // Check text box BEFORE picture blip so a text box containing an inline image keeps its text.
  const txbx = first(drawing, 'txbxContent');
  const wsp = first(drawing, 'wsp');
  const txBoxAttr = wsp !== undefined && attr(child(wsp, 'cNvSpPr'), 'txBox') === '1';
  if (txbx !== undefined || txBoxAttr) {
    mark(ctx.report, 'preserved', 'images');
    const inner = txbx !== undefined ? parseBlockChildren(txbx, ctx) : [];
    const { fill, stroke } = parseShapeStyle(drawing);
    const box: TextBoxBlock = {
      type: 'textBox',
      fill,
      stroke,
      geometry: {
        widthEmu: extent.widthEmu,
        heightEmu: extent.heightEmu,
        wrap,
        position,
        distEmu,
        name: name ?? 'TextBox',
        description: descr,
      },
      blocks: inner.length > 0 ? inner : [{ type: 'paragraph', runs: [{ text: '' }] }],
      rawDrawingXml,
      rawRels,
    };
    return box;
  }

  // Picture
  const blip = first(drawing, 'blip');
  if (blip !== undefined) {
    const rid = attr(blip, 'embed');
    let mediaId = `img${String(ctx.media.length + 1)}`;
    if (rid !== undefined) {
      const target = ctx.rels.get(rid);
      if (target !== undefined) {
        const path = resolveMediaPath(target);
        const data = ctx.entries[path];
        if (data !== undefined) {
          mediaId = registerMediaFromPath(ctx, path, data);
          mark(ctx.report, 'preserved', 'images');
        } else {
          mark(ctx.report, 'degraded', 'images');
        }
      } else mark(ctx.report, 'degraded', 'images');
    } else mark(ctx.report, 'degraded', 'images');
    const image: ImageBlock = {
      type: 'image',
      mediaId,
      alt: descr ?? name,
      geometry: {
        widthEmu: extent.widthEmu,
        heightEmu: extent.heightEmu,
        wrap,
        position,
        distEmu,
        name,
        description: descr,
      },
      rawDrawingXml,
      rawRels,
    };
    return image;
  }

  // Shape
  if (wsp !== undefined || first(drawing, 'spPr') !== undefined) {
    mark(ctx.report, 'preserved', 'images');
    const prst = attr(first(drawing, 'prstGeom'), 'prst') ?? 'rect';
    const { fill, stroke, strokeWidthPt } = parseShapeStyle(drawing);
    const shape: ShapeBlock = {
      type: 'shape',
      shapeType: mapShapeType(prst),
      fill,
      stroke,
      strokeWidthPt,
      geometry: {
        widthEmu: extent.widthEmu,
        heightEmu: extent.heightEmu,
        wrap,
        position,
        distEmu,
        name: name ?? 'Shape',
        description: descr,
      },
      rawDrawingXml,
      rawRels,
    };
    return shape;
  }

  // Unrecognized drawing (e.g. SmartArt diagram): caller preserves verbatim as opaque run.
  return undefined;
}

function mapShapeType(prst: string): ShapeBlock['shapeType'] {
  switch (prst) {
    case 'ellipse':
      return 'ellipse';
    case 'line':
      return 'line';
    case 'roundRect':
      return 'roundRect';
    case 'triangle':
      return 'triangle';
    default:
      return 'rect';
  }
}

function resolveMediaPath(target: string): string {
  const cleaned = target.replace(/^\.\//, '').replace(/^\//, '');
  if (cleaned.startsWith('word/')) return cleaned;
  return `word/${cleaned}`;
}

function parseExtent(drawing: XmlElement): { widthEmu: number; heightEmu: number } {
  const extent = first(drawing, 'extent');
  if (extent === undefined) return { widthEmu: 3048000, heightEmu: 2286000 };
  return {
    widthEmu: numAttr(extent, 'cx') ?? 3048000,
    heightEmu: numAttr(extent, 'cy') ?? 2286000,
  };
}

function parseWrapMode(drawing: XmlElement): WrapMode {
  if (first(drawing, 'wrapSquare') !== undefined) return 'square';
  if (first(drawing, 'wrapTight') !== undefined) return 'tight';
  if (first(drawing, 'wrapThrough') !== undefined) return 'through';
  if (first(drawing, 'wrapTopAndBottom') !== undefined) return 'topAndBottom';
  const anchor = first(drawing, 'anchor');
  if (anchor !== undefined) {
    if (attr(anchor, 'behindDoc') === '1') return 'behind';
    if (first(drawing, 'wrapNone') !== undefined) return 'inFront';
    return 'square';
  }
  return 'inline';
}

function parseTable(tblEl: XmlElement, ctx: ReadCtx): Table {
  const tblPr = child(tblEl, 'tblPr');
  const styleId = attr(child(tblPr, 'tblStyle'), 'val');
  const tblW = child(tblPr, 'tblW');
  const widthTwips = tblW !== undefined ? numAttr(tblW, 'w') : undefined;
  const tblBorders = child(tblPr, 'tblBorders');
  let borderStyle: Table['borderStyle'];
  let borderColor: Table['borderColor'];
  let borderSizePt: Table['borderSizePt'];
  let borderKind: Table['borderKind'];
  if (tblBorders !== undefined) {
    const topEl = child(tblBorders, 'top');
    const bottomEl = child(tblBorders, 'bottom');
    const leftEl = child(tblBorders, 'left');
    const rightEl = child(tblBorders, 'right');
    const insideHEl = child(tblBorders, 'insideH');
    const insideVEl = child(tblBorders, 'insideV');
    const topVal = attr(topEl, 'val');
    const bottomVal = attr(bottomEl, 'val');
    const leftVal = attr(leftEl, 'val');
    const rightVal = attr(rightEl, 'val');
    const insideHVal = attr(insideHEl, 'val');
    const insideVVal = attr(insideVEl, 'val');
    const isNone = (v: string | undefined) => v === undefined || v === 'none' || v === 'nil';
    const activeEl = topEl ?? bottomEl ?? insideHEl;
    const rawKind = attr(activeEl, 'val');
    const rawColor = attr(activeEl, 'color')?.toUpperCase();
    const rawSz = numAttr(activeEl, 'sz');
    if (isNone(topVal) && isNone(bottomVal) && isNone(leftVal) && isNone(rightVal) && isNone(insideHVal) && isNone(insideVVal)) {
      borderStyle = 'none';
    } else if (!isNone(topVal) && !isNone(leftVal) && isNone(insideHVal) && isNone(insideVVal)) {
      borderStyle = 'outer';
    } else if (!isNone(topVal) && !isNone(bottomVal) && isNone(leftVal) && isNone(rightVal) && !isNone(insideHVal) && isNone(insideVVal)) {
      borderStyle = 'horizontal';
    } else if (!isNone(topVal) && !isNone(bottomVal) && isNone(leftVal) && isNone(rightVal) && isNone(insideHVal) && isNone(insideVVal)) {
      borderStyle = 'header';
    } else if (!isNone(topVal) && !isNone(insideHVal) && !isNone(insideVVal)) {
      borderStyle = 'grid';
    }
    if (borderStyle !== undefined && borderStyle !== 'none') {
      if (rawColor !== undefined && /^[0-9A-F]{6}$/.test(rawColor)) borderColor = rawColor;
      if (rawSz !== undefined && rawSz > 0) borderSizePt = Math.round((rawSz / 8) * 100) / 100;
      if (rawKind === 'single' || rawKind === 'double' || rawKind === 'dashed' || rawKind === 'dotted') {
        borderKind = rawKind;
      }
    }
  }

  const grid = child(tblEl, 'tblGrid');
  const columnWidthsTwips =
    grid !== undefined
      ? children(grid, 'gridCol')
          .map((g) => numAttr(g, 'w') ?? 0)
          .filter((n) => n > 0)
      : undefined;

  const rows: TableRow[] = [];
  for (const trEl of children(tblEl, 'tr')) {
    const trPr = child(trEl, 'trPr');
    const heightTwips = numAttr(child(trPr, 'trHeight'), 'val');
    const isHeader = trPr !== undefined && onOff(child(trPr, 'tblHeader')) ? true : undefined;
    const cantSplit = trPr !== undefined && onOff(child(trPr, 'cantSplit')) ? true : undefined;
    const cells: TableCell[] = [];
    for (const tcEl of children(trEl, 'tc')) {
      cells.push(parseTableCell(tcEl, ctx));
    }
    rows.push({
      cells,
      heightTwips,
      isHeader,
      cantSplit,
      trPrRawXml: trPr !== undefined ? serializeXml(trPr) : undefined,
    });
  }
  return {
    type: 'table',
    rows,
    styleId,
    borderStyle,
    borderColor,
    borderSizePt,
    borderKind,
    widthTwips,
    columnWidthsTwips,
    tblPrRawXml: tblPr !== undefined ? serializeXml(tblPr) : undefined,
    tblGridRawXml: grid !== undefined ? serializeXml(grid) : undefined,
  };
}

function parseTableCell(tcEl: XmlElement, ctx: ReadCtx): TableCell {
  const tcPr = child(tcEl, 'tcPr');
  const gridSpan = numAttr(child(tcPr, 'gridSpan'), 'val');
  const vMergeEl = child(tcPr, 'vMerge');
  let vMerge: TableCell['vMerge'];
  if (vMergeEl !== undefined) {
    // OOXML: w:vMerge w:val="restart" starts a merge; bare w:vMerge continues.
    const v = attr(vMergeEl, 'val');
    vMerge = v === 'restart' ? 'restart' : 'continue';
  }
  const shd = attr(child(tcPr, 'shd'), 'fill');
  const widthTwips = numAttr(child(tcPr, 'tcW'), 'w');

  const blocks: Block[] = [];
  for (const el of childElements(tcEl)) {
    const name = localName(el);
    if (name === 'tcPr') continue;
    if (name === 'tbl') {
      blocks.push(parseTable(el, ctx));
      mark(ctx.report, 'preserved', 'tables');
    } else if (name === 'p') {
      blocks.push(...parseParagraphElement(el, ctx));
    } else if (name === 'sdt') {
      const content = child(el, 'sdtContent');
      if (content !== undefined) blocks.push(...parseBlockChildren(content, ctx));
    }
  }

  return {
    blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', runs: [{ text: '' }] }],
    colSpan: gridSpan !== undefined && gridSpan > 1 ? gridSpan : undefined,
    vMerge,
    shading: shd !== undefined && shd !== 'auto' ? shd : undefined,
    widthTwips,
    tcPrRawXml: tcPr !== undefined ? serializeXml(tcPr) : undefined,
  };
}

function parseNotes(
  xml: string | undefined,
  tag: 'footnote' | 'endnote',
  ctx: ReadCtx,
): { notes: DocumentModel['footnotes']; specialXml?: string } {
  if (xml === undefined) return { notes: [] };
  try {
    const dom = parseXml(xml);
    const notes: DocumentModel['footnotes'] = [];
    const specialParts: string[] = [];
    for (const noteEl of descendantsAll(dom, tag)) {
      const type = attr(noteEl, 'type');
      if (type === 'separator' || type === 'continuationSeparator' || type === 'continuationNotice') {
        specialParts.push(serializeXml(noteEl));
        continue;
      }
      const id = attr(noteEl, 'id') ?? String(notes.length + 1);
      const blocks = parseBlockChildren(noteEl, ctx);
      notes.push({
        id: tag === 'footnote' ? `fn${id}` : `en${id}`,
        blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', runs: [{ text: '' }] }],
      });
    }
    if (notes.length > 0) {
      mark(ctx.report, 'preserved', tag === 'footnote' ? 'footnotes' : 'endnotes');
    }
    return {
      notes,
      specialXml: specialParts.length > 0 ? specialParts.join('') : undefined,
    };
  } catch {
    mark(ctx.report, 'degraded', tag === 'footnote' ? 'footnotes' : 'endnotes');
    return { notes: [] };
  }
}

function parseComments(xml: string | undefined, ctx: ReadCtx): DocumentModel['comments'] {
  if (xml === undefined) return [];
  try {
    const dom = parseXml(xml);
    const comments: DocumentModel['comments'] = [];
    for (const cEl of descendantsAll(dom, 'comment')) {
      const id = attr(cEl, 'id') ?? String(comments.length);
      const author = attr(cEl, 'author') ?? 'Unknown';
      const dateIso = attr(cEl, 'date') ?? new Date().toISOString();
      const blocks = parseBlockChildren(cEl, ctx);
      comments.push({
        id: `c${id}`,
        author,
        dateIso,
        blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', runs: [{ text: '' }] }],
        startBlock: 0,
        endBlock: 0,
      });
    }
    if (comments.length > 0) mark(ctx.report, 'preserved', 'comments');
    return comments;
  } catch {
    mark(ctx.report, 'degraded', 'comments');
    return [];
  }
}

function parseDocDefaults(dom: XmlDocument): DocDefaults | undefined {
  const root = first(dom, 'docDefaults');
  if (root === undefined) return undefined;
  const rPr = first(child(root, 'rPrDefault') ?? root, 'rPr');
  const pPr = first(child(root, 'pPrDefault') ?? root, 'pPr');
  const font = attr(child(rPr, 'rFonts'), 'ascii') ?? attr(child(rPr, 'rFonts'), 'hAnsi');
  const sz = numAttr(child(rPr, 'sz'), 'val');
  const spEl = child(pPr, 'spacing');
  const spacing =
    spEl === undefined
      ? undefined
      : {
          before: numAttr(spEl, 'before'),
          after: numAttr(spEl, 'after'),
          line: numAttr(spEl, 'line'),
          lineRule: attr(spEl, 'lineRule') as 'auto' | 'exact' | 'atLeast' | undefined,
        };
  const jc = attr(child(pPr, 'jc'), 'val');
  const defaults: DocDefaults = {
    run: {
      font,
      sizePt: sz !== undefined ? sz / 2 : undefined,
      bold: onOff(child(rPr, 'b')) || undefined,
      italic: onOff(child(rPr, 'i')) || undefined,
    },
    spacing,
    align: jcToAlign(jc),
  };
  return defaults;
}

function parseStyles(
  xml: string | undefined,
  ctx: ReadCtx,
): { styles: StyleDefinition[]; docDefaults?: DocDefaults } {
  if (xml === undefined) return { styles: cloneJson(BUILTIN_STYLES) };
  try {
    const dom = parseXml(xml);
    const docDefaults = parseDocDefaults(dom);
    const styles: StyleDefinition[] = [];
    const byId = new Map<string, StyleDefinition>();

    for (const styleEl of descendantsAll(dom, 'style')) {
      const type = attr(styleEl, 'type') ?? 'paragraph';
      if (type !== 'paragraph' && type !== 'character' && type !== 'table') continue;
      const id = attr(styleEl, 'styleId');
      if (id === undefined) continue;
      const name = attr(child(styleEl, 'name'), 'val') ?? id;
      const basedOn = attr(child(styleEl, 'basedOn'), 'val');
      const pPr = child(styleEl, 'pPr');
      const rPr = child(styleEl, 'rPr');
      const outlineLvl = numAttr(child(pPr, 'outlineLvl'), 'val');
      const outlineLevel =
        outlineLvl !== undefined ? outlineLvl + 1 : inferOutlineFromName(id, name);
      const jc = attr(child(pPr, 'jc'), 'val');
      const align = jcToAlign(jc);
      const indEl = child(pPr, 'ind');
      const indent =
        indEl === undefined
          ? undefined
          : {
              left: numAttr(indEl, 'left'),
              right: numAttr(indEl, 'right'),
              firstLine: numAttr(indEl, 'firstLine'),
            };
      const spEl = child(pPr, 'spacing');
      const spacing =
        spEl === undefined
          ? undefined
          : {
              before: numAttr(spEl, 'before'),
              after: numAttr(spEl, 'after'),
              line: numAttr(spEl, 'line'),
              lineRule: attr(spEl, 'lineRule') as 'auto' | 'exact' | 'atLeast' | undefined,
            };
      const bold = onOff(child(rPr, 'b'));
      const italic = onOff(child(rPr, 'i'));
      const underline = child(rPr, 'u') !== undefined && attr(child(rPr, 'u'), 'val') !== 'none';
      const strike = onOff(child(rPr, 'strike'));
      const font = attr(child(rPr, 'rFonts'), 'ascii') ?? attr(child(rPr, 'rFonts'), 'hAnsi');
      const sz = numAttr(child(rPr, 'sz'), 'val');
      const color = attr(child(rPr, 'color'), 'val');
      const keepNext = onOff(child(pPr, 'keepNext')) ? true : undefined;
      const keepLines = onOff(child(pPr, 'keepLines')) ? true : undefined;
      const widowEl = child(pPr, 'widowControl');
      const widowControl =
        widowEl === undefined ? undefined : onOff(widowEl) ? true : false;
      const def: StyleDefinition = {
        id,
        name,
        basedOn,
        kind: type as StyleDefinition['kind'],
        outlineLevel: outlineLevel > 0 ? outlineLevel : undefined,
        align,
        indent,
        spacing,
        keepNext,
        keepLines,
        widowControl,
        run: {
          bold: bold || undefined,
          italic: italic || undefined,
          underline: underline || undefined,
          strike: strike || undefined,
          font,
          sizePt: sz !== undefined ? sz / 2 : undefined,
          color: color === 'auto' ? undefined : color,
        },
      };
      styles.push(def);
      byId.set(id, def);
    }

    // Resolve outlineLevel inheritance via basedOn
    const resolveOutline = (id: string, seen = new Set<string>()): number => {
      if (seen.has(id)) return 0;
      seen.add(id);
      const s = byId.get(id);
      if (s === undefined) return 0;
      if (s.outlineLevel !== undefined && s.outlineLevel > 0) return s.outlineLevel;
      const inferred = inferOutlineFromName(s.id, s.name);
      if (inferred > 0) return inferred;
      if (s.basedOn !== undefined) return resolveOutline(s.basedOn, seen);
      return 0;
    };
    for (const s of styles) {
      const lvl = resolveOutline(s.id);
      if (lvl > 0) s.outlineLevel = lvl;
    }

    if (styles.length > 0) mark(ctx.report, 'preserved', 'styles');
    return {
      styles: styles.length > 0 ? styles : cloneJson(BUILTIN_STYLES),
      docDefaults,
    };
  } catch {
    mark(ctx.report, 'degraded', 'styles');
    return { styles: cloneJson(BUILTIN_STYLES) };
  }
}

function inferOutlineFromName(id: string, name: string): number {
  for (const raw of [id, name]) {
    const m =
      /^(?:heading|titre|überschrift|titulo|titolo)\s*([1-9])$/i.exec(raw.trim()) ??
      /^(?:Heading|Titre|Title|Überschrift)([1-9])$/i.exec(raw.trim());
    if (m?.[1] !== undefined) return Number.parseInt(m[1], 10);
  }
  return 0;
}

function parseNumbering(xml: string | undefined, ctx: ReadCtx): void {
  if (xml === undefined) return;
  try {
    const dom = parseXml(xml);
    for (const abs of descendantsAll(dom, 'abstractNum')) {
      const abstractId = attr(abs, 'abstractNumId') ?? '0';
      const levels = children(abs, 'lvl').map((lvl) => {
        const ilvl = numAttr(lvl, 'ilvl') ?? 0;
        const numFmt = attr(child(lvl, 'numFmt'), 'val') ?? 'decimal';
        const lvlText = attr(child(lvl, 'lvlText'), 'val');
        const start = numAttr(child(lvl, 'start'), 'val');
        return {
          ilvl,
          numFmt: numFmt === 'bullet' ? ('bullet' as const) : numFmt,
          lvlText,
          start,
        };
      });
      ctx.numberingAbstracts.push({ abstractId, levels });
    }
    for (const num of descendantsAll(dom, 'num')) {
      const numId = attr(num, 'numId') ?? '1';
      const abstractId = attr(child(num, 'abstractNumId'), 'val') ?? '0';
      ctx.numberingInstances.push({ numId, abstractId });
    }
    if (ctx.numberingInstances.length > 0) mark(ctx.report, 'preserved', 'lists');
  } catch {
    mark(ctx.report, 'degraded', 'lists');
  }
}

function resolveListType(numId: string, level: number, ctx: ReadCtx): 'bullet' | 'number' {
  const inst = ctx.numberingInstances.find((n) => n.numId === numId);
  if (inst === undefined) return numId === '1' ? 'bullet' : 'number';
  const abs = ctx.numberingAbstracts.find((a) => a.abstractId === inst.abstractId);
  const lvl = abs?.levels.find((l) => l.ilvl === level) ?? abs?.levels.find((l) => l.ilvl === 0);
  if (lvl?.numFmt === 'bullet') return 'bullet';
  return 'number';
}

function parseSectPr(sect: XmlElement): DocumentModel['sections'][0]['pageSetup'] {
  const pgSz = child(sect, 'pgSz');
  const pgMar = child(sect, 'pgMar');
  const width = numAttr(pgSz, 'w') ?? DEFAULT_PAGE_SETUP.widthTwips;
  const height = numAttr(pgSz, 'h') ?? DEFAULT_PAGE_SETUP.heightTwips;
  const orient = attr(pgSz, 'orient') === 'landscape' ? 'landscape' : 'portrait';
  const cols = child(sect, 'cols');
  const columns =
    cols === undefined
      ? undefined
      : {
          count: numAttr(cols, 'num') ?? 1,
          spaceTwips: numAttr(cols, 'space'),
          equalWidth: attr(cols, 'equalWidth') !== '0',
          separator: child(cols, 'sep') !== undefined || attr(cols, 'sep') === '1',
        };

  const bordersEl = child(sect, 'pgBorders');
  let pageBorders: DocumentModel['sections'][0]['pageSetup']['pageBorders'];
  if (bordersEl !== undefined) {
    const side = (name: 'top' | 'left' | 'bottom' | 'right') => {
      const el = child(bordersEl, name);
      if (el === undefined) return undefined;
      const style = (attr(el, 'val') ?? 'single') as 'single' | 'double' | 'dashed' | 'dotted' | 'none';
      return {
        style,
        color: attr(el, 'color'),
        size: numAttr(el, 'sz'),
        space: numAttr(el, 'space'),
      };
    };
    pageBorders = {
      top: side('top'),
      left: side('left'),
      bottom: side('bottom'),
      right: side('right'),
    };
  }

  const pgNum = child(sect, 'pgNumType');
  const pageNumbering =
    pgNum === undefined
      ? undefined
      : {
          start: numAttr(pgNum, 'start'),
          format: attr(pgNum, 'fmt') as
            | 'decimal'
            | 'upperRoman'
            | 'lowerRoman'
            | 'upperLetter'
            | 'lowerLetter'
            | undefined,
        };

  const docGrid = child(sect, 'docGrid');
  const docGridLinePitch =
    docGrid === undefined ? undefined : numAttr(docGrid, 'linePitch');

  return {
    widthTwips: width,
    heightTwips: height,
    orientation: orient,
    margins: {
      top: numAttr(pgMar, 'top') ?? 1440,
      right: numAttr(pgMar, 'right') ?? 1440,
      bottom: numAttr(pgMar, 'bottom') ?? 1440,
      left: numAttr(pgMar, 'left') ?? 1440,
      header: numAttr(pgMar, 'header'),
      footer: numAttr(pgMar, 'footer'),
      gutter: numAttr(pgMar, 'gutter'),
    },
    columns,
    pageBorders,
    pageNumbering,
    docGridLinePitch,
  };
}

function parseCore(
  xml: string | undefined,
  report?: CompatibilityReport,
): DocumentModel['meta'] {
  if (xml === undefined) return {};
  try {
    const dom = parseXml(xml);
    const title = first(dom, 'title')?.textContent ?? undefined;
    const creator = first(dom, 'creator')?.textContent ?? undefined;
    const subject = first(dom, 'subject')?.textContent ?? undefined;
    const keywords = first(dom, 'keywords')?.textContent ?? undefined;
    const createdIso = first(dom, 'created')?.textContent ?? undefined;
    const modifiedIso = first(dom, 'modified')?.textContent ?? undefined;
    const language = first(dom, 'language')?.textContent ?? undefined;
    return {
      title: title?.trim() || undefined,
      author: creator?.trim() || undefined,
      subject: subject?.trim() || undefined,
      keywords: keywords?.trim() || undefined,
      createdIso: createdIso?.trim() || undefined,
      modifiedIso: modifiedIso?.trim() || undefined,
      language: language?.trim() || undefined,
    };
  } catch {
    if (report !== undefined) mark(report, 'degraded', 'otherParts');
    return {};
  }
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

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
