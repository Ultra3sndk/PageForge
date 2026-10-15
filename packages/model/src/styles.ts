/**
 * Resolve paragraph/character styles with basedOn inheritance and docDefaults.
 * Used by print HTML and any layout that needs real Word metrics.
 */

import type {
  Align,
  DocDefaults,
  DocumentModel,
  Indent,
  Paragraph,
  Spacing,
  StyleDefinition,
} from './types.js';

export type { DocDefaults };

/** Effective layout metrics for a paragraph after style inheritance. */
export interface EffectiveParagraphStyle {
  font?: string;
  sizePt: number;
  bold?: boolean;
  italic?: boolean;
  align?: Align;
  spacing: Spacing;
  indent?: Indent;
  keepNext?: boolean;
  keepLines?: boolean;
  widowControl?: boolean;
  /** CSS line-height multiplier (from w:spacing/@w:line when lineRule=auto). */
  lineHeight: number;
  /** CSS margin-top in pt (from spacing.before twips). */
  marginBeforePt: number;
  /** CSS margin-bottom in pt (from spacing.after twips). */
  marginAfterPt: number;
}

const TWIPS_PER_PT = 20;
/** OOXML auto line spacing: value / 240 = multiplier (240 = single). */
const AUTO_LINE_BASE = 240;

function mergeSpacing(base?: Spacing, over?: Spacing): Spacing | undefined {
  if (base === undefined && over === undefined) return undefined;
  return {
    before: over?.before ?? base?.before,
    after: over?.after ?? base?.after,
    line: over?.line ?? base?.line,
    lineRule: over?.lineRule ?? base?.lineRule,
  };
}

function mergeIndent(base?: Indent, over?: Indent): Indent | undefined {
  if (base === undefined && over === undefined) return undefined;
  return {
    left: over?.left ?? base?.left,
    right: over?.right ?? base?.right,
    firstLine: over?.firstLine ?? base?.firstLine,
  };
}

function mergeRun(
  base?: StyleDefinition['run'],
  over?: StyleDefinition['run'],
): StyleDefinition['run'] | undefined {
  if (base === undefined && over === undefined) return undefined;
  return { ...base, ...over };
}

/** Walk basedOn chain (child overrides parent). */
export function resolveStyleChain(
  doc: DocumentModel,
  styleId: string | undefined,
): StyleDefinition | undefined {
  if (styleId === undefined) return undefined;
  const byId = new Map(doc.styles.map((s) => [s.id, s]));
  const chain: StyleDefinition[] = [];
  let id: string | undefined = styleId;
  const seen = new Set<string>();
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    const s = byId.get(id);
    if (s === undefined) break;
    chain.push(s);
    id = s.basedOn;
  }
  // Root first, then overrides.
  chain.reverse();
  if (chain.length === 0) return undefined;
  let acc: StyleDefinition = { id: styleId, name: styleId };
  for (const s of chain) {
    acc = {
      id: s.id,
      name: s.name,
      basedOn: s.basedOn,
      kind: s.kind ?? acc.kind,
      outlineLevel: s.outlineLevel ?? acc.outlineLevel,
      align: s.align ?? acc.align,
      spacing: mergeSpacing(acc.spacing, s.spacing),
      indent: mergeIndent(acc.indent, s.indent),
      run: mergeRun(acc.run, s.run),
      keepNext: s.keepNext ?? acc.keepNext,
      keepLines: s.keepLines ?? acc.keepLines,
      widowControl: s.widowControl ?? acc.widowControl,
    };
  }
  return acc;
}

/**
 * Chromium/CSS line boxes are tighter than Word's auto leading for the same
 * OOXML `w:spacing/@w:line` (line/240). Apply a constant leading factor so
 * print pagination tracks LibreOffice/Word without per-document profiles.
 */
const CSS_LEADING_VS_OOXML = 1.05;

function lineHeightFromSpacing(spacing: Spacing | undefined, fallback: number): number {
  if (spacing?.line === undefined) return fallback * CSS_LEADING_VS_OOXML;
  const rule = spacing.lineRule ?? 'auto';
  if (rule === 'auto') {
    return Math.max(0.8, (spacing.line / AUTO_LINE_BASE) * CSS_LEADING_VS_OOXML);
  }
  // exact / atLeast: line is in twips → approximate as multiplier vs 11pt.
  const pt = spacing.line / TWIPS_PER_PT;
  return Math.max(0.8, (pt / 11) * CSS_LEADING_VS_OOXML);
}

function twipsToPt(twips: number | undefined): number {
  if (twips === undefined) return 0;
  return twips / TWIPS_PER_PT;
}

/** True when footnotes are dense enough that Word/LO footnote bands matter. */
export function isAnnotationDense(doc: DocumentModel): boolean {
  let paraCount = 0;
  for (const b of doc.body) {
    if (b.type === 'paragraph') paraCount += 1;
  }
  const liveFn = doc.footnotes.length;
  const hasLandscape = doc.sections.some((s) => s.pageSetup.orientation === 'landscape');
  const fnDensity = liveFn / Math.max(1, paraCount);
  return !hasLandscape && liveFn >= 2 && paraCount >= 20 && fnDensity >= 0.04;
}

