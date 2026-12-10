/**
 * DOM-based OOXML smart-merge helpers built on `@xmldom/xmldom`.
 *
 * When a paragraph, run, table, row, cell, section, or drawing was imported
 * from an existing `.docx`, its original serialized property bag (`pPrRawXml`,
 * `rPrRawXml`, `tblPrRawXml`, `trPrRawXml`, `tcPrRawXml`, `sectPrRawXml`,
 * `rawDrawingXml`) is retained on the model. On write:
 *   - Every untouched property keeps its exact original OOXML element &
 *     attributes (border colors/dashes, theme colors, character spacing,
 *     horizontal scaling, floating tables, cell margins, continuous breaks…).
 *   - Any property edited through PageForge's model/UI updates, inserts, or
 *     removes ONLY that child element in strict ECMA-376 schema order.
 */

import type {
  Align,
  ImageBlock,
  Paragraph,
  ParagraphBorder,
  Run,
  Section,
  ShapeBlock,
  Spacing,
  TabStop,
  Table,
  TableCell,
  TableRow,
  WrapMode,
} from '@pageforge/model';

import { SECTPR_CHILD_ORDER } from './schema.js';
import {
  OOXML_NAMESPACES,
  attr,
  child,
  childElements,
  children,
  escapeXml,
  first,
  localName,
  numAttr,
  parseXml,
  serializeXml,
  type XmlDocument,
  type XmlElement,
} from './xml.js';

const PPR_CHILD_ORDER: readonly string[] = [
  'pStyle',
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'framePr',
  'widowControl',
  'numPr',
  'suppressLineNumbers',
  'pBdr',
  'shd',
  'tabs',
  'suppressAutoHyphens',
  'kinsoku',
  'wordWrap',
  'overflowPunct',
  'topLinePunct',
  'autoSpaceDE',
  'autoSpaceDN',
  'bidi',
  'adjustRightInd',
  'snapToGrid',
  'spacing',
  'ind',
  'contextualSpacing',
  'mirrorIndents',
  'suppressOverlap',
  'jc',
  'textDirection',
  'textAlignment',
  'textboxTightWrap',
  'outlineLvl',
  'divId',
  'cnfStyle',
  'rPr',
  'sectPr',
  'pPrChange',
];

const RPR_CHILD_ORDER: readonly string[] = [
  'rStyle',
  'rFonts',
  'b',
  'bCs',
  'i',
  'iCs',
  'caps',
  'smallCaps',
  'strike',
  'dstrike',
  'outline',
  'shadow',
  'emboss',
  'imprint',
  'noProof',
  'snapToGrid',
  'vanish',
  'webHidden',
  'color',
  'spacing',
  'w',
  'kern',
  'position',
  'sz',
  'szCs',
  'highlight',
  'u',
  'effect',
  'bdr',
  'shd',
  'fitText',
  'vertAlign',
  'rtl',
  'cs',
  'em',
  'lang',
  'eastAsianLayout',
  'specVanish',
  'oMath',
  'rPrChange',
];

const TBLPR_CHILD_ORDER: readonly string[] = [
  'tblStyle',
  'tblpPr',
  'tblOverlap',
  'bidiVisual',
  'tblStyleRowBandSize',
  'tblStyleColBandSize',
  'tblW',
  'jc',
  'tblCellSpacing',
  'tblInd',
  'tblBorders',
  'shd',
  'tblLayout',
  'tblCellMar',
  'tblLook',
  'tblCaption',
  'tblDescription',
  'tblPrChange',
];

const TRPR_CHILD_ORDER: readonly string[] = [
  'cnfStyle',
  'divId',
  'gridBefore',
  'gridAfter',
  'wBefore',
  'wAfter',
  'cantSplit',
  'trHeight',
  'tblHeader',
  'tblCellSpacing',
  'jc',
  'hidden',
  'ins',
  'del',
  'trPrChange',
];

const TCPR_CHILD_ORDER: readonly string[] = [
  'cnfStyle',
  'tcW',
  'gridSpan',
  'hMerge',
  'vMerge',
  'tcBorders',
  'shd',
  'noWrap',
  'tcMar',
  'textDirection',
  'tcFitText',
  'vAlign',
  'hideMark',
  'headers',
  'cellIns',
  'cellDel',
  'cellMerge',
  'tcPrChange',
];

function parseFragment(fragmentXml: string): { doc: XmlDocument; el: XmlElement } | undefined {
  try {
    const doc = parseXml(`<__pf_wrap ${OOXML_NAMESPACES}>${fragmentXml}</__pf_wrap>`);
    const root = doc.documentElement;
    if (root === null) return undefined;
    const kids = childElements(root);
    const el = kids[0];
    if (el === undefined) return undefined;
    return { doc, el };
  } catch {
    return undefined;
  }
}

function parseElementsFragment(fragmentXml: string): XmlElement[] {
  if (fragmentXml.trim() === '') return [];
  try {
    const doc = parseXml(`<__pf_wrap ${OOXML_NAMESPACES}>${fragmentXml}</__pf_wrap>`);
    const root = doc.documentElement;
    if (root === null) return [];
    return childElements(root);
  } catch {
    return [];
  }
}

function removeChildrenNamed(parent: XmlElement, name: string): void {
  for (const el of children(parent, name)) {
    parent.removeChild(el);
  }
}

