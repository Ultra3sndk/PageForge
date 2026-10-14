/**
 * Reads a .docx package into a DocumentModel via a real OOXML DOM walk.
 */

import {
  BUILTIN_STYLES,
  DEFAULT_PAGE_SETUP,
  createEmptyDocument,
  type Align,
  type Block,
  type ChartBlock,
  type DocumentModel,
  type EquationBlock,
  type FormFieldBlock,
  type HeaderFooter,
  type ImageBlock,
  type NumberingAbstract,
  type NumberingInstance,
  type Paragraph,
  type Revision,
  type Run,
  type Section,
  type ShapeBlock,
  type StyleDefinition,
  type Table,
  type TableCell,
  type TableRow,
  type TextBoxBlock,
  type WrapMode,
} from '@pageforge/model';

import { encodeBase64 } from './base64.js';
import { emptyReport, mark, type CompatibilityReport } from './report.js';
import {
  attr,
  child,
  childElements,
  children,
  collectText,
  first,
  innerXml,
  isElement,
  localName,
  numAttr,
  parseXml,
  serializeXml,
} from './xml.js';
import { readText, unzip, type ZipEntries } from './zip.js';

export interface ReadResult {
  document: DocumentModel;
  report: CompatibilityReport;
}

interface ReadCtx {
  report: CompatibilityReport;
  entries: ZipEntries;
  rels: Map<string, string>;
  media: DocumentModel['media'];
  revisions: Revision[];
  numberingInstances: NumberingInstance[];
  numberingAbstracts: NumberingAbstract[];
  opaqueParts: NonNullable<DocumentModel['opaqueParts']>;
  hyperlinkTargets: Map<string, string>;
  revisionSeq: number;
  chartSeq: number;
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
  const hyperlinkTargets = new Map<string, string>();
  for (const [id, target] of rels) {
    // Hyperlinks use external targets; images use media/
    if (target.startsWith('http') || target.includes('://') || target.startsWith('mailto:')) {
      hyperlinkTargets.set(id, target);
    }
  }
  // Also pick relationship Type=hyperlink from raw rels xml
  const relsXml = readText(entries, 'word/_rels/document.xml.rels');
  if (relsXml !== undefined) {
    try {
      const relDoc = parseXml(relsXml);
      for (const rel of descendantsAll(relDoc, 'Relationship')) {
        const id = attr(rel, 'Id');
        const target = attr(rel, 'Target');
        const type = attr(rel, 'Type') ?? '';
        if (id !== undefined && target !== undefined && type.includes('hyperlink')) {
          hyperlinkTargets.set(id, target);
        }
      }
    } catch {
      /* ignore */
    }
  }

  const ctx: ReadCtx = {
    report,
    entries,
    rels,
    media: [],
    revisions: [],
    numberingInstances: [],
    numberingAbstracts: [],
    opaqueParts: [],
    hyperlinkTargets,
    revisionSeq: 0,
    chartSeq: 0,
  };

  parseNumbering(readText(entries, 'word/numbering.xml'), ctx);
  const styles = parseStyles(readText(entries, 'word/styles.xml'), ctx);
  const meta = parseCore(readText(entries, 'docProps/core.xml'));

  const docDom = parseXml(documentXml);
  const bodyEl = first(docDom, 'body');
  if (bodyEl === undefined) {
    return { document: createEmptyDocument(), report };
  }

  const { blocks, sections } = parseBodyWithSections(bodyEl, ctx);

  const footnotes = parseNotes(readText(entries, 'word/footnotes.xml'), 'footnote', ctx);
  const endnotes = parseNotes(readText(entries, 'word/endnotes.xml'), 'endnote', ctx);
  const comments = parseComments(readText(entries, 'word/comments.xml'), ctx);

