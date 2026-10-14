/**
 * HTML serialisation for Chromium printToPDF (Unicode, images, pagination).
 */

import {
  type Block,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
} from '@pageforge/model';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function runHtml(run: Run, media: DocumentModel['media']): string {
  const parts: string[] = [];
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
  if (run.font !== undefined) styles.push(`font-family:${JSON.stringify(run.font)},serif`);
  if (run.sizePt !== undefined) styles.push(`font-size:${String(run.sizePt)}pt`);
  if (run.color !== undefined) styles.push(`color:#${run.color}`);
  const styleAttr = styles.length > 0 ? ` style="${styles.join(';')}"` : '';
  let inner = text.length > 0 ? `<span${styleAttr}>${text}</span>` : '';
  if (run.link !== undefined && inner.length > 0) {
    inner = `<a href="${escapeHtml(run.link)}">${inner}</a>`;
  }
  parts.push(inner);
  if (run.drawing?.type === 'image') {
    const item = media.find((m) => m.id === run.drawing!.mediaId);
    if (item !== undefined) {
      const mime = item.contentType || 'image/png';
      const w = run.drawing.widthPx ?? 320;
      const h = run.drawing.heightPx ?? 240;
      parts.push(
        `<img src="data:${mime};base64,${item.dataBase64}" width="${String(w)}" height="${String(h)}" alt="${escapeHtml(run.drawing.alt ?? '')}"/>`,
      );
    }
  }
  return parts.join('');
}

function paragraphHtml(p: Paragraph, media: DocumentModel['media']): string {
  const align = p.align !== undefined ? ` style="text-align:${p.align}"` : '';
  const cls = p.styleId !== undefined ? ` class="pf-${escapeHtml(p.styleId)}"` : '';
  return `<p${cls}${align}>${p.runs.map((r) => runHtml(r, media)).join('')}</p>`;
}

function tableHtml(table: Table, media: DocumentModel['media']): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells
        .map((cell) => {
          const colspan = cell.colSpan !== undefined && cell.colSpan > 1 ? ` colspan="${String(cell.colSpan)}"` : '';
          const inner = cell.blocks.map((b) => blockHtml(b, media)).join('');
          return `<td${colspan}>${inner}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table>${rows}</table>`;
}

function blockHtml(block: Block, media: DocumentModel['media']): string {
  switch (block.type) {
    case 'paragraph':
      return paragraphHtml(block, media);
    case 'table':
      return tableHtml(block, media);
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
      return `<p class="pf-equation">${escapeHtml(block.linear)}</p>`;
    case 'chart':
      return `<p class="pf-chart"><strong>${escapeHtml(block.title ?? 'Graphique')}</strong></p>`;
    case 'toc':
      return (block.entries ?? [])
        .map((e) => `<p class="pf-toc">${escapeHtml(e.text)} …… ${String(e.page ?? '')}</p>`)
        .join('');
    case 'formField':
      return `<p>[${escapeHtml(block.name)}=${String(block.value ?? '')}]</p>`;
    default:
      return `<p>${escapeHtml(JSON.stringify(block.type))}</p>`;
  }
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

  const body = doc.body.map((b) => blockHtml(b, doc.media)).join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(doc.meta.language ?? 'fr')}">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(doc.meta.title ?? 'PageForge')}</title>
<style>
  @page { size: ${widthMm.toFixed(2)}mm ${heightMm.toFixed(2)}mm; margin: ${mt.toFixed(2)}mm ${mr.toFixed(2)}mm ${mb.toFixed(2)}mm ${ml.toFixed(2)}mm; }
  html, body { margin: 0; padding: 0; font-family: "Segoe UI", "Helvetica Neue", Arial, "Noto Sans", "Noto Sans CJK", sans-serif; font-size: 11pt; color: #111; }
  p { margin: 0 0 0.4em; line-height: 1.35; }
  .pf-Heading1 { font-size: 16pt; font-weight: 700; margin-top: 0.8em; }
  .pf-Heading2 { font-size: 13pt; font-weight: 700; margin-top: 0.6em; }
  .pf-Heading3 { font-size: 12pt; font-weight: 700; margin-top: 0.5em; }
  table { border-collapse: collapse; width: 100%; margin: 0.5em 0; }
  td, th { border: 1px solid #444; padding: 4px 6px; vertical-align: top; }
  img { max-width: 100%; height: auto; }
  .pf-page-break { break-after: page; page-break-after: always; height: 0; }
  .pf-section-break { break-after: page; page-break-after: always; }
  a { color: #0645ad; }
  del, .pf-del { text-decoration: line-through; color: #a00; }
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
  // 1 twip = 1/1440 inch; 1 inch = 25400 microns
  return {
    width: Math.round((widthTwips / 1440) * 25400),
    height: Math.round((heightTwips / 1440) * 25400),
  };
}