function insertOrdered(
  parent: XmlElement,
  doc: XmlDocument,
  newXml: string,
  order: readonly string[],
): void {
  const newEls = parseElementsFragment(newXml);
  for (const rawEl of newEls) {
    const imported = doc.importNode(rawEl, true) as XmlElement;
    const targetName = localName(imported);
    const targetIdx = order.indexOf(targetName);
    let refNode: XmlElement | null = null;
    if (targetIdx !== -1) {
      for (const existing of childElements(parent)) {
        const existingIdx = order.indexOf(localName(existing));
        if (existingIdx !== -1 && existingIdx > targetIdx) {
          refNode = existing;
          break;
        }
      }
    }
    if (refNode !== null) {
      parent.insertBefore(imported, refNode);
    } else {
      parent.appendChild(imported);
    }
  }
}

function replaceChildOrdered(
  parent: XmlElement,
  doc: XmlDocument,
  childName: string,
  newXml: string | undefined,
  order: readonly string[],
): void {
  removeChildrenNamed(parent, childName);
  if (newXml !== undefined && newXml !== '') {
    insertOrdered(parent, doc, newXml, order);
  }
}

function onOffXml(el: XmlElement | undefined): boolean {
  if (el === undefined) return false;
  const v = attr(el, 'val');
  if (v === '0' || v === 'false' || v === 'off') return false;
  return true;
}