  // Preserve chart / theme parts as opaque bags
  for (const path of Object.keys(entries)) {
    if (
      path.startsWith('word/charts/') ||
      path.startsWith('word/embeddings/') ||
      path === 'word/theme/theme1.xml'
    ) {
      const data = entries[path];
      if (data !== undefined) {
        ctx.opaqueParts.push({ path, dataBase64: encodeBase64(data) });
        if (path.startsWith('word/charts/')) mark(report, 'preserved', 'embeddedObjects');
        else mark(report, 'preserved', 'themes');
      }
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
    body: blocks.length > 0 ? blocks : createEmptyDocument().body,
    sections: sections.length > 0 ? sections : [{ pageSetup: cloneJson(DEFAULT_PAGE_SETUP) }],
    footnotes,
    endnotes,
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

function descendantsAll(root: Document | Element, name: string): Element[] {
  const out: Element[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 1 && localName(node) === name) out.push(node as Element);
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids.item(i);
      if (k !== null) walk(k);
    }
  };
  walk(root);
  return out;
}

function parseRels(xml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (xml === undefined) return map;
  try {
    const doc = parseXml(xml);
    for (const rel of descendantsAll(doc, 'Relationship')) {
      const id = attr(rel, 'Id');
      const target = attr(rel, 'Target');
      if (id !== undefined && target !== undefined) map.set(id, target);
    }
  } catch {
    /* ignore */
  }
  return map;
}

function parseBodyWithSections(
  bodyEl: Element,
  ctx: ReadCtx,
): { blocks: Block[]; sections: Section[] } {
  const blocks: Block[] = [];
  const sections: Section[] = [];
  let pendingSectionExtras: Partial<Section> = {};

  for (const el of childElements(bodyEl)) {
    const name = localName(el);
    if (name === 'tbl') {
      blocks.push(parseTable(el, ctx));
      mark(ctx.report, 'preserved', 'tables');
      continue;
    }
    if (name === 'sectPr') {
      sections.push(buildSection(el, ctx, pendingSectionExtras));
      pendingSectionExtras = {};
      continue;
    }
    if (name === 'p') {
      const pPr = child(el, 'pPr');
      const sectPr = pPr !== undefined ? child(pPr, 'sectPr') : undefined;
      const parsed = parseParagraphElement(el, ctx);
      for (const b of parsed) blocks.push(b);
      if (sectPr !== undefined) {
        const sectionIndex = sections.length;
        blocks.push({ type: 'sectionBreak', sectionIndex });
        sections.push(buildSection(sectPr, ctx, pendingSectionExtras));
        pendingSectionExtras = {};
      }
    }
  }

  if (sections.length === 0) {
    sections.push({ pageSetup: cloneJson(DEFAULT_PAGE_SETUP) });
  }
  return { blocks, sections };
}

function buildSection(sectPr: Element, ctx: ReadCtx, extras: Partial<Section>): Section {
  const pageSetup = parseSectPr(sectPr);
  const section: Section = { pageSetup, ...extras, ...parseHeaderFooterRefs(sectPr, ctx) };
  if (child(sectPr, 'titlePg') !== undefined) section.titlePage = true;
  return section;
}

function parseHeaderFooterRefs(sectPr: Element, ctx: ReadCtx): Partial<Section> {
  const out: Partial<Section> = {};
  for (const ref of children(sectPr, 'headerReference')) {
    const type = attr(ref, 'type') ?? 'default';
    const rid = attr(ref, 'id');
    if (rid === undefined) continue;
    const hf = loadHeaderFooter(rid, ctx);
    if (hf === undefined) continue;
    if (type === 'first') out.headerFirst = hf;
    else if (type === 'even') {
      out.headerEven = hf;
      out.differentOddEven = true;
    } else out.header = hf;
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  for (const ref of children(sectPr, 'footerReference')) {
    const type = attr(ref, 'type') ?? 'default';
    const rid = attr(ref, 'id');
    if (rid === undefined) continue;
    const hf = loadHeaderFooter(rid, ctx);
    if (hf === undefined) continue;
    if (type === 'first') out.footerFirst = hf;
    else if (type === 'even') {
      out.footerEven = hf;
      out.differentOddEven = true;
    } else out.footer = hf;
    mark(ctx.report, 'preserved', 'headersFooters');
  }
  return out;
}

function loadHeaderFooter(rid: string, ctx: ReadCtx): HeaderFooter | undefined {
  const target = ctx.rels.get(rid);
  if (target === undefined) return undefined;
  const path = `word/${target.replace(/^\.\//, '')}`;
  const xml = readText(ctx.entries, path);
  if (xml === undefined) return undefined;
  try {
    const dom = parseXml(xml);
    const root = first(dom, 'hdr') ?? first(dom, 'ftr');
    if (root === undefined) return { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] };
    const { blocks } = parseBodyWithSections(root, ctx);
    // Header/footer body is not a full document body — parse children as blocks only
    const simple = parseBlockChildren(root, ctx);
    return {
      blocks:
        simple.length > 0
          ? simple
          : blocks.length > 0
            ? blocks
            : [{ type: 'paragraph', runs: [{ text: '' }] }],
    };
  } catch {
    return { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] };
  }
}

