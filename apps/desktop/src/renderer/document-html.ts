/**
 * HTML serialisation for Chromium printToPDF (Unicode, images, pagination).
 */

import {
  type Block,
  type ChartBlock,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Section,
  type Table,
} from '@pageforge/model';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function chartSvg(block: ChartBlock): string {
  const cats = block.categories.length > 0 ? block.categories : ['A', 'B', 'C'];
  const series = block.series.length > 0 ? block.series : [{ name: 'S', values: [1, 2, 1] }];
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const w = 420;
  const h = 220;
  const pad = 28;
  const barGroupW = (w - pad * 2) / cats.length;
  const bars: string[] = [];
  cats.forEach((cat, ci) => {
    series.forEach((s, si) => {
      const v = s.values[ci] ?? 0;
      const bh = ((v / max) * (h - pad * 2)) | 0;
      const bw = Math.max(4, (barGroupW / (series.length + 1)) | 0);
      const x = pad + ci * barGroupW + si * bw + 4;
      const y = h - pad - bh;
      const colors = ['#2563eb', '#16a34a', '#dc2626', '#ca8a04'];
      bars.push(
        `<rect x="${String(x)}" y="${String(y)}" width="${String(bw)}" height="${String(bh)}" fill="${colors[si % colors.length]}"/>`,
      );
    });
    bars.push(
      `<text x="${String(pad + ci * barGroupW + barGroupW / 2)}" y="${String(h - 8)}" text-anchor="middle" font-size="10">${escapeHtml(cat)}</text>`,
    );
  });
  return (
    `<figure class="pf-chart"><figcaption>${escapeHtml(block.title ?? 'Graphique')}</figcaption>` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(w)}" height="${String(h)}" viewBox="0 0 ${String(w)} ${String(h)}">` +
    `<rect width="100%" height="100%" fill="#fafafa" stroke="#ccc"/>${bars.join('')}</svg></figure>`
  );
}

/** Very small linear → MathML for Chromium. */
function linearToMathMl(linear: string): string {
  const esc = escapeHtml(linear);
  // fraction a/b
  const frac = /^(.+)\/(.+)$/.exec(linear.trim());
  if (frac) {
    return `<math display="block"><mfrac><mrow>${escapeHtml(frac[1]!.trim())}</mrow><mrow>${escapeHtml(frac[2]!.trim())}</mrow></mfrac></math>`;
  }
  // superscripts: replace x^2 with <msup>
  let body = esc.replace(/([A-Za-z0-9Α-ω]+)\^([A-Za-z0-9]+)/g, '<msup><mi>$1</mi><mn>$2</mn></msup>');
  body = body.replace(/sqrt\(([^)]+)\)/g, '<msqrt><mrow>$1</mrow></msqrt>');
  return `<math display="block"><mrow>${body}</mrow></math>`;
}

function runHtml(run: Run, media: DocumentModel['media'], bookmarks: Set<string>): string {
  const parts: string[] = [];
  if (run.bookmarkStart !== undefined) {
    for (const bm of run.bookmarkStart) {
      bookmarks.add(bm);
      parts.push(`<span id="${escapeHtml(bm)}"></span>`);
    }
  }
  if (run.break === 'page') {
    parts.push('<div class="pf-page-break"></div>');
  }
  if (run.break === 'line') {
    parts.push('<br/>');
  }
  if (run.tab === true) {
    parts.push('<span class="pf-tab">\u00a0\u00a0\u00a0\u00a0</span>');
  }
  let text = escapeHtml(run.text);
  if (run.vertAlign === 'superscript') text = `<sup>${text}</sup>`;
  if (run.vertAlign === 'subscript') text = `<sub>${text}</sub>`;
  const styles: string[] = [];
  if (run.bold === true) styles.push('font-weight:700');
  if (run.italic === true) styles.push('font-style:italic');
  if (run.underline === true) styles.push('text-decoration:underline');
  if (run.strike === true) styles.push('text-decoration:line-through');
  if (run.smallCaps === true) styles.push('font-variant:small-caps');
  if (run.caps === true) text = text.toUpperCase();
  if (run.highlight !== undefined) styles.push(`background:${run.highlight}`);
  if (run.font !== undefined) styles.push(`font-family:${JSON.stringify(run.font)},serif`);
  if (run.sizePt !== undefined) styles.push(`font-size:${String(run.sizePt)}pt`);
  if (run.color !== undefined) styles.push(`color:#${run.color}`);
  const styleAttr = styles.length > 0 ? ` style="${styles.join(';')}"` : '';
  let inner = text.length > 0 ? `<span${styleAttr}>${text}</span>` : '';
  if (run.link !== undefined && inner.length > 0) {
    const href = run.link.startsWith('#') ? run.link : run.link;
    inner = `<a href="${escapeHtml(href)}">${inner}</a>`;
  }
  parts.push(inner);
  const drawing = run.drawing;
  if (drawing?.type === 'image') {
    const item = media.find((m) => m.id === drawing.mediaId);
    if (item !== undefined) {
      const mime = item.contentType || 'image/png';
      const w = drawing.widthPx ?? 320;
      const h = drawing.heightPx ?? 240;
      parts.push(
        `<img src="data:${mime};base64,${item.dataBase64}" width="${String(w)}" height="${String(h)}" alt="${escapeHtml(drawing.alt ?? '')}"/>`,
      );
    }
  } else if (drawing?.type === 'chart') {
    parts.push(chartSvg(drawing));
  }
  if (run.rawXml !== undefined && run.rawXml.includes('oMath')) {
    // Fallback: show linear-ish text already in run.text; MathML if equation-like
    if (run.text.length > 0) {
      parts.push(`<span class="pf-omath">${escapeHtml(run.text)}</span>`);
    }
  }
  return parts.join('');
}