function jcToAlignLocal(jc: string | undefined): Align | undefined {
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

function alignToJc(align: Align): string {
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

function classifyPBdr(pBdrEl: XmlElement | undefined): ParagraphBorder | undefined {
  if (pBdrEl === undefined) return undefined;
  const active = (side: string): boolean => {
    const v = attr(child(pBdrEl, side), 'val');
    return v !== undefined && v !== 'none' && v !== 'nil';
  };
  const hasTop = active('top');
  const hasBottom = active('bottom');
  const hasLeft = active('left');
  const hasRight = active('right');
  if (hasTop && hasBottom && hasLeft && hasRight) return 'box';
  if (hasLeft && !hasTop && !hasBottom && !hasRight) return 'left-accent';
  if (hasBottom && !hasTop && !hasLeft && !hasRight) return 'bottom';
  return undefined;
}

function extractPShading(pPr: XmlElement): string | undefined {
  const fill = attr(child(pPr, 'shd'), 'fill');
  return fill !== undefined && /^[0-9A-Fa-f]{6}$/.test(fill) ? fill.toUpperCase() : undefined;
}

function extractSpacing(spEl: XmlElement | undefined): Spacing | undefined {
  if (spEl === undefined) return undefined;
  return {
    before: numAttr(spEl, 'before'),
    after: numAttr(spEl, 'after'),
    line: numAttr(spEl, 'line'),
    lineRule: attr(spEl, 'lineRule') as Spacing['lineRule'],
  };
}

function spacingEqual(a: Spacing | undefined, b: Spacing | undefined): boolean {
  return (
    a?.before === b?.before &&
    a?.after === b?.after &&
    a?.line === b?.line &&
    a?.lineRule === b?.lineRule
  );
}

function extractIndent(
  indEl: XmlElement | undefined,
): { left?: number; right?: number; firstLine?: number } | undefined {
  if (indEl === undefined) return undefined;
  return {
    left: numAttr(indEl, 'left'),
    right: numAttr(indEl, 'right'),
    firstLine: numAttr(indEl, 'firstLine'),
  };
}

function indentEqual(
  a: Paragraph['indent'],
  b: Paragraph['indent'],
): boolean {
  return a?.left === b?.left && a?.right === b?.right && a?.firstLine === b?.firstLine;
}

function extractTabs(tabsEl: XmlElement | undefined): TabStop[] | undefined {
  if (tabsEl === undefined) return undefined;
  const out: TabStop[] = [];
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
    out.push({ posTwips: pos, align: val, leader });
  }
  return out.length > 0 ? out : undefined;
}

function tabsEqual(a: TabStop[] | undefined, b: TabStop[] | undefined): boolean {
  const al = a ?? [];
  const bl = b ?? [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    const x = al[i];
    const y = bl[i];
    if (
      x?.posTwips !== y?.posTwips ||
      x?.align !== y?.align ||
      (x?.leader ?? 'none') !== (y?.leader ?? 'none')
    ) {
      return false;
    }
  }
  return true;
}

/** Strips any `<w:sectPr>` child from a serialized `<w:pPr>` fragment. */
export function stripSectPrFromPPrXml(rawPPrXml: string): string | undefined {
  const parsed = parseFragment(rawPPrXml);
  if (parsed === undefined) return undefined;
  removeChildrenNamed(parsed.el, 'sectPr');
  return childElements(parsed.el).length > 0 ? serializeXml(parsed.el) : undefined;
}

/**
 * Merges a paragraph's model fields onto its original `pPrRawXml`.
 * Returns `undefined` if `rawPPrXml` cannot be parsed (caller falls back to fresh build).
 */
export function mergePPrWithRaw(
  rawPPrXml: string,
  p: Paragraph,
  freshSectPrXml: string | undefined,
): string | undefined {
  const parsed = parseFragment(rawPPrXml);
  if (parsed === undefined) return undefined;
  const { doc, el } = parsed;

  // 1. pStyle
  const origStyle = attr(child(el, 'pStyle'), 'val');
  if (origStyle !== p.styleId) {
    replaceChildOrdered(
      el,
      doc,
      'pStyle',
      p.styleId !== undefined ? `<w:pStyle w:val="${escapeXml(p.styleId)}"/>` : undefined,
      PPR_CHILD_ORDER,
    );
  }

  // 2. keepNext
  const origKeepNext = onOffXml(child(el, 'keepNext')) ? true : undefined;
  if (origKeepNext !== p.keepNext) {
    replaceChildOrdered(
      el,
      doc,
      'keepNext',
      p.keepNext === true ? '<w:keepNext/>' : undefined,
      PPR_CHILD_ORDER,
    );
  }

  // 3. keepLines
  const origKeepLines = onOffXml(child(el, 'keepLines')) ? true : undefined;
  if (origKeepLines !== p.keepLines) {
    replaceChildOrdered(
      el,
      doc,
      'keepLines',
      p.keepLines === true ? '<w:keepLines/>' : undefined,
      PPR_CHILD_ORDER,
    );
  }

  // 4. widowControl
  const origWidowEl = child(el, 'widowControl');
  const origWidow = origWidowEl === undefined ? undefined : onOffXml(origWidowEl);
  if (origWidow !== p.widowControl) {
    const xml =
      p.widowControl === false
        ? '<w:widowControl w:val="0"/>'
        : p.widowControl === true
          ? '<w:widowControl/>'
          : undefined;
    replaceChildOrdered(el, doc, 'widowControl', xml, PPR_CHILD_ORDER);
  }

  // 5. numPr
  const origNumPr = child(el, 'numPr');
  const origIlvl = origNumPr !== undefined ? (numAttr(child(origNumPr, 'ilvl'), 'val') ?? 0) : undefined;
  const origNumId = origNumPr !== undefined ? (attr(child(origNumPr, 'numId'), 'val') ?? '1') : undefined;
  const modelNumId = p.list !== undefined ? (p.list.numId ?? (p.list.type === 'bullet' ? '1' : '2')) : undefined;
  const modelIlvl = p.list?.level;
  if (origNumId !== modelNumId || origIlvl !== modelIlvl) {
    const xml =
      p.list !== undefined && modelNumId !== undefined
        ? `<w:numPr><w:ilvl w:val="${String(p.list.level)}"/><w:numId w:val="${escapeXml(modelNumId)}"/></w:numPr>`
        : undefined;
    replaceChildOrdered(el, doc, 'numPr', xml, PPR_CHILD_ORDER);
  }

  // 6. pBdr — preserve exact original borders (dashed/black/space/theme) unless user changed border preset
  const origBorder = classifyPBdr(child(el, 'pBdr'));
  const modelBorder = p.border === 'none' ? undefined : p.border;
  if (origBorder !== modelBorder) {
    let xml: string | undefined;
    if (modelBorder === 'bottom') {
      xml = '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="94A3B8"/></w:pBdr>';
    } else if (modelBorder === 'box') {
      const e = 'w:val="single" w:sz="6" w:space="6" w:color="94A3B8"';
      xml = `<w:pBdr><w:top ${e}/><w:left ${e}/><w:bottom ${e}/><w:right ${e}/></w:pBdr>`;
    } else if (modelBorder === 'left-accent') {
      xml = '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="1D4ED8"/></w:pBdr>';
    }
    replaceChildOrdered(el, doc, 'pBdr', xml, PPR_CHILD_ORDER);
  }

  // 7. shd — preserve exact original shading unless user changed shading fill
  const origShd = extractPShading(el);
  const modelShd =
    p.shading !== undefined && /^[0-9A-Fa-f]{6}$/.test(p.shading)
      ? p.shading.toUpperCase()
      : undefined;
  if (origShd !== modelShd) {
    replaceChildOrdered(
      el,
      doc,
      'shd',
      modelShd !== undefined
        ? `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(modelShd)}"/>`
        : undefined,
      PPR_CHILD_ORDER,
    );
  }

  // 8. tabs
  const origTabs = extractTabs(child(el, 'tabs'));
  if (!tabsEqual(origTabs, p.tabs)) {
    const xml =
      p.tabs !== undefined && p.tabs.length > 0
        ? `<w:tabs>${p.tabs
            .map((t) => {
              const leaderAttr =
                t.leader !== undefined && t.leader !== 'none'
                  ? ` w:leader="${escapeXml(t.leader)}"`
                  : '';
              return `<w:tab w:val="${escapeXml(t.align)}"${leaderAttr} w:pos="${String(Math.round(t.posTwips))}"/>`;
            })
            .join('')}</w:tabs>`
        : undefined;
    replaceChildOrdered(el, doc, 'tabs', xml, PPR_CHILD_ORDER);
  }

  // 9. spacing — preserve beforeAutospacing/afterAutospacing unless model spacing changed
  const origSpacing = extractSpacing(child(el, 'spacing'));
  if (!spacingEqual(origSpacing, p.spacing)) {
    let xml: string | undefined;
    if (p.spacing !== undefined) {
      const attrs: string[] = [];
      if (p.spacing.before !== undefined) attrs.push(`w:before="${String(p.spacing.before)}"`);
      if (p.spacing.after !== undefined) attrs.push(`w:after="${String(p.spacing.after)}"`);
      if (p.spacing.line !== undefined) attrs.push(`w:line="${String(p.spacing.line)}"`);
      if (p.spacing.lineRule !== undefined) attrs.push(`w:lineRule="${p.spacing.lineRule}"`);
      if (attrs.length > 0) xml = `<w:spacing ${attrs.join(' ')}/>`;
    }
    replaceChildOrdered(el, doc, 'spacing', xml, PPR_CHILD_ORDER);
  }

  // 10. ind — preserve hanging/start/end unless model indent changed
  const origIndent = extractIndent(child(el, 'ind'));
  if (!indentEqual(origIndent, p.indent)) {
    let xml: string | undefined;
    if (p.indent !== undefined) {
      const attrs: string[] = [];
      if (p.indent.left !== undefined) attrs.push(`w:left="${String(p.indent.left)}"`);
      if (p.indent.right !== undefined) attrs.push(`w:right="${String(p.indent.right)}"`);
      if (p.indent.firstLine !== undefined) attrs.push(`w:firstLine="${String(p.indent.firstLine)}"`);
      if (attrs.length > 0) xml = `<w:ind ${attrs.join(' ')}/>`;
    }
    replaceChildOrdered(el, doc, 'ind', xml, PPR_CHILD_ORDER);
  }

  // 11. jc
  const origAlign = jcToAlignLocal(attr(child(el, 'jc'), 'val'));
  if (origAlign !== p.align) {
    replaceChildOrdered(
      el,
      doc,
      'jc',
      p.align !== undefined ? `<w:jc w:val="${alignToJc(p.align)}"/>` : undefined,
      PPR_CHILD_ORDER,
    );
  }

  // 12. sectPr — always strip stale and inject fresh if present
  replaceChildOrdered(el, doc, 'sectPr', freshSectPrXml, PPR_CHILD_ORDER);

  return childElements(el).length > 0 ? serializeXml(el) : '';
}

/**
 * Merges a run's model fields onto its original `rPrRawXml`.
 * Preserves rStyle (blue hyperlinks!), rFonts (eastAsia/cs/theme), spacing, w,
 * kern, position, lang, noProof, bCs, iCs, themeColor, exact underline/shd, etc.
 */
export function mergeRPrWithRaw(
  rawRPrXml: string,
  run: Run,
  insideDelete: boolean,
): string | undefined {
  const parsed = parseFragment(rawRPrXml);
  if (parsed === undefined) return undefined;
  const { doc, el } = parsed;

  // 1. rFonts
  const origFontsEl = child(el, 'rFonts');
  const origFont = attr(origFontsEl, 'ascii') ?? attr(origFontsEl, 'hAnsi');
  if (origFont !== run.font) {
    replaceChildOrdered(
      el,
      doc,
      'rFonts',
      run.font !== undefined
        ? `<w:rFonts w:ascii="${escapeXml(run.font)}" w:hAnsi="${escapeXml(run.font)}"/>`
        : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 2. bold (preserve <w:b w:val="0"/> when run.bold is undefined and orig was off)
  const origBold = onOffXml(child(el, 'b')) || undefined;
  if (origBold !== run.bold) {
    replaceChildOrdered(
      el,
      doc,
      'b',
      run.bold === true ? '<w:b/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 3. italic
  const origItalic = onOffXml(child(el, 'i')) || undefined;
  if (origItalic !== run.italic) {
    replaceChildOrdered(
      el,
      doc,
      'i',
      run.italic === true ? '<w:i/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 4. caps / smallCaps
  const origCaps = onOffXml(child(el, 'caps')) || undefined;
  if (origCaps !== run.caps) {
    replaceChildOrdered(
      el,
      doc,
      'caps',
      run.caps === true ? '<w:caps/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }
  const origSmallCaps = onOffXml(child(el, 'smallCaps')) || undefined;
  if (origSmallCaps !== run.smallCaps) {
    replaceChildOrdered(
      el,
      doc,
      'smallCaps',
      run.smallCaps === true ? '<w:smallCaps/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 5. strike / dstrike
  const origStrike = (!insideDelete && onOffXml(child(el, 'strike'))) || undefined;
  const modelStrike = !insideDelete && run.strike === true ? true : undefined;
  if (origStrike !== modelStrike) {
    replaceChildOrdered(
      el,
      doc,
      'strike',
      modelStrike === true ? '<w:strike/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }
  const origDStrike = (!insideDelete && onOffXml(child(el, 'dstrike'))) || undefined;
  const modelDStrike = !insideDelete && run.doubleStrike === true ? true : undefined;
  if (origDStrike !== modelDStrike) {
    replaceChildOrdered(
      el,
      doc,
      'dstrike',
      modelDStrike === true ? '<w:dstrike/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 6. color
  const rawOrigColor = attr(child(el, 'color'), 'val');
  const origColor = rawOrigColor === 'auto' ? undefined : rawOrigColor;
  if (origColor !== run.color) {
    replaceChildOrdered(
      el,
      doc,
      'color',
      run.color !== undefined ? `<w:color w:val="${escapeXml(run.color)}"/>` : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 7. sz / szCs
  const origSz = numAttr(child(el, 'sz'), 'val');
  const origSizePt = origSz !== undefined ? origSz / 2 : undefined;
  if (origSizePt !== run.sizePt) {
    if (run.sizePt !== undefined) {
      const half = String(Math.round(run.sizePt * 2));
      replaceChildOrdered(el, doc, 'sz', `<w:sz w:val="${half}"/>`, RPR_CHILD_ORDER);
      replaceChildOrdered(el, doc, 'szCs', `<w:szCs w:val="${half}"/>`, RPR_CHILD_ORDER);
    } else {
      replaceChildOrdered(el, doc, 'sz', undefined, RPR_CHILD_ORDER);
      replaceChildOrdered(el, doc, 'szCs', undefined, RPR_CHILD_ORDER);
    }
  }

  // 8. highlight
  const origHl = attr(child(el, 'highlight'), 'val');
  if (origHl !== run.highlight) {
    replaceChildOrdered(
      el,
      doc,
      'highlight',
      run.highlight !== undefined ? `<w:highlight w:val="${escapeXml(run.highlight)}"/>` : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 9. underline (preserve double/dotted/color unless toggled)
  const origU =
    child(el, 'u') !== undefined && attr(child(el, 'u'), 'val') !== 'none' ? true : undefined;
  if (origU !== run.underline) {
    replaceChildOrdered(
      el,
      doc,
      'u',
      run.underline === true ? '<w:u w:val="single"/>' : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 10. shd
  const rawOrigShd = attr(child(el, 'shd'), 'fill');
  const origShd =
    rawOrigShd !== undefined && rawOrigShd !== 'auto' ? rawOrigShd.replace(/^#/, '') : undefined;
  if (origShd !== run.shading) {
    replaceChildOrdered(
      el,
      doc,
      'shd',
      run.shading !== undefined
        ? `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(run.shading)}"/>`
        : undefined,
      RPR_CHILD_ORDER,
    );
  }

  // 11. vertAlign
  const origVertRaw = attr(child(el, 'vertAlign'), 'val');
  const origVert =
    origVertRaw === 'superscript' || origVertRaw === 'subscript' ? origVertRaw : undefined;
  const modelVert =
    run.vertAlign === 'superscript' || run.vertAlign === 'subscript' ? run.vertAlign : undefined;
  if (origVert !== modelVert) {
    replaceChildOrdered(
      el,
      doc,
      'vertAlign',
      modelVert !== undefined ? `<w:vertAlign w:val="${modelVert}"/>` : undefined,
      RPR_CHILD_ORDER,
    );
  }

  return childElements(el).length > 0 ? serializeXml(el) : '';
}

function classifyTableBorders(tblBorders: XmlElement | undefined): {
  borderStyle?: Table['borderStyle'];
  borderColor?: string;
  borderSizePt?: number;
  borderKind?: Table['borderKind'];
} {
  if (tblBorders === undefined) return {};
  const topEl = child(tblBorders, 'top');
  const bottomEl = child(tblBorders, 'bottom');
  const leftEl = child(tblBorders, 'left');
  const rightEl = child(tblBorders, 'right');
  const insideHEl = child(tblBorders, 'insideH');
  const insideVEl = child(tblBorders, 'insideV');
  const isNone = (v: string | undefined) => v === undefined || v === 'none' || v === 'nil';
  const topVal = attr(topEl, 'val');
  const bottomVal = attr(bottomEl, 'val');
  const leftVal = attr(leftEl, 'val');
  const rightVal = attr(rightEl, 'val');
  const insideHVal = attr(insideHEl, 'val');
  const insideVVal = attr(insideVEl, 'val');
  const activeEl = topEl ?? bottomEl ?? insideHEl;
  const rawKind = attr(activeEl, 'val');
  const rawColor = attr(activeEl, 'color')?.toUpperCase();
  const rawSz = numAttr(activeEl, 'sz');
  let borderStyle: Table['borderStyle'];
  if (
    isNone(topVal) &&
    isNone(bottomVal) &&
    isNone(leftVal) &&
    isNone(rightVal) &&
    isNone(insideHVal) &&
    isNone(insideVVal)
  ) {
    borderStyle = 'none';
  } else if (!isNone(topVal) && !isNone(leftVal) && isNone(insideHVal) && isNone(insideVVal)) {
    borderStyle = 'outer';
  } else if (
    !isNone(topVal) &&
    !isNone(bottomVal) &&
    isNone(leftVal) &&
    isNone(rightVal) &&
    !isNone(insideHVal) &&
    isNone(insideVVal)
  ) {
    borderStyle = 'horizontal';
  } else if (
    !isNone(topVal) &&
    !isNone(bottomVal) &&
    isNone(leftVal) &&
    isNone(rightVal) &&
    isNone(insideHVal) &&
    isNone(insideVVal)
  ) {
    borderStyle = 'header';
  } else if (!isNone(topVal) && !isNone(insideHVal) && !isNone(insideVVal)) {
    borderStyle = 'grid';
  }
  let borderColor: string | undefined;
  let borderSizePt: number | undefined;
  let borderKind: Table['borderKind'];
  if (borderStyle !== undefined && borderStyle !== 'none') {
    if (rawColor !== undefined && /^[0-9A-F]{6}$/.test(rawColor)) borderColor = rawColor;
    if (rawSz !== undefined && rawSz > 0) borderSizePt = Math.round((rawSz / 8) * 100) / 100;
    if (rawKind === 'single' || rawKind === 'double' || rawKind === 'dashed' || rawKind === 'dotted') {
      borderKind = rawKind;
    }
  }
  return { borderStyle, borderColor, borderSizePt, borderKind };
}

/** Merges table model properties onto original `tblPrRawXml`. */
export function mergeTblPrWithRaw(
  rawTblPrXml: string,
  table: Table,
  buildBordersXml: (table: Table) => string | undefined,
): string | undefined {
  const parsed = parseFragment(rawTblPrXml);
  if (parsed === undefined) return undefined;
  const { doc, el } = parsed;

  const origStyle = attr(child(el, 'tblStyle'), 'val');
  if (origStyle !== table.styleId) {
    replaceChildOrdered(
      el,
      doc,
      'tblStyle',
      table.styleId !== undefined ? `<w:tblStyle w:val="${escapeXml(table.styleId)}"/>` : undefined,
      TBLPR_CHILD_ORDER,
    );
  }

  const origW = numAttr(child(el, 'tblW'), 'w');
  if (origW !== table.widthTwips) {
    replaceChildOrdered(
      el,
      doc,
      'tblW',
      table.widthTwips !== undefined
        ? `<w:tblW w:w="${String(table.widthTwips)}" w:type="dxa"/>`
        : '<w:tblW w:w="0" w:type="auto"/>',
      TBLPR_CHILD_ORDER,
    );
  }

  const origBdr = classifyTableBorders(child(el, 'tblBorders'));
  const bordersChanged =
    origBdr.borderStyle !== table.borderStyle ||
    origBdr.borderColor !== table.borderColor?.toUpperCase() ||
    origBdr.borderSizePt !== table.borderSizePt ||
    origBdr.borderKind !== table.borderKind;
  if (bordersChanged) {
    replaceChildOrdered(el, doc, 'tblBorders', buildBordersXml(table), TBLPR_CHILD_ORDER);
  }

  return serializeXml(el);
}

/** Merges row model properties onto original `trPrRawXml`. */
export function mergeTrPrWithRaw(rawTrPrXml: string, row: TableRow): string | undefined {
  const parsed = parseFragment(rawTrPrXml);
  if (parsed === undefined) return undefined;
  const { doc, el } = parsed;

  const origCantSplit = onOffXml(child(el, 'cantSplit')) ? true : undefined;
  if (origCantSplit !== row.cantSplit) {
    replaceChildOrdered(
      el,
      doc,
      'cantSplit',
      row.cantSplit === true ? '<w:cantSplit/>' : undefined,
      TRPR_CHILD_ORDER,
    );
  }

  const origHeight = numAttr(child(el, 'trHeight'), 'val');
  if (origHeight !== row.heightTwips) {
    replaceChildOrdered(
      el,
      doc,
      'trHeight',
      row.heightTwips !== undefined ? `<w:trHeight w:val="${String(row.heightTwips)}"/>` : undefined,
      TRPR_CHILD_ORDER,
    );
  }

  const origHeader = onOffXml(child(el, 'tblHeader')) ? true : undefined;
  if (origHeader !== row.isHeader) {
    replaceChildOrdered(
      el,
      doc,
      'tblHeader',
      row.isHeader === true ? '<w:tblHeader/>' : undefined,
      TRPR_CHILD_ORDER,
    );
  }

  return childElements(el).length > 0 ? serializeXml(el) : '';
}

/** Merges cell model properties onto original `tcPrRawXml`. */
export function mergeTcPrWithRaw(rawTcPrXml: string, cell: TableCell): string | undefined {
  const parsed = parseFragment(rawTcPrXml);
  if (parsed === undefined) return undefined;
  const { doc, el } = parsed;

  const origW = numAttr(child(el, 'tcW'), 'w');
  if (origW !== cell.widthTwips) {
    replaceChildOrdered(
      el,
      doc,
      'tcW',
      cell.widthTwips !== undefined
        ? `<w:tcW w:w="${String(cell.widthTwips)}" w:type="dxa"/>`
        : undefined,
      TCPR_CHILD_ORDER,
    );
  }

  const origSpanRaw = numAttr(child(el, 'gridSpan'), 'val');
  const origSpan = origSpanRaw !== undefined && origSpanRaw > 1 ? origSpanRaw : undefined;
  const modelSpan = cell.colSpan !== undefined && cell.colSpan > 1 ? cell.colSpan : undefined;
  if (origSpan !== modelSpan) {
    replaceChildOrdered(
      el,
      doc,
      'gridSpan',
      modelSpan !== undefined ? `<w:gridSpan w:val="${String(modelSpan)}"/>` : undefined,
      TCPR_CHILD_ORDER,
    );
  }

  const origVMergeEl = child(el, 'vMerge');
  const origVMerge: TableCell['vMerge'] =
    origVMergeEl === undefined
      ? undefined
      : attr(origVMergeEl, 'val') === 'restart'
        ? 'restart'
        : 'continue';
  if (origVMerge !== cell.vMerge) {
    const xml =
      cell.vMerge === 'restart'
        ? '<w:vMerge w:val="restart"/>'
        : cell.vMerge === 'continue'
          ? '<w:vMerge/>'
          : undefined;
    replaceChildOrdered(el, doc, 'vMerge', xml, TCPR_CHILD_ORDER);
  }

  const rawOrigShd = attr(child(el, 'shd'), 'fill');
  const origShd = rawOrigShd !== undefined && rawOrigShd !== 'auto' ? rawOrigShd : undefined;
  if (origShd !== cell.shading) {
    replaceChildOrdered(
      el,
      doc,
      'shd',
      cell.shading !== undefined
        ? `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(cell.shading)}"/>`
        : undefined,
      TCPR_CHILD_ORDER,
    );
  }

  return childElements(el).length > 0 ? serializeXml(el) : '<w:tcPr/>';
}

/**
 * Merges section model properties onto original `sectPrRawXml` and enforces
 * strict `SECTPR_CHILD_ORDER` (ECMA-376 CT_SectPr).
 */
export function mergeSectPrWithRaw(
  rawSectPrXml: string,
  section: Section,
  freshHeaderFooterRefsXml: string,
  freshPgBordersXml: string | undefined,
  freshPgNumXml: string | undefined,
  freshColsXml: string | undefined,
): string | undefined {
  const parsed = parseFragment(rawSectPrXml);
  if (parsed === undefined) return undefined;
  const { doc, el } = parsed;
  const setup = section.pageSetup;

  // Always replace headerReference & footerReference with freshly allocated rIds
  removeChildrenNamed(el, 'headerReference');
  removeChildrenNamed(el, 'footerReference');
  if (freshHeaderFooterRefsXml !== '') {
    insertOrdered(el, doc, freshHeaderFooterRefsXml, SECTPR_CHILD_ORDER);
  }

  // type (nextPage / continuous / evenPage / oddPage / nextColumn)
  const origType = attr(child(el, 'type'), 'val');
  if (origType !== section.sectionType) {
    replaceChildOrdered(
      el,
      doc,
      'type',
      section.sectionType !== undefined
        ? `<w:type w:val="${escapeXml(section.sectionType)}"/>`
        : undefined,
      SECTPR_CHILD_ORDER,
    );
  }

  // pgSz
  const origPgSz = child(el, 'pgSz');
  const origW = numAttr(origPgSz, 'w');
  const origH = numAttr(origPgSz, 'h');
  const origOrient = attr(origPgSz, 'orient') === 'landscape' ? 'landscape' : 'portrait';
  if (origW !== setup.widthTwips || origH !== setup.heightTwips || origOrient !== setup.orientation) {
    const orient = setup.orientation === 'landscape' ? ' w:orient="landscape"' : '';
    replaceChildOrdered(
      el,
      doc,
      'pgSz',
      `<w:pgSz w:w="${String(setup.widthTwips)}" w:h="${String(setup.heightTwips)}"${orient}/>`,
      SECTPR_CHILD_ORDER,
    );
  }

  // pgMar
  const origMar = child(el, 'pgMar');
  const marChanged =
    origMar === undefined ||
    numAttr(origMar, 'top') !== setup.margins.top ||
    numAttr(origMar, 'right') !== setup.margins.right ||
    numAttr(origMar, 'bottom') !== setup.margins.bottom ||
    numAttr(origMar, 'left') !== setup.margins.left ||
    numAttr(origMar, 'header') !== setup.margins.header ||
    numAttr(origMar, 'footer') !== setup.margins.footer ||
    numAttr(origMar, 'gutter') !== setup.margins.gutter;
  if (marChanged) {
    replaceChildOrdered(
      el,
      doc,
      'pgMar',
      `<w:pgMar w:top="${String(setup.margins.top)}" w:right="${String(setup.margins.right)}" ` +
        `w:bottom="${String(setup.margins.bottom)}" w:left="${String(setup.margins.left)}" ` +
        `w:header="${String(setup.margins.header ?? 708)}" w:footer="${String(setup.margins.footer ?? 708)}" ` +
        `w:gutter="${String(setup.margins.gutter ?? 0)}"/>`,
      SECTPR_CHILD_ORDER,
    );
  }

  // pgBorders — keep exact original if unchanged
  const origBordersEl = child(el, 'pgBorders');
  const origBordersMatch = (() => {
    if (origBordersEl === undefined && setup.pageBorders === undefined) return true;
    if (origBordersEl === undefined || setup.pageBorders === undefined) return false;
    for (const side of ['top', 'left', 'bottom', 'right'] as const) {
      const sEl = child(origBordersEl, side);
      const b = setup.pageBorders[side];
      if (sEl === undefined && b === undefined) continue;
      if (sEl === undefined || b === undefined) return false;
      if (
        (attr(sEl, 'val') ?? 'single') !== b.style ||
        attr(sEl, 'color') !== b.color ||
        numAttr(sEl, 'sz') !== b.size ||
        numAttr(sEl, 'space') !== b.space
      ) {
        return false;
      }
    }
    return true;
  })();
  if (!origBordersMatch) {
    replaceChildOrdered(el, doc, 'pgBorders', freshPgBordersXml, SECTPR_CHILD_ORDER);
  }

  // pgNumType
  const origPgNum = child(el, 'pgNumType');
  const origNumStart = numAttr(origPgNum, 'start');
  const origNumFmt = attr(origPgNum, 'fmt');
  const pgNumChanged =
    (origPgNum === undefined) !== (setup.pageNumbering === undefined) ||
    origNumStart !== setup.pageNumbering?.start ||
    origNumFmt !== setup.pageNumbering?.format;
  if (pgNumChanged) {
    replaceChildOrdered(el, doc, 'pgNumType', freshPgNumXml, SECTPR_CHILD_ORDER);
  }

  // cols — keep exact original (including <w:col w:w="..."/>) unless columns changed
  const origCols = child(el, 'cols');
  const origColCount = origCols !== undefined ? (numAttr(origCols, 'num') ?? 1) : undefined;
  const origColSpace = origCols !== undefined ? numAttr(origCols, 'space') : undefined;
  const origColEq = origCols !== undefined ? attr(origCols, 'equalWidth') !== '0' : undefined;
  const origColSep =
    origCols !== undefined ? child(origCols, 'sep') !== undefined || attr(origCols, 'sep') === '1' : undefined;
  const colsChanged =
    (origCols === undefined) !== (setup.columns === undefined) ||
    (origCols !== undefined &&
      setup.columns !== undefined &&
      (origColCount !== setup.columns.count ||
        origColSpace !== setup.columns.spaceTwips ||
        origColEq !== setup.columns.equalWidth ||
        origColSep !== setup.columns.separator));
  if (colsChanged) {
    replaceChildOrdered(el, doc, 'cols', freshColsXml, SECTPR_CHILD_ORDER);
  }

  // titlePg
  const origTitlePg = child(el, 'titlePg') !== undefined ? true : undefined;
  if (origTitlePg !== section.titlePage) {
    replaceChildOrdered(
      el,
      doc,
      'titlePg',
      section.titlePage === true ? '<w:titlePg/>' : undefined,
      SECTPR_CHILD_ORDER,
    );
  }

  // docGrid
  const origDocGridPitch = numAttr(child(el, 'docGrid'), 'linePitch');
  if (origDocGridPitch !== setup.docGridLinePitch) {
    replaceChildOrdered(
      el,
      doc,
      'docGrid',
      setup.docGridLinePitch !== undefined
        ? `<w:docGrid w:linePitch="${String(setup.docGridLinePitch)}"/>`
        : undefined,
      SECTPR_CHILD_ORDER,
    );
  }

  // Final pass: guarantee strict CT_SectPr order across all children
  const allKids = childElements(el);
  const rank = (c: XmlElement): number => {
    const idx = SECTPR_CHILD_ORDER.indexOf(localName(c));
    return idx === -1 ? SECTPR_CHILD_ORDER.length : idx;
  };
  const sorted = [...allKids].sort((a, b) => rank(a) - rank(b));
  for (const k of allKids) el.removeChild(k);
  for (const k of sorted) el.appendChild(k);

  return serializeXml(el);
}

function parseRawWrapMode(drawing: XmlElement): WrapMode {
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

/** Returns true when `ImageBlock` geometry/wrap/alt still matches `rawDrawingXml`. */
export function imageMatchesRawDrawing(rawDrawingXml: string, block: ImageBlock): boolean {
  const parsed = parseFragment(rawDrawingXml);
  if (parsed === undefined) return false;
  const d = parsed.el;
  const geo = block.geometry;
  if (geo === undefined) return false;
  const ext = first(d, 'extent');
  const cx = numAttr(ext, 'cx') ?? 3048000;
  const cy = numAttr(ext, 'cy') ?? 2286000;
  if (cx !== geo.widthEmu || cy !== geo.heightEmu) return false;
  if (parseRawWrapMode(d) !== geo.wrap) return false;
  // Also verify blip mediaId wasn't swapped
  const blip = first(d, 'blip');
  const rid = attr(blip, 'embed');
  if (rid !== undefined && block.rawRels?.[rid]?.mediaId !== undefined) {
    if (block.rawRels[rid].mediaId !== block.mediaId) return false;
  }
  return true;
}

/** Returns true when `ShapeBlock` geometry/wrap/fill/stroke still matches `rawDrawingXml`. */
export function shapeMatchesRawDrawing(rawDrawingXml: string, block: ShapeBlock): boolean {
  const parsed = parseFragment(rawDrawingXml);
  if (parsed === undefined) return false;
  const d = parsed.el;
  const ext = first(d, 'extent');
  const cx = numAttr(ext, 'cx') ?? 3048000;
  const cy = numAttr(ext, 'cy') ?? 2286000;
  if (cx !== block.geometry.widthEmu || cy !== block.geometry.heightEmu) return false;
  if (parseRawWrapMode(d) !== block.geometry.wrap) return false;
  const spPr = first(d, 'spPr');
  const origFill = attr(child(child(spPr, 'solidFill'), 'srgbClr'), 'val');
  const origStroke = attr(child(child(child(spPr, 'ln'), 'solidFill'), 'srgbClr'), 'val');
  if (origFill !== block.fill || origStroke !== block.stroke) return false;
  return true;
}

/**
 * Replaces the children of `<w:txbxContent>` inside a raw `<w:drawing>` with
 * freshly serialized block XML while preserving the outer drawing anchor,
 * wrapPolygon, borders, fill, margins, and bodyPr verbatim.
 */
export function replaceTextBoxContentInRawDrawing(
  rawDrawingXml: string,
  innerBlocksXml: string,
): string | undefined {
  const parsed = parseFragment(rawDrawingXml);
  if (parsed === undefined) return undefined;
  const txbx = first(parsed.el, 'txbxContent');
  if (txbx === undefined) return undefined;
  for (const oldKid of childElements(txbx)) {
    txbx.removeChild(oldKid);
  }
  const newEls = parseElementsFragment(innerBlocksXml || '<w:p/>');
  for (const el of newEls) {
    txbx.appendChild(parsed.doc.importNode(el, true));
  }
  return serializeXml(parsed.el);
}