function parseBlockChildren(parent: Element, ctx: ReadCtx): Block[] {
  const blocks: Block[] = [];
  for (const el of childElements(parent)) {
    const name = localName(el);
    if (name === 'tbl') {
      blocks.push(parseTable(el, ctx));
      mark(ctx.report, 'preserved', 'tables');
    } else if (name === 'p') {
      blocks.push(...parseParagraphElement(el, ctx));
    }
  }
  return blocks;
}

/**
 * Parses a paragraph: keeps text runs AND drawings in order; never drops text
 * when a drawing is present. Section breaks are handled by the caller.
 */
function parseParagraphElement(pEl: Element, ctx: ReadCtx): Block[] {
  // Page break only?
  for (const br of descendantsAll(pEl, 'br')) {
    if (attr(br, 'type') === 'page') {
      // Still may have other content — continue
    }
  }

  // Complex fields spanning the paragraph
  const fieldInstr = extractComplexFieldInstruction(pEl);
  if (fieldInstr !== undefined) {
    const result = collectText(pEl);
    if (/^TOC\b/i.test(fieldInstr)) {
      mark(ctx.report, 'preserved', 'toc');
      mark(ctx.report, 'preserved', 'fields');
      return [
        {
          type: 'toc',
          maxLevel: 3,
          field: { instruction: fieldInstr, result },
        },
      ];
    }
    if (/^INDEX\b/i.test(fieldInstr)) {
      mark(ctx.report, 'preserved', 'fields');
      return [{ type: 'index', field: { instruction: fieldInstr, result } }];
    }
    if (/^REF\b/i.test(fieldInstr)) {
      mark(ctx.report, 'preserved', 'fields');
      const target = fieldInstr.replace(/^REF\s+/i, '').split(/\s+/)[0] ?? '';
      return [
        {
          type: 'crossRef',
          target,
          kind: 'bookmark',
          display: 'text',
          result,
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
    const type = resolveListType(numId, ctx);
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

  const bookmark = attr(child(pEl, 'bookmarkStart'), 'name');
  const runs = parseParagraphContent(pEl, ctx);

  // Detect page-break-only paragraph
  const onlyBreak =
    runs.every((r) => r.text === '' && r.drawing === undefined && r.noteRef === undefined) &&
    descendantsAll(pEl, 'br').some((br) => attr(br, 'type') === 'page');
  if (onlyBreak) return [{ type: 'pageBreak' }];

  // Form field paragraph?
  const form = detectFormField(pEl, fieldInstr);
  if (form !== undefined) {
    mark(ctx.report, 'preserved', 'fields');
    return [form];
  }

  // Promote drawing-only paragraphs to body-level blocks (editor insertImage API).
  const drawingRuns = runs.filter((r) => r.drawing !== undefined);
  const textish = runs.filter(
    (r) =>
      r.drawing === undefined &&
      (r.text.length > 0 ||
        r.noteRef !== undefined ||
        r.commentRef !== undefined ||
        r.field !== undefined),
  );
  if (drawingRuns.length === 1 && textish.length === 0 && drawingRuns[0]?.drawing !== undefined) {
    return [drawingRuns[0].drawing];
  }

  const para: Paragraph = {
    type: 'paragraph',
    styleId,
    align,
    indent,
    spacing,
    list,
    bookmark,
    runs: runs.length > 0 ? runs : [{ text: '' }],
  };
  return [para];
}

function detectFormField(pEl: Element, instr: string | undefined): FormFieldBlock | undefined {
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

function extractComplexFieldInstruction(pEl: Element): string | undefined {
  const parts: string[] = [];
  for (const el of descendantsAll(pEl, 'instrText')) {
    parts.push(el.textContent ?? '');
  }
  const joined = parts.join('').trim();
  return joined.length > 0 ? joined : undefined;
}

function parseParagraphContent(pEl: Element, ctx: ReadCtx): Run[] {
  const runs: Run[] = [];
  let fieldBuffer: { instruction: string; collecting: boolean } | undefined;

  const visit = (el: Element, link?: string, revisionId?: string): void => {
    const name = localName(el);
    if (name === 'pPr') return;
    if (name === 'bookmarkStart' || name === 'bookmarkEnd') return;
    if (name === 'proofErr') return;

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
        blockIndex: 0,
        text,
        status: 'pending',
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
      // delText nodes
      let text = '';
      for (const dt of descendantsAll(el, 'delText')) text += dt.textContent ?? '';
      if (text === '') text = collectText(el);
      ctx.revisions.push({
        id,
        kind: 'delete',
        author,
        dateIso,
        blockIndex: 0,
        text,
        status: 'pending',
      });
      mark(ctx.report, 'preserved', 'trackedChanges');
      runs.push({ text, revisionId: id, strike: true });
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
        field: { instruction: 'OMATH', result: collectText(el) },
        rawXml: serializeXml(el),
      });
      return;
    }

    if (name === 'r') {
      // Field char state machine
      const fldChar = child(el, 'fldChar');
      if (fldChar !== undefined) {
        const typ = attr(fldChar, 'type') ?? attr(fldChar, 'fldCharType');
        if (typ === 'begin') fieldBuffer = { instruction: '', collecting: true };
        else if (typ === 'separate' && fieldBuffer !== undefined) fieldBuffer.collecting = false;
        else if (typ === 'end') fieldBuffer = undefined;
        return;
      }
      const instrText = child(el, 'instrText');
      if (instrText !== undefined) {
        if (fieldBuffer !== undefined) {
          fieldBuffer.instruction += instrText.textContent ?? '';
        }
        return;
      }

      // Drawings may be direct children or under mc:AlternateContent/mc:Choice.
      const drawings = [
        ...children(el, 'drawing'),
        ...descendantsAll(el, 'Choice').flatMap((choice) => children(choice, 'drawing')),
      ];
      // Deduplicate by object identity
      const seenDraw = new Set<Element>();
      let hadDrawing = false;
      for (const drawing of drawings) {
        if (seenDraw.has(drawing)) continue;
        seenDraw.add(drawing);
        const drawn = parseDrawing(drawing, ctx);
        if (drawn !== undefined) {
          runs.push({ text: '', drawing: drawn, link, revisionId });
          hadDrawing = true;
        }
      }
      if (hadDrawing) {
        // Sibling text only — never harvest w:t from inside DrawingML/txbxContent.
        const text = collectRunText(el);
        if (text.length > 0) runs.push(parseRunFormatting(el, text, link, revisionId));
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

      // object / chart
      const object = child(el, 'object') ?? child(el, 'drawing');
      void object;

      const text = collectRunText(el);
      if (fieldBuffer !== undefined && !fieldBuffer.collecting && text.length > 0) {
        runs.push({
          ...parseRunFormatting(el, text, link, revisionId),
          field: {
            instruction: fieldBuffer.instruction.trim(),
            result: text,
          },
        });
        mark(ctx.report, 'preserved', 'fields');
        return;
      }
      if (text.length > 0 || child(el, 'tab') !== undefined || child(el, 'br') !== undefined) {
        runs.push(parseRunFormatting(el, text, link, revisionId));
      }
      return;
    }

    // Nested containers
    for (const childEl of childElements(el)) visit(childEl, link, revisionId);
  };

  for (const el of childElements(pEl)) visit(el);
  return runs;
}

function collectRunText(rEl: Element): string {
  let out = '';
  for (const el of childElements(rEl)) {
    const name = localName(el);
    if (name === 't') out += el.textContent ?? '';
    else if (name === 'tab') out += '\t';
    else if (name === 'br') out += '\n';
    else if (name === 'delText') out += el.textContent ?? '';
  }
  return out;
}

function parseRunFormatting(
  rEl: Element,
  text: string,
  link?: string,
  revisionId?: string,
): Run {
  const rPr = child(rEl, 'rPr');
  const bold = onOff(child(rPr, 'b'));
  const italic = onOff(child(rPr, 'i'));
  const underline = child(rPr, 'u') !== undefined && attr(child(rPr, 'u'), 'val') !== 'none';
  const strike = onOff(child(rPr, 'strike')) || onOff(child(rPr, 'dstrike'));
  const highlight = attr(child(rPr, 'highlight'), 'val');
  const font = attr(child(rPr, 'rFonts'), 'ascii') ?? attr(child(rPr, 'rFonts'), 'hAnsi');
  const sz = numAttr(child(rPr, 'sz'), 'val');
  const color = attr(child(rPr, 'color'), 'val');
  return {
    text,
    bold: bold || undefined,
    italic: italic || undefined,
    underline: underline || undefined,
    strike: strike || undefined,
    highlight,
    font,
    sizePt: sz !== undefined ? sz / 2 : undefined,
    color: color === 'auto' ? undefined : color,
    link,
    revisionId,
  };
}

function onOff(el: Element | undefined): boolean {
  if (el === undefined) return false;
  const v = attr(el, 'val');
  if (v === '0' || v === 'false' || v === 'off') return false;
  return true;
}

function parseDrawing(
  drawing: Element,
  ctx: ReadCtx,
): ImageBlock | ShapeBlock | TextBoxBlock | undefined {
  const extent = parseExtent(drawing);
  const wrap = parseWrapMode(drawing);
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
    if (target !== undefined) {
      chartPartPath = `word/${target.replace(/^\.\//, '')}`;
      const data = ctx.entries[chartPartPath];
      if (data !== undefined) chartPartBase64 = encodeBase64(data);
    }
    // Represent as chart block stored via a run drawing? Use shape-like Image — better as Chart via caller
    // Return a shape placeholder; charts become ChartBlock at paragraph level when alone.
    void chartPartBase64;
    void chartPartPath;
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
          const ext = path.split('.').pop() ?? 'png';
          ctx.media.push({
            id: mediaId,
            contentType: ext === 'jpeg' || ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
            dataBase64: encodeBase64(data),
            extension: ext,
          });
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
        name,
        description: descr,
      },
    };
    return image;
  }

  // Text box?
  const txbx = first(drawing, 'txbxContent');
  const wsp = first(drawing, 'wsp');
  const txBoxAttr = wsp !== undefined && attr(child(wsp, 'cNvSpPr'), 'txBox') === '1';
  if (txbx !== undefined || txBoxAttr) {
    mark(ctx.report, 'preserved', 'images');
    const inner = txbx !== undefined ? parseBlockChildren(txbx, ctx) : [];
    const box: TextBoxBlock = {
      type: 'textBox',
      geometry: {
        widthEmu: extent.widthEmu,
        heightEmu: extent.heightEmu,
        wrap,
        name: name ?? 'TextBox',
      },
      blocks: inner.length > 0 ? inner : [{ type: 'paragraph', runs: [{ text: '' }] }],
    };
    return box;
  }

  // Shape
  if (wsp !== undefined || first(drawing, 'spPr') !== undefined) {
    mark(ctx.report, 'preserved', 'images');
    const prst = attr(first(drawing, 'prstGeom'), 'prst') ?? 'rect';
    const shape: ShapeBlock = {
      type: 'shape',
      shapeType: mapShapeType(prst),
      geometry: {
        widthEmu: extent.widthEmu,
        heightEmu: extent.heightEmu,
        wrap,
        name: name ?? 'Shape',
      },
    };
    return shape;
  }

  mark(ctx.report, 'degraded', 'images');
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

function parseExtent(drawing: Element): { widthEmu: number; heightEmu: number } {
  const extent = first(drawing, 'extent');
  if (extent === undefined) return { widthEmu: 3048000, heightEmu: 2286000 };
  return {
    widthEmu: numAttr(extent, 'cx') ?? 3048000,
    heightEmu: numAttr(extent, 'cy') ?? 2286000,
  };
}

function parseWrapMode(drawing: Element): WrapMode {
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

function parseTable(tblEl: Element, ctx: ReadCtx): Table {
  const tblPr = child(tblEl, 'tblPr');
  const styleId = attr(child(tblPr, 'tblStyle'), 'val');
  const tblW = child(tblPr, 'tblW');
  const widthTwips = tblW !== undefined ? numAttr(tblW, 'w') : undefined;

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
    const cells: TableCell[] = [];
    for (const tcEl of children(trEl, 'tc')) {
      cells.push(parseTableCell(tcEl, ctx));
    }
    rows.push({ cells, heightTwips });
  }
  return {
    type: 'table',
    rows,
    styleId,
    widthTwips,
    columnWidthsTwips,
  };
}

function parseTableCell(tcEl: Element, ctx: ReadCtx): TableCell {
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
    }
  }

  return {
    blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', runs: [{ text: '' }] }],
    colSpan: gridSpan !== undefined && gridSpan > 1 ? gridSpan : undefined,
    vMerge,
    shading: shd !== undefined && shd !== 'auto' ? shd : undefined,
    widthTwips,
  };
}