function paragraphHtml(
  p: Paragraph,
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  headingId?: string,
): string {
  const align = p.align !== undefined ? ` style="text-align:${p.align}"` : '';
  const cls = p.styleId !== undefined ? ` class="pf-${escapeHtml(p.styleId)}"` : '';
  const idAttr = headingId !== undefined ? ` id="${escapeHtml(headingId)}"` : '';
  // Page break mid-paragraph: emit break div between runs so Chromium paginates.
  const body = p.runs.map((r) => runHtml(r, media, bookmarks)).join('');
  return `<p${idAttr}${cls}${align}>${body}</p>`;
}

function tableHtml(table: Table, media: DocumentModel['media'], bookmarks: Set<string>): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells
        .map((cell) => {
          const colspan =
            cell.colSpan !== undefined && cell.colSpan > 1
              ? ` colspan="${String(cell.colSpan)}"`
              : '';
          const inner = cell.blocks.map((b) => blockHtml(b, media, bookmarks)).join('');
          return `<td${colspan}>${inner}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table>${rows}</table>`;
}

function blockHtml(block: Block, media: DocumentModel['media'], bookmarks: Set<string>): string {
  switch (block.type) {
    case 'paragraph': {
      const isHeading =
        block.styleId !== undefined && /^Heading[1-9]$/i.test(block.styleId);
      const headingId = isHeading
        ? `pf-h-${block.styleId}-${block.runs.map((r) => r.text).join('').slice(0, 40).replace(/\W+/g, '-')}`
        : undefined;
      if (headingId !== undefined) bookmarks.add(headingId);
      return paragraphHtml(block, media, bookmarks, headingId);
    }
    case 'table':
      return tableHtml(block, media, bookmarks);
    case 'pageBreak':
      return '<div class="pf-page-break"></div>';
    case 'sectionBreak':
      return '<div class="pf-section-break"></div>';
    case 'image': {
      const item = media.find((m) => m.id === block.mediaId);
      if (item === undefined) return '';
      const w = block.widthPx ?? 320;
      const h = block.heightPx ?? 240;
      return `<img src="data:${item.contentType};base64,${item.dataBase64}" width="${String(w)}" height="${String(h)}" alt="${escapeHtml(block.alt ?? '')}"/>`;
    }
    case 'equation':
      return `<div class="pf-equation">${linearToMathMl(block.linear)}</div>`;
    case 'chart':
      return chartSvg(block);
    case 'toc':
      return (block.entries ?? [])
        .map((e) => {
          const href =
            e.bookmark !== undefined
              ? `#${escapeHtml(e.bookmark)}`
              : e.text.length > 0
                ? `#${escapeHtml(e.text.replace(/\W+/g, '-'))}`
                : '#';
          return `<p class="pf-toc"><a href="${href}">${escapeHtml(e.text)}</a> …… ${String(e.page ?? '')}</p>`;
        })
        .join('');
    case 'formField':
      return `<p>[${escapeHtml(block.name)}=${String(block.value ?? '')}]</p>`;
    case 'crossRef': {
      const href = block.target.startsWith('#') ? block.target : `#${block.target}`;
      return `<p><a href="${escapeHtml(href)}">${escapeHtml(block.result ?? block.target)}</a></p>`;
    }
    default:
      return `<p>${escapeHtml(String((block as { type: string }).type))}</p>`;
  }
}

function sectionPageCss(section: Section, index: number): string {
  const setup = section.pageSetup;
  const widthMm = ((setup.widthTwips ?? 11906) / 1440) * 25.4;
  const heightMm = ((setup.heightTwips ?? 16838) / 1440) * 25.4;
  const mt = ((setup.margins.top ?? 1440) / 1440) * 25.4;
  const mr = ((setup.margins.right ?? 1440) / 1440) * 25.4;
  const mb = ((setup.margins.bottom ?? 1440) / 1440) * 25.4;
  const ml = ((setup.margins.left ?? 1440) / 1440) * 25.4;
  const name = `pf-section-${String(index)}`;
  return (
    `@page ${name} { size: ${widthMm.toFixed(2)}mm ${heightMm.toFixed(2)}mm; ` +
    `margin: ${mt.toFixed(2)}mm ${mr.toFixed(2)}mm ${mb.toFixed(2)}mm ${ml.toFixed(2)}mm; }\n` +
    `.${name} { page: ${name}; }`
  );
}

/** Split body into section chunks using sectionBreak blocks. */
function sectionChunks(doc: DocumentModel): Array<{ sectionIndex: number; blocks: Block[] }> {
  const chunks: Array<{ sectionIndex: number; blocks: Block[] }> = [];
  let sectionIndex = 0;
  let current: Block[] = [];
  for (const block of doc.body) {
    if (block.type === 'sectionBreak') {
      chunks.push({ sectionIndex, blocks: current });
      current = [];
      sectionIndex = Math.min(sectionIndex + 1, Math.max(0, doc.sections.length - 1));
      continue;
    }
    current.push(block);
  }
  chunks.push({ sectionIndex, blocks: current });
  return chunks;
}

/** Full HTML document suitable for printToPDF. */
export function documentToPrintHtml(doc: DocumentModel): string {
  const setup = doc.sections[0]?.pageSetup;
  const widthMm = ((setup?.widthTwips ?? 11906) / 1440) * 25.4;
  const heightMm = ((setup?.heightTwips ?? 16838) / 1440) * 25.4;
  const mt = ((setup?.margins.top ?? 1440) / 1440) * 25.4;
  const mr = ((setup?.margins.right ?? 1440) / 1440) * 25.4;
  const mb = ((setup?.margins.bottom ?? 1440) / 1440) * 25.4;
  const ml = ((setup?.margins.left ?? 1440) / 1440) * 25.4;

  const bookmarks = new Set<string>();
  const pageCss = doc.sections.map((s, i) => sectionPageCss(s, i)).join('\n');
  const chunks = sectionChunks(doc);
  const body = chunks
    .map((chunk) => {
      const cls = `pf-section-${String(chunk.sectionIndex)}`;
      const inner = chunk.blocks.map((b) => blockHtml(b, doc.media, bookmarks)).join('\n');
      return `<section class="${cls}">${inner}</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(doc.meta.language ?? 'fr')}">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(doc.meta.title ?? 'PageForge')}</title>
<style>
  @page { size: ${widthMm.toFixed(2)}mm ${heightMm.toFixed(2)}mm; margin: ${mt.toFixed(2)}mm ${mr.toFixed(2)}mm ${mb.toFixed(2)}mm ${ml.toFixed(2)}mm; }
  ${pageCss}
  html, body { margin: 0; padding: 0; font-family: "Segoe UI", "Helvetica Neue", Arial, "Noto Sans", "Noto Sans CJK", sans-serif; font-size: 11pt; color: #111; }
  p { margin: 0 0 0.4em; line-height: 1.35; }
  .pf-Heading1 { font-size: 16pt; font-weight: 700; margin-top: 0.8em; }
  .pf-Heading2 { font-size: 13pt; font-weight: 700; margin-top: 0.6em; }
  .pf-Heading3 { font-size: 12pt; font-weight: 700; margin-top: 0.5em; }
  table { border-collapse: collapse; width: 100%; margin: 0.5em 0; }
  td, th { border: 1px solid #444; padding: 4px 6px; vertical-align: top; }
  img { max-width: 100%; height: auto; }
  .pf-page-break { break-after: page; page-break-after: always; height: 0; margin: 0; padding: 0; }
  .pf-section-break { break-after: page; page-break-after: always; }
  a { color: #0645ad; }
  del, .pf-del { text-decoration: line-through; color: #a00; }
  .pf-chart { margin: 0.6em 0; }
  .pf-equation { margin: 0.5em 0; }
  math { font-size: 1.1em; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Twips → microns for Electron printToPDF pageSize. */
export function pageSizeMicrons(doc: DocumentModel): { width: number; height: number } {
  const setup = doc.sections[0]?.pageSetup;
  const widthTwips = setup?.widthTwips ?? 11906;
  const heightTwips = setup?.heightTwips ?? 16838;
  return {
    width: Math.round((widthTwips / 1440) * 25400),
    height: Math.round((heightTwips / 1440) * 25400),
  };
}
