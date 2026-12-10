/**
 * Standalone built-in PDF fallback engine (used ONLY when LibreOffice `soffice`
 * is not installed on the user's machine and `PAGEFORGE_SOFFICE` is not set).
 *
 * Uses `@pageforge/docx-io` + `@pageforge/model` (`paginateDocument`) to render
 * a sanitized, print-ready multi-page HTML5 document, then rasterizes it into a
 * vector PDF via a hidden sandboxed Electron `BrowserWindow` (`javascript: false`).
 */

import { readDocument } from '@pageforge/docx-io';
import {
  computeHeadingNumbers,
  emuToPx,
  linearToOmml,
  ommlToMathMl,
  paginateDocument,
  resolveStyleChain,
  type Block,
  type ChartBlock,
  type DocumentModel,
  type MediaItem,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
} from '@pageforge/model';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { LibreOfficeMissingError } from './libreoffice-pdf.js';

let fallbackNonce = 0;

const SAFE_HEX_RE = /^[0-9A-Fa-f]{6}$/;
const SAFE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
]);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHex(raw: string | undefined, fallback: string): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  return SAFE_HEX_RE.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

function safeFont(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') return 'Carlito, Calibri, "Noto Sans", sans-serif';
  const cleaned = raw.replace(/["'<>;&{}]/g, '').trim();
  return cleaned !== '' ? `"${cleaned}", Carlito, "Noto Sans", sans-serif` : 'Carlito, sans-serif';
}

function renderMediaSrc(media: MediaItem | undefined): string | null {
  if (media === undefined) return null;
  const mime = media.contentType.toLowerCase();
  if (!SAFE_IMAGE_MIMES.has(mime)) return null;
  const b64 = media.dataBase64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (b64 === '') return null;
  return `data:${mime};base64,${b64}`;
}

function renderChartSvg(chart: ChartBlock): string {
  const w = 480;
  const h = 210;
  const padL = 44;
  const padR = 16;
  const padT = 28;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const palette = ['#1D4ED8', '#0F766E', '#D97706', '#DC2626', '#7C3AED'];
  const title = chart.title !== undefined ? `<text x="${String(w / 2)}" y="18" text-anchor="middle" font-size="12" font-weight="600" fill="#0F172A">${escapeHtml(chart.title)}</text>` : '';

  const allValues = chart.series.flatMap((s) => s.values);
  const maxVal = Math.max(1, ...allValues.map((v) => (Number.isFinite(v) ? Math.abs(v) : 0)));

  if (chart.chartType === 'pie') {
    const values = chart.series[0]?.values ?? [];
    const total = Math.max(1e-6, values.reduce((acc, v) => acc + Math.max(0, v), 0));
    const cx = 140;
    const cy = 115;
    const r = 74;
    let angle = -Math.PI / 2;
    const slices: string[] = [];
    const legend: string[] = [];
    values.forEach((rawV, idx) => {
      const v = Math.max(0, rawV);
      const frac = v / total;
      const nextAngle = angle + frac * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(nextAngle);
      const y2 = cy + r * Math.sin(nextAngle);
      const largeArc = frac > 0.5 ? 1 : 0;
      const color = palette[idx % palette.length]!;
      slices.push(
        `<path d="M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${String(r)} ${String(r)} 0 ${String(largeArc)} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" stroke="#fff" stroke-width="1.5"/>`,
      );
      const label = chart.categories[idx] ?? `Part ${String(idx + 1)}`;
      const ly = 54 + idx * 18;
      legend.push(
        `<rect x="245" y="${String(ly - 9)}" width="10" height="10" rx="2" fill="${color}"/>` +
          `<text x="260" y="${String(ly)}" font-size="10" fill="#334155">${escapeHtml(label)} (${String(Math.round(frac * 100))}%)</text>`,
      );
      angle = nextAngle;
    });
    return `<figure class="pf-pdf-chart"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(w)} ${String(h)}" width="${String(w)}" height="${String(h)}">${title}${slices.join('')}${legend.join('')}</svg></figure>`;
  }

  const catCount = Math.max(1, chart.categories.length, ...chart.series.map((s) => s.values.length));
  const items: string[] = [];
  items.push(
    `<line x1="${String(padL)}" y1="${String(padT + plotH)}" x2="${String(padL + plotW)}" y2="${String(padT + plotH)}" stroke="#94A3B8" stroke-width="1"/>`,
  );
  items.push(
    `<line x1="${String(padL)}" y1="${String(padT)}" x2="${String(padL)}" y2="${String(padT + plotH)}" stroke="#94A3B8" stroke-width="1"/>`,
  );

  if (chart.chartType === 'line' || chart.chartType === 'area') {
    chart.series.forEach((s, si) => {
      const color = palette[si % palette.length]!;
      const pts = s.values.map((v, i) => {
        const x = padL + (catCount === 1 ? plotW / 2 : (i / (catCount - 1)) * plotW);
        const y = padT + plotH - (Math.max(0, v) / maxVal) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      if (chart.chartType === 'area' && pts.length > 0) {
        const firstX = padL;
        const lastX = padL + (catCount === 1 ? plotW / 2 : plotW);
        const baseY = padT + plotH;
        items.push(
          `<polygon points="${String(firstX)},${String(baseY)} ${pts.join(' ')} ${lastX.toFixed(1)},${String(baseY)}" fill="${color}" fill-opacity="0.18"/>`,
        );
      }
      items.push(`<polyline fill="none" stroke="${color}" stroke-width="2" points="${pts.join(' ')}"/>`);
    });
  } else {
    const seriesCount = Math.max(1, chart.series.length);
    const groupW = plotW / catCount;
    const barW = Math.max(6, (groupW * 0.72) / seriesCount);
    chart.series.forEach((s, si) => {
      const color = palette[si % palette.length]!;
      s.values.forEach((v, ci) => {
        const bh = (Math.max(0, v) / maxVal) * plotH;
        const bx = padL + ci * groupW + groupW * 0.14 + si * barW;
        const by = padT + plotH - bh;
        items.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(barW - 2).toFixed(1)}" height="${bh.toFixed(1)}" fill="${color}" rx="2"/>`);
      });
    });
  }

  for (let i = 0; i < catCount; i += 1) {
    const label = chart.categories[i] ?? String(i + 1);
    const lx = padL + (i + 0.5) * (plotW / catCount);
    items.push(
      `<text x="${lx.toFixed(1)}" y="${String(padT + plotH + 16)}" text-anchor="middle" font-size="9.5" fill="#475569">${escapeHtml(label)}</text>`,
    );
  }

  return `<figure class="pf-pdf-chart"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(w)} ${String(h)}" width="${String(w)}" height="${String(h)}">${title}${items.join('')}</svg></figure>`;
}

function renderRunHtml(run: Run, mediaById: ReadonlyMap<string, MediaItem>): string {
  if (run.drawing !== undefined) {
    if (run.drawing.type === 'image') {
      const src = renderMediaSrc(mediaById.get(run.drawing.mediaId));
      if (src !== null) {
        const w = run.drawing.geometry !== undefined ? emuToPx(run.drawing.geometry.widthEmu) : (run.drawing.widthPx ?? 240);
        return `<img src="${src}" alt="${escapeHtml(run.drawing.alt ?? '')}" style="max-width:100%;width:${String(w)}px;height:auto;vertical-align:middle;" />`;
      }
    }
    if (run.drawing.type === 'chart') return renderChartSvg(run.drawing);
  }
  if (run.noteRef !== undefined) {
    return `<sup class="pf-pdf-noteref">${escapeHtml(run.noteRef.id)}</sup>`;
  }
  if (run.tab === true) return '<span class="pf-pdf-tab">\t</span>';
  if (run.break === 'line') return '<br />';

  const text = run.field?.result ?? run.text;
  if (text === '') return '';

  const styles: string[] = [];
  if (run.bold === true) styles.push('font-weight:700');
  if (run.italic === true) styles.push('font-style:italic');
  const decos: string[] = [];
  if (run.underline === true) decos.push('underline');
  if (run.strike === true || run.doubleStrike === true) decos.push('line-through');
  if (decos.length > 0) styles.push(`text-decoration:${decos.join(' ')}`);
  if (run.caps === true) styles.push('text-transform:uppercase');
  if (run.smallCaps === true) styles.push('font-variant:small-caps');
  if (run.font !== undefined) styles.push(`font-family:${safeFont(run.font)}`);
  if (run.sizePt !== undefined) styles.push(`font-size:${String(run.sizePt)}pt`);
  if (run.color !== undefined) styles.push(`color:#${safeHex(run.color, '111827')}`);
  if (run.highlight !== undefined) {
    const hl = SAFE_HEX_RE.test(run.highlight.replace(/^#/, ''))
      ? `#${safeHex(run.highlight, 'FEF08A')}`
      : escapeHtml(run.highlight);
    styles.push(`background-color:${hl}`);
  } else if (run.shading !== undefined) {
    styles.push(`background-color:#${safeHex(run.shading, 'F1F5F9')}`);
  }

  let body = escapeHtml(text);
  if (run.vertAlign === 'superscript') body = `<sup>${body}</sup>`;
  else if (run.vertAlign === 'subscript') body = `<sub>${body}</sub>`;

  const span = styles.length > 0 ? `<span style="${styles.join(';')}">${body}</span>` : body;
  if (run.link !== undefined && /^(?:https?:\/\/|mailto:|#)/i.test(run.link.trim())) {
    return `<a href="${escapeHtml(run.link.trim())}" style="color:#1D4ED8;text-decoration:underline;">${span}</a>`;
  }
  return span;
}

function renderParagraphHtml(
  para: Paragraph,
  doc: DocumentModel,
  mediaById: ReadonlyMap<string, MediaItem>,
  headingNumber?: string,
): string {
  const styleId = para.styleId ?? 'Normal';
  const resolved = resolveStyleChain(doc, styleId);
  const tag =
    styleId === 'Heading1'
      ? 'h1'
      : styleId === 'Heading2'
        ? 'h2'
        : styleId === 'Heading3'
          ? 'h3'
          : 'p';

  const css: string[] = [];
  const align = para.align ?? resolved?.align;
  if (align !== undefined) css.push(`text-align:${align}`);
  if (resolved?.run?.font !== undefined) css.push(`font-family:${safeFont(resolved.run.font)}`);
  if (resolved?.run?.sizePt !== undefined) css.push(`font-size:${String(resolved.run.sizePt)}pt`);
  if (resolved?.run?.color !== undefined) css.push(`color:#${safeHex(resolved.run.color, '111827')}`);
  if (resolved?.run?.bold === true) css.push('font-weight:700');
  if (resolved?.run?.italic === true) css.push('font-style:italic');

  const beforeTwips = para.spacing?.before ?? resolved?.spacing?.before;
  const afterTwips = para.spacing?.after ?? resolved?.spacing?.after;
  if (beforeTwips !== undefined) css.push(`margin-top:${String(beforeTwips / 20)}pt`);
  if (afterTwips !== undefined) css.push(`margin-bottom:${String(afterTwips / 20)}pt`);
  if (para.spacing?.line !== undefined && para.spacing.lineRule === 'auto' && para.spacing.line > 0) {
    css.push(`line-height:${String(para.spacing.line / 240)}`);
  }

  if (para.list !== undefined) {
    css.push('display:list-item');
    css.push(`list-style-type:${para.list.type === 'bullet' ? 'disc' : 'decimal'}`);
    css.push(`margin-left:${String(1.5 + para.list.level * 1.4)}em`);
  } else if (para.indent?.left !== undefined && para.indent.left > 0) {
    css.push(`margin-left:${String(para.indent.left / 20)}pt`);
  }
  if (para.indent?.right !== undefined && para.indent.right > 0) {
    css.push(`margin-right:${String(para.indent.right / 20)}pt`);
  }
  if (para.indent?.firstLine !== undefined && para.indent.firstLine !== 0 && para.list === undefined) {
    css.push(`text-indent:${String(para.indent.firstLine / 20)}pt`);
  }
  if (para.border === 'bottom') {
    css.push('border-bottom:1pt solid #94A3B8;padding-bottom:3pt');
  } else if (para.border === 'box') {
    css.push('border:1pt solid #94A3B8;padding:4pt 6pt;border-radius:2pt');
  } else if (para.border === 'left-accent') {
    css.push('border-left:2.5pt solid #1D4ED8;padding-left:8pt');
  }
  if (para.shading !== undefined && SAFE_HEX_RE.test(para.shading)) {
    css.push(`background-color:#${para.shading.toUpperCase()};padding:3pt 5pt`);
  }
  if (para.keepNext === true) css.push('break-after:avoid;page-break-after:avoid');
  if (para.keepLines === true) css.push('break-inside:avoid;page-break-inside:avoid');

  const prefix =
    headingNumber !== undefined ? `<span class="pf-pdf-hnum">${escapeHtml(headingNumber)} </span>` : '';
  const inner = para.runs.map((r) => renderRunHtml(r, mediaById)).join('') || '&nbsp;';
  return `<${tag} class="pf-pdf-p" style="${css.join(';')}">${prefix}${inner}</${tag}>`;
}

function renderTableHtml(
  table: Table,
  doc: DocumentModel,
  mediaById: ReadonlyMap<string, MediaItem>,
): string {
  const bStyle = table.borderStyle ?? 'grid';
  const bColor = `#${safeHex(table.borderColor, bStyle === 'outer' || bStyle === 'header' ? '1F2937' : 'CBD5E1')}`;
  const bWidth = `${String(table.borderSizePt ?? (bStyle === 'outer' ? 1 : 0.5))}pt`;
  const bKind = table.borderKind ?? 'single';
  const cssKind = bKind === 'single' ? 'solid' : bKind;
  const borderRule = `${bWidth} ${cssKind} ${bColor}`;

  const tableCss =
    bStyle === 'none'
      ? 'border:none'
      : bStyle === 'outer'
        ? `border:${borderRule}`
        : bStyle === 'horizontal' || bStyle === 'header'
          ? `border-top:${borderRule};border-bottom:${borderRule}`
          : `border:${borderRule}`;

  const cellBorder = (ri: number): string => {
    if (bStyle === 'none' || bStyle === 'outer') return 'border:none';
    if (bStyle === 'horizontal') return `border-top:${borderRule};border-bottom:${borderRule};border-left:none;border-right:none`;
    if (bStyle === 'header') {
      return ri === 0
        ? `border-bottom:${borderRule};border-top:none;border-left:none;border-right:none`
        : 'border:none';
    }
    return `border:${borderRule}`;
  };

  // Compute rowspan from vMerge restart/continue pairs.
  const rowSpans: number[][] = table.rows.map((r) => r.cells.map((c) => c.rowSpan ?? 1));
  const skipCell: boolean[][] = table.rows.map((r) => r.cells.map(() => false));
  for (let ri = 0; ri < table.rows.length; ri += 1) {
    const row = table.rows[ri]!;
    for (let ci = 0; ci < row.cells.length; ci += 1) {
      const cell = row.cells[ci]!;
      if (cell.vMerge === 'continue') {
        skipCell[ri]![ci] = true;
      } else if (cell.vMerge === 'restart') {
        let span = 1;
        for (let nr = ri + 1; nr < table.rows.length; nr += 1) {
          if (table.rows[nr]?.cells[ci]?.vMerge === 'continue') span += 1;
          else break;
        }
        rowSpans[ri]![ci] = Math.max(rowSpans[ri]![ci] ?? 1, span);
      }
    }
  }

  const renderRow = (rowIdx: number): string => {
    const row = table.rows[rowIdx]!;
    const tag = row.isHeader === true ? 'th' : 'td';
    const trStyle = row.cantSplit === true ? ' style="break-inside:avoid;page-break-inside:avoid;"' : '';
    const cellsHtml = row.cells
      .map((cell: TableCell, ci: number) => {
        if (skipCell[rowIdx]?.[ci] === true) return '';
        const cs = cell.colSpan !== undefined && cell.colSpan > 1 ? ` colspan="${String(cell.colSpan)}"` : '';
        const rsVal = rowSpans[rowIdx]?.[ci] ?? 1;
        const rs = rsVal > 1 ? ` rowspan="${String(rsVal)}"` : '';
        const bg = cell.shading !== undefined ? `;background-color:#${safeHex(cell.shading, 'FFFFFF')}` : '';
        const inner = cell.blocks.map((b) => renderBlockHtml(b, doc, mediaById)).join('');
        return `<${tag}${cs}${rs} style="${cellBorder(rowIdx)}${bg};padding:4pt 6pt;vertical-align:top;text-align:left;">${inner}</${tag}>`;
      })
      .join('');
    return `<tr${trStyle}>${cellsHtml}</tr>`;
  };

  let headerCount = 0;
  while (headerCount < table.rows.length && table.rows[headerCount]?.isHeader === true) {
    headerCount += 1;
  }
  const thead =
    headerCount > 0
      ? `<thead>${Array.from({ length: headerCount }, (_, i) => renderRow(i)).join('')}</thead>`
      : '';
  const tbody = `<tbody>${Array.from(
    { length: table.rows.length - headerCount },
    (_, i) => renderRow(i + headerCount),
  ).join('')}</tbody>`;

  return `<table class="pf-pdf-table" style="width:100%;border-collapse:collapse;margin:6pt 0;${tableCss}">${thead}${tbody}</table>`;
}

function renderBlockHtml(
  block: Block,
  doc: DocumentModel,
  mediaById: ReadonlyMap<string, MediaItem>,
  headingNumber?: string,
): string {
  switch (block.type) {
    case 'paragraph':
      return renderParagraphHtml(block, doc, mediaById, headingNumber);
    case 'table':
      return renderTableHtml(block, doc, mediaById);
    case 'image': {
      const src = renderMediaSrc(mediaById.get(block.mediaId));
      if (src === null) return '';
      const w = block.geometry !== undefined ? emuToPx(block.geometry.widthEmu) : (block.widthPx ?? 320);
      return `<div class="pf-pdf-img"><img src="${src}" alt="${escapeHtml(block.alt ?? '')}" style="max-width:100%;width:${String(w)}px;height:auto;" /></div>`;
    }
    case 'shape': {
      const w = emuToPx(block.geometry.widthEmu);
      const h = emuToPx(block.geometry.heightEmu);
      const fill = `#${safeHex(block.fill, 'E2E8F0')}`;
      const stroke = `#${safeHex(block.stroke, '475569')}`;
      const label = (block.text ?? []).map((p) => p.runs.map((r) => r.text).join('')).join(' ');
      return `<div style="width:${String(w)}px;min-height:${String(h)}px;background:${fill};border:1pt solid ${stroke};border-radius:${block.shapeType === 'ellipse' ? '50%' : block.shapeType === 'roundRect' ? '8px' : '2px'};display:flex;align-items:center;justify-content:center;padding:6pt;margin:6pt 0;">${escapeHtml(label)}</div>`;
    }
    case 'textBox': {
      const w = emuToPx(block.geometry.widthEmu);
      const fill = `#${safeHex(block.fill, 'F8FAFC')}`;
      const stroke = `#${safeHex(block.stroke, '64748B')}`;
      const inner = block.blocks.map((b) => renderBlockHtml(b, doc, mediaById)).join('');
      return `<aside style="max-width:100%;width:${String(w)}px;background:${fill};border:1pt solid ${stroke};padding:8pt;margin:6pt 0;border-radius:3pt;">${inner}</aside>`;
    }
    case 'equation': {
      const omml = block.omml ?? linearToOmml(block.linear);
      return `<div class="pf-pdf-eq" style="text-align:center;margin:8pt 0;font-size:12pt;">${ommlToMathMl(omml)}</div>`;
    }
    case 'chart':
      return renderChartSvg(block);
    case 'toc': {
      const items = (block.entries ?? [])
        .map(
          (e) =>
            `<div style="margin-left:${String((e.level - 1) * 14)}pt;font-size:10.5pt;line-height:1.5;">${escapeHtml(e.text)}</div>`,
        )
        .join('');
      return `<div style="border:0.5pt solid #CBD5E1;padding:8pt 10pt;margin:6pt 0;background:#F8FAFC;"><div style="font-weight:700;margin-bottom:4pt;">Table des matières</div>${items}</div>`;
    }
    case 'index': {
      const items = (block.entries ?? [])
        .map((e) => `<div>${escapeHtml(e.term)}${e.subTerm !== undefined ? ` — ${escapeHtml(e.subTerm)}` : ''}</div>`)
        .join('');
      return `<div style="border-top:0.5pt solid #CBD5E1;padding-top:6pt;margin:6pt 0;"><div style="font-weight:700;margin-bottom:4pt;">Index</div>${items}</div>`;
    }
    case 'crossRef':
      return `<p class="pf-pdf-p">${escapeHtml(block.result ?? block.target)}</p>`;
    case 'formField':
      return `<p class="pf-pdf-p">${block.kind === 'checkbox' ? (block.value === true ? '☑' : '☐') : escapeHtml(String(block.value ?? ''))} ${escapeHtml(block.name)}</p>`;
    case 'pageBreak':
    case 'sectionBreak':
      return '';
  }
}

/** Builds a sanitized, paginated HTML5 document ready for Chromium vector `printToPDF`. */
export function documentToPrintableHtml(doc: DocumentModel): string {
  const slices = paginateDocument(doc);
  const headingNums = computeHeadingNumbers(doc);
  const mediaById = new Map<string, MediaItem>(doc.media.map((m) => [m.id, m]));
  const footnotesById = new Map(doc.footnotes.map((n) => [n.id, n]));

  const pageCssRules: string[] = [];
  const seenPageNames = new Set<string>();
  const sheetsHtml = slices.map((slice, idx) => {
    const ps = slice.pageSetup;
    const wIn = (ps.widthTwips / 1440).toFixed(4);
    const hIn = (ps.heightTwips / 1440).toFixed(4);
    const pageName = `pfpage${String(slice.sectionIndex)}`;
    if (!seenPageNames.has(pageName)) {
      seenPageNames.add(pageName);
      pageCssRules.push(`@page ${pageName} { size: ${wIn}in ${hIn}in; margin: 0; }`);
    }
    const padTop = (ps.margins.top / 20).toFixed(1);
    const padRight = (ps.margins.right / 20).toFixed(1);
    const padBottom = (ps.margins.bottom / 20).toFixed(1);
    const padLeft = (ps.margins.left / 20).toFixed(1);
    const colCount = Math.max(1, ps.columns?.count ?? 1);
    const bodyStyle =
      colCount > 1
        ? `column-count:${String(colCount)};column-gap:${String((ps.columns?.spaceTwips ?? 720) / 20)}pt;${ps.columns?.separator === true ? 'column-rule:0.5pt solid #CBD5E1;' : ''}`
        : '';

    const wm = ps.watermark;
    const wmHtml =
      wm !== undefined && wm.kind === 'text' && (wm.text ?? '') !== ''
        ? `<div class="pf-pdf-wm" style="color:#${safeHex(wm.color, 'C0C0C0')};opacity:${String(wm.opacity ?? 0.28)};transform:translate(-50%,-50%) rotate(${String(wm.rotationDeg ?? -45)}deg);font-family:${safeFont(wm.font)};">${escapeHtml(wm.text ?? '')}</div>`
        : '';

    const borderCss =
      ps.pageBorders?.top !== undefined && ps.pageBorders.top.style !== 'none'
        ? `outline:1pt solid #${safeHex(ps.pageBorders.top.color, '475569')};outline-offset:-18pt;`
        : '';

    const blocksHtml = slice.blockIndices
      .map((bi) => {
        const block = doc.body[bi];
        if (block === undefined) return '';
        return renderBlockHtml(block, doc, mediaById, headingNums.get(bi));
      })
      .join('');

    const fnHtml =
      slice.footnoteIds.length > 0
        ? `<div class="pf-pdf-footnotes">${slice.footnoteIds
            .map((id) => {
              const note = footnotesById.get(id);
              if (note === undefined) return '';
              const text = note.blocks
                .filter((b): b is Paragraph => b.type === 'paragraph')
                .map((p) => p.runs.map((r) => r.text).join(''))
                .join(' ');
              return `<div><sup>${escapeHtml(id)}</sup> ${escapeHtml(text)}</div>`;
            })
            .join('')}</div>`
        : '';

    const isLast = idx === slices.length - 1;
    return (
      `<section class="pf-pdf-sheet" style="page:${pageName};width:${wIn}in;height:${hIn}in;padding:${padTop}pt ${padRight}pt ${padBottom}pt ${padLeft}pt;${borderCss}${isLast ? 'break-after:auto;page-break-after:auto;' : 'break-after:page;page-break-after:always;'}">` +
      wmHtml +
      (slice.headerText !== '' ? `<header class="pf-pdf-hf pf-pdf-header">${escapeHtml(slice.headerText)}</header>` : '') +
      `<div class="pf-pdf-body" style="${bodyStyle}">${blocksHtml}</div>` +
      fnHtml +
      `<footer class="pf-pdf-hf pf-pdf-footer">${escapeHtml(slice.footerText)}</footer>` +
      `</section>`
    );
  });

  return `<!DOCTYPE html>
<html lang="${escapeHtml(doc.meta.language ?? 'fr')}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(doc.meta.title ?? 'Document')}</title>
<style>
${pageCssRules.join('\n')}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111827; font-family: Carlito, Calibri, "Noto Sans", -apple-system, sans-serif; font-size: 11pt; line-height: 1.45; }
.pf-pdf-sheet { position: relative; display: flex; flex-direction: column; overflow: hidden; background: #fff; }
.pf-pdf-wm { position: absolute; top: 50%; left: 50%; font-size: 64pt; font-weight: 700; white-space: nowrap; pointer-events: none; z-index: 0; }
.pf-pdf-hf { position: relative; z-index: 1; font-size: 9pt; color: #64748B; }
.pf-pdf-header { border-bottom: 0.5pt solid #E2E8F0; padding-bottom: 4pt; margin-bottom: 10pt; }
.pf-pdf-footer { margin-top: auto; border-top: 0.5pt solid #E2E8F0; padding-top: 4pt; text-align: right; }
.pf-pdf-body { position: relative; z-index: 1; flex: 1 1 auto; }
.pf-pdf-p { margin: 0 0 6pt 0; white-space: pre-wrap; word-break: break-word; }
h1.pf-pdf-p { font-size: 16pt; margin: 12pt 0 6pt 0; font-weight: 700; }
h2.pf-pdf-p { font-size: 13pt; margin: 10pt 0 5pt 0; font-weight: 700; }
h3.pf-pdf-p { font-size: 12pt; margin: 8pt 0 4pt 0; font-weight: 700; }
.pf-pdf-hnum { color: #1D4ED8; font-weight: 700; }
.pf-pdf-tab { display: inline-block; width: 32pt; }
.pf-pdf-noteref { font-size: 8pt; color: #1D4ED8; }
.pf-pdf-footnotes { position: relative; z-index: 1; margin-top: 10pt; padding-top: 5pt; border-top: 0.5pt solid #94A3B8; font-size: 9pt; color: #334155; }
.pf-pdf-chart, .pf-pdf-img { margin: 8pt 0; text-align: center; }
</style>
</head>
<body>${sheetsHtml.join('\n')}</body>
</html>`;
}

/**
 * Only allow fallback to built-in Chromium PDF when LibreOffice is missing AND
 * the user did NOT explicitly misconfigure `PAGEFORGE_SOFFICE` (invariant #6).
 */
export function shouldUseFallbackPdf(err: unknown, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!(err instanceof LibreOfficeMissingError)) return false;
  return (env.PAGEFORGE_SOFFICE ?? '').trim() === '';
}

/** Parses `.docx` bytes into HTML and renders PDF bytes through the supplied renderer. */
export async function docxBytesToFallbackPdf(
  docxBytes: Uint8Array,
  renderHtmlToPdf: (html: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { document } = readDocument(docxBytes);
  const html = documentToPrintableHtml(document);
  const pdfBytes = await renderHtmlToPdf(html);
  if (pdfBytes.length < 5 || String.fromCharCode(...pdfBytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('Le moteur PDF intégré a produit une sortie invalide.');
  }
  return pdfBytes;
}

/** Renders a sanitized HTML5 string to vector PDF bytes via a hidden sandboxed BrowserWindow. */
export async function renderHtmlToPdfInElectron(html: string): Promise<Uint8Array> {
  const { BrowserWindow } = await import('electron');
  fallbackNonce += 1;
  const htmlPath = join(
    tmpdir(),
    `pageforge-pdf-fallback-${String(process.pid)}-${String(fallbackNonce)}.html`,
  );
  writeFileSync(htmlPath, html, 'utf8');
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      webSecurity: true,
    },
  });
  try {
    await win.loadURL(pathToFileURL(htmlPath).href);
    const buf = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    return new Uint8Array(buf);
  } finally {
    if (!win.isDestroyed()) win.destroy();
    try {
      rmSync(htmlPath, { force: true });
    } catch {
      // Temp HTML already cleaned.
    }
  }
}