function parseNotes(
  xml: string | undefined,
  tag: 'footnote' | 'endnote',
  ctx: ReadCtx,
): DocumentModel['footnotes'] {
  if (xml === undefined) return [];
  try {
    const dom = parseXml(xml);
    const notes: DocumentModel['footnotes'] = [];
    for (const noteEl of descendantsAll(dom, tag)) {
      const type = attr(noteEl, 'type');
      if (type === 'separator' || type === 'continuationSeparator') continue;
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
    return notes;
  } catch {
    return [];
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
    return [];
  }
}

function parseStyles(xml: string | undefined, ctx: ReadCtx): StyleDefinition[] {
  if (xml === undefined) return cloneJson(BUILTIN_STYLES);
  try {
    const dom = parseXml(xml);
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
      let outlineLevel =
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
      const underline = child(rPr, 'u') !== undefined;
      const strike = onOff(child(rPr, 'strike'));
      const font = attr(child(rPr, 'rFonts'), 'ascii') ?? attr(child(rPr, 'rFonts'), 'hAnsi');
      const sz = numAttr(child(rPr, 'sz'), 'val');
      const color = attr(child(rPr, 'color'), 'val');
      const def: StyleDefinition = {
        id,
        name,
        basedOn,
        kind: type as StyleDefinition['kind'],
        outlineLevel: outlineLevel > 0 ? outlineLevel : undefined,
        align,
        indent,
        spacing,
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
    return styles.length > 0 ? styles : cloneJson(BUILTIN_STYLES);
  } catch {
    return cloneJson(BUILTIN_STYLES);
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
    /* ignore */
  }
}

function resolveListType(numId: string, ctx: ReadCtx): 'bullet' | 'number' {
  const inst = ctx.numberingInstances.find((n) => n.numId === numId);
  if (inst === undefined) return numId === '1' ? 'bullet' : 'number';
  const abs = ctx.numberingAbstracts.find((a) => a.abstractId === inst.abstractId);
  const lvl0 = abs?.levels.find((l) => l.ilvl === 0);
  if (lvl0?.numFmt === 'bullet') return 'bullet';
  return 'number';
}

function parseSectPr(sect: Element): DocumentModel['sections'][0]['pageSetup'] {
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

  return {
    widthTwips: width,
    heightTwips: height,
    orientation: orient,
    margins: {
      top: numAttr(pgMar, 'top') ?? 1440,
      right: numAttr(pgMar, 'right') ?? 1440,
      bottom: numAttr(pgMar, 'bottom') ?? 1440,
      left: numAttr(pgMar, 'left') ?? 1440,
    },
    columns,
    pageBorders,
    pageNumbering,
  };
}

function parseCore(xml: string | undefined): DocumentModel['meta'] {
  if (xml === undefined) return {};
  try {
    const dom = parseXml(xml);
    const title = first(dom, 'title')?.textContent ?? undefined;
    const creator = first(dom, 'creator')?.textContent ?? undefined;
    return {
      title: title?.trim() || undefined,
      author: creator?.trim() || undefined,
    };
  } catch {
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

// Silence unused import warning for isElement / ChartBlock when tree-shaken
void isElement;
void (null as unknown as ChartBlock);