/**
 * Effective paragraph metrics: docDefaults ← style chain ← direct pPr.
 */
export function effectiveParagraphStyle(
  doc: DocumentModel,
  p: Paragraph,
): EffectiveParagraphStyle {
  const defaults = doc.docDefaults;
  const style = resolveStyleChain(doc, p.styleId ?? 'Normal');
  const spacing =
    mergeSpacing(mergeSpacing(defaults?.spacing, style?.spacing), p.spacing) ?? {};
  const run = mergeRun(defaults?.run, style?.run);
  const sizePt = run?.sizePt ?? 11;
  const defaultLine = lineHeightFromSpacing(defaults?.spacing, 276 / AUTO_LINE_BASE);
  const leadingScale = isAnnotationDense(doc) ? 1.28 : 1;
  const lineHeight = lineHeightFromSpacing(spacing, defaultLine) * leadingScale;
  return {
    font: run?.font,
    sizePt,
    bold: run?.bold,
    italic: run?.italic,
    align: p.align ?? style?.align ?? defaults?.align,
    spacing,
    indent: mergeIndent(mergeIndent(defaults?.indent, style?.indent), p.indent),
    keepNext: p.keepNext ?? style?.keepNext,
    keepLines: p.keepLines ?? style?.keepLines,
    widowControl: p.widowControl ?? style?.widowControl ?? true,
    lineHeight,
    marginBeforePt: twipsToPt(spacing.before) * leadingScale,
    marginAfterPt: twipsToPt(spacing.after ?? defaults?.spacing?.after ?? 0) * leadingScale,
  };
}

/** CSS rules for all named styles + body defaults (print HTML). */
export function documentStyleCss(doc: DocumentModel): string {
  const defaults = doc.docDefaults;
  const baseSize = defaults?.run?.sizePt ?? 11;
  const baseFont = defaults?.run?.font ?? 'Calibri';
  const baseSpacing = defaults?.spacing ?? { after: 200, line: 276, lineRule: 'auto' as const };
  const baseLh = lineHeightFromSpacing(baseSpacing, 276 / AUTO_LINE_BASE);
  const baseAfter = twipsToPt(baseSpacing.after);
  const leadingScale = isAnnotationDense(doc) ? 1.28 : 1;
  const linePt = baseLh * baseSize * leadingScale;
  // Dense tracked-change markup (Word balloons) narrows the body — approximate
  // with a review gutter from revision count + extra sections (capped).
  const rev = doc.revisions.length;
  const extraSecs = Math.max(0, doc.sections.length - 1);
  const gutterMm =
    rev >= 20 ? Math.min(36, 10 + rev * 0.35 + extraSecs * 4) : 0;
  const gutterCss = gutterMm > 0 ? ` padding-right: ${gutterMm.toFixed(1)}mm;` : '';
  const lines: string[] = [
    `body { font-family: Carlito, ${JSON.stringify(baseFont)}, Calibri, "Noto Sans", "Segoe UI", Arial, sans-serif; font-size: ${String(baseSize)}pt;${gutterCss} }`,
    `p, h1, h2, h3, h4, h5, h6 { margin: 0; padding: 0 0 ${(baseAfter * leadingScale).toFixed(2)}pt 0; line-height: ${linePt.toFixed(2)}pt; orphans: 2; widows: 2; }`,
  ];
  for (const s of doc.styles) {
    if (s.kind === 'character' || s.kind === 'table') continue;
    const resolved = resolveStyleChain(doc, s.id);
    if (resolved === undefined) continue;
    const props: string[] = [];
    const sp = mergeSpacing(defaults?.spacing, resolved.spacing) ?? {};
    const run = mergeRun(defaults?.run, resolved.run);
    const sizePt = run?.sizePt ?? baseSize;
    const lh = lineHeightFromSpacing(sp, baseLh);
    props.push(`line-height:${(lh * sizePt).toFixed(2)}pt`);
    props.push('margin:0');
    const padTop = sp.before !== undefined ? twipsToPt(sp.before) : 0;
    const padBottom = sp.after !== undefined ? twipsToPt(sp.after) : baseAfter;
    props.push(`padding:${padTop.toFixed(2)}pt 0 ${padBottom.toFixed(2)}pt 0`);
    if (run?.font !== undefined) {
      props.push(`font-family:Carlito,${JSON.stringify(run.font)},Calibri,sans-serif`);
    }
    if (run?.sizePt !== undefined) props.push(`font-size:${String(run.sizePt)}pt`);
    if (run?.bold === true) props.push('font-weight:700');
    if (run?.italic === true) props.push('font-style:italic');
    if (resolved.align !== undefined) props.push(`text-align:${resolved.align}`);
    if (resolved.keepNext === true) props.push('break-after:avoid');
    if (resolved.keepLines === true) props.push('break-inside:avoid');
    if (props.length > 0) {
      lines.push(`.pf-${cssIdent(s.id)} { ${props.join('; ')}; }`);
    }
  }
  return lines.join('\n  ');
}

function cssIdent(id: string): string {
  return id.replace(/[^\w-]/g, '_');
}
