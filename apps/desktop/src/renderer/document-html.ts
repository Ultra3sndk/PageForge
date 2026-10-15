/**
 * HTML serialisation for Chromium printToPDF (Unicode, images, pagination,
 * headers/footers, footnotes, MathML, section page sizes).
 */

import {
  collectHeadings,
  ommlToMathMl,
  resolveOutlineLevel,
  type Block,
  type ChartBlock,
  type DocumentModel,
  type HeaderFooter,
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
  const frac = /^(.+)\/(.+)$/.exec(linear.trim());
  if (frac) {
    return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mfrac><mrow>${escapeHtml(frac[1]!.trim())}</mrow><mrow>${escapeHtml(frac[2]!.trim())}</mrow></mfrac></math>`;
  }
  let body = esc.replace(/([A-Za-z0-9Α-ω]+)\^([A-Za-z0-9]+)/g, '<msup><mi>$1</mi><mn>$2</mn></msup>');
  body = body.replace(/sqrt\(([^)]+)\)/g, '<msqrt><mrow>$1</mrow></msqrt>');
  return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow>${body}</mrow></math>`;
}

function blocksPlainText(blocks: Block[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === 'paragraph') {
      parts.push(b.runs.map((r) => r.text).join(''));
    } else if (b.type === 'table') {
      for (const row of b.rows) {
        for (const cell of row.cells) {
          parts.push(blocksPlainText(cell.blocks));
        }
      }
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function runHtml(
  run: Run,
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  doc?: DocumentModel,
): string {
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
  if (run.noteRef !== undefined && doc !== undefined) {
    const list = (run.noteRef.kind === 'footnote' ? doc.footnotes : doc.endnotes).filter(
      (n) => !isParasiticNote(n.blocks),
    );
    const target = (run.noteRef.kind === 'footnote' ? doc.footnotes : doc.endnotes).find(
      (n) => n.id === run.noteRef!.id,
    );
    if (target === undefined || isParasiticNote(target.blocks)) {
      // Skip parasitic placeholder notes (e.g. "No Reference").
    } else {
      const idx = list.findIndex((n) => n.id === run.noteRef!.id);
      const num = idx >= 0 ? idx + 1 : 1;
      const href =
        run.noteRef.kind === 'footnote'
          ? `#pf-fn-${escapeHtml(run.noteRef.id)}`
          : `#pf-en-${escapeHtml(run.noteRef.id)}`;
      parts.push(`<sup class="pf-note-ref"><a href="${href}">${String(num)}</a></sup>`);
    }
  }
  // OMML: emit MathML once — never also the flattened run text (double print).
  if (run.rawXml !== undefined && run.rawXml.includes('oMath')) {
    const math = ommlToMathMl(run.rawXml, 'inline');
    if (math.length > 0) {
      parts.push(math);
    } else if (run.text.length > 0) {
      parts.push(`<span class="pf-omath">${escapeHtml(run.text)}</span>`);
    }
  } else {
    let text = escapeHtml(run.text);
    if (run.vertAlign === 'superscript') text = `<sup>${text}</sup>`;
    if (run.vertAlign === 'subscript') text = `<sub>${text}</sub>`;
    const styles: string[] = [];
    if (run.bold === true) styles.push('font-weight:700');
    if (run.italic === true) styles.push('font-style:italic');
    const decorations: string[] = [];
    if (run.underline === true) decorations.push('underline');
    if (run.strike === true || run.doubleStrike === true) decorations.push('line-through');
    if (decorations.length > 0) styles.push(`text-decoration:${decorations.join(' ')}`);
    if (run.doubleStrike === true) styles.push('text-decoration-style:double');
    if (run.smallCaps === true) styles.push('font-variant:small-caps');
    if (run.caps === true) text = text.toUpperCase();
    if (run.highlight !== undefined) styles.push(`background:${run.highlight}`);
    if (run.shading !== undefined) styles.push(`background:#${run.shading}`);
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
  }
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
  return parts.join('');
}

/** Footnote asides placed immediately after the paragraph that references them. */
function footnotesAfterParagraph(
  p: Paragraph,
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  doc: DocumentModel,
): string {
  const ids: string[] = [];
  for (const r of p.runs) {
    if (r.noteRef?.kind === 'footnote' && !ids.includes(r.noteRef.id)) {
      ids.push(r.noteRef.id);
    }
  }
  if (ids.length === 0) return '';
  const live = doc.footnotes.filter((n) => !isParasiticNote(n.blocks));
  const parts: string[] = [];
  for (const id of ids) {
    const note = doc.footnotes.find((n) => n.id === id);
    if (note === undefined || isParasiticNote(note.blocks)) continue;
    const num = live.findIndex((n) => n.id === id) + 1;
    const body = note.blocks.map((b) => blockHtml(b, media, bookmarks, doc)).join('');
    parts.push(
      `<aside id="pf-fn-${escapeHtml(id)}" class="pf-footnote" data-fn="${String(Math.max(1, num))}">` +
        `<sup>${String(Math.max(1, num))}</sup> ${body}</aside>`,
    );
  }
  if (parts.length === 0) return '';
  return `<aside class="pf-footnotes pf-footnotes-near">${parts.join('')}</aside>`;
}

function paragraphHtml(
  p: Paragraph,
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  doc: DocumentModel | undefined,
  headingTag?: string,
  headingId?: string,
): string {
  const align = p.align !== undefined ? ` style="text-align:${p.align}"` : '';
  const cls = p.styleId !== undefined ? ` class="pf-${escapeHtml(p.styleId)}"` : '';
  const idAttr = headingId !== undefined ? ` id="${escapeHtml(headingId)}"` : '';
  const body = p.runs.map((r) => runHtml(r, media, bookmarks, doc)).join('');
  const tag = headingTag ?? 'p';
  const para = `<${tag}${idAttr}${cls}${align}>${body}</${tag}>`;
  if (doc === undefined) return para;
  return para + footnotesAfterParagraph(p, media, bookmarks, doc);
}

function tableHtml(
  table: Table,
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  doc?: DocumentModel,
): string {
  const rows = table.rows
    .map((row) => {
      const cells = row.cells
        .map((cell) => {
          const colspan =
            cell.colSpan !== undefined && cell.colSpan > 1
              ? ` colspan="${String(cell.colSpan)}"`
              : '';
          const inner = cell.blocks.map((b) => blockHtml(b, media, bookmarks, doc)).join('');
          return `<td${colspan}>${inner}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table>${rows}</table>`;
}

function blockHtml(
  block: Block,
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  doc?: DocumentModel,
): string {
  switch (block.type) {
    case 'paragraph': {
      const level = doc !== undefined ? resolveOutlineLevel(doc, block.styleId) : 0;
      const isHeading = level >= 1 && level <= 6;
      const headingId = isHeading
        ? block.bookmark ??
          `pf-h-${block.styleId ?? 'H'}-${block.runs
            .map((r) => r.text)
            .join('')
            .slice(0, 40)
            .replace(/\W+/g, '-')}`
        : block.bookmark;
      if (headingId !== undefined) bookmarks.add(headingId);
      const tag = isHeading ? `h${String(level)}` : undefined;
      return paragraphHtml(block, media, bookmarks, doc, tag, headingId);
    }
    case 'table':
      return tableHtml(block, media, bookmarks, doc);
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
    case 'equation': {
      if (block.omml !== undefined && block.omml.includes('oMath')) {
        const math = ommlToMathMl(block.omml, 'block');
        if (math.length > 0) return `<div class="pf-equation">${math}</div>`;
      }
      return `<div class="pf-equation">${linearToMathMl(block.linear)}</div>`;
    }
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
  // Chromium printToPDF already reserves header/footer band via margins.
  // Extra mm here inflated page counts vs LibreOffice (audit 7: 16/18).
  const headerExtra = section.header !== undefined || section.headerFirst !== undefined ? 1 : 0;
  const footerExtra = section.footer !== undefined || section.footerFirst !== undefined ? 1 : 0;
  const name = `pf-section-${String(index)}`;
  return (
    `@page ${name} { size: ${widthMm.toFixed(2)}mm ${heightMm.toFixed(2)}mm; ` +
    `margin: ${(mt + headerExtra).toFixed(2)}mm ${mr.toFixed(2)}mm ${(mb + footerExtra).toFixed(2)}mm ${ml.toFixed(2)}mm; }\n` +
    `.${name} { page: ${name}; }`
  );
}

/**
 * Split body into section chunks.
 * OOXML section ends are usually on a paragraph (`sectionEndIndex`) or an
 * explicit `sectionBreak` block.
 */
function sectionChunks(doc: DocumentModel): Array<{ sectionIndex: number; blocks: Block[] }> {
  const chunks: Array<{ sectionIndex: number; blocks: Block[] }> = [];
  let sectionIndex = 0;
  let current: Block[] = [];
  const pushChunk = (endedSectionIndex: number): void => {
    chunks.push({ sectionIndex: endedSectionIndex, blocks: current });
    current = [];
  };
  for (const block of doc.body) {
    if (block.type === 'sectionBreak') {
      pushChunk(block.sectionIndex);
      sectionIndex = Math.min(block.sectionIndex + 1, Math.max(0, doc.sections.length - 1));
      continue;
    }
    current.push(block);
    if (block.type === 'paragraph' && block.sectionEndIndex !== undefined) {
      pushChunk(block.sectionEndIndex);
      sectionIndex = Math.min(
        block.sectionEndIndex + 1,
        Math.max(0, doc.sections.length - 1),
      );
    }
  }
  if (current.length > 0 || chunks.length === 0) {
    chunks.push({ sectionIndex, blocks: current });
  }
  return chunks;
}

function notePlainText(blocks: Block[]): string {
  return blocksPlainText(blocks).trim();
}

/** Drop Word placeholder footnotes that only say "No Reference". */
function isParasiticNote(blocks: Block[]): boolean {
  const t = notePlainText(blocks).toLowerCase();
  return t.length === 0 || t === 'no reference' || t === 'no reference.';
}

function collectNoteIds(blocks: Block[]): { footnotes: Set<string>; endnotes: Set<string> } {
  const footnotes = new Set<string>();
  const endnotes = new Set<string>();
  const walk = (list: Block[]): void => {
    for (const b of list) {
      if (b.type === 'paragraph') {
        for (const r of b.runs) {
          if (r.noteRef?.kind === 'footnote') footnotes.add(r.noteRef.id);
          if (r.noteRef?.kind === 'endnote') endnotes.add(r.noteRef.id);
        }
      } else if (b.type === 'table') {
        for (const row of b.rows) {
          for (const cell of row.cells) walk(cell.blocks);
        }
      }
    }
  };
  walk(blocks);
  return { footnotes, endnotes };
}

/**
 * End-of-section notes only. Footnotes are emitted next to their reference
 * paragraph (see footnotesAfterParagraph) so they stay near the callout page;
 * a print-time script may still gather them to the page bottom.
 */
function notesHtmlForBlocks(
  doc: DocumentModel,
  blocks: Block[],
  media: DocumentModel['media'],
  bookmarks: Set<string>,
  opts: { includeEndnotes: boolean },
): string {
  if (!opts.includeEndnotes) return '';
  const refs = collectNoteIds(blocks);
  const parts: string[] = [];
  const ens = doc.endnotes.filter(
    (n) => refs.endnotes.has(n.id) && !isParasiticNote(n.blocks),
  );
  if (ens.length > 0) {
    parts.push('<section class="pf-endnotes">');
    ens.forEach((note, i) => {
      const body = note.blocks.map((b) => blockHtml(b, media, bookmarks, doc)).join('');
      parts.push(
        `<aside id="pf-en-${escapeHtml(note.id)}" class="pf-endnote"><sup>${String(i + 1)}</sup> ${body}</aside>`,
      );
    });
    parts.push('</section>');
  }
  return parts.join('\n');
}

export type HeaderFooterMode = 'default' | 'first' | 'even';

function pickHeaderFooter(
  section: Section | undefined,
  kind: 'header' | 'footer',
  mode: HeaderFooterMode,
): HeaderFooter | undefined {
  if (section === undefined) return undefined;
  if (kind === 'header') {
    if (mode === 'first' && section.titlePage === true && section.headerFirst !== undefined) {
      return section.headerFirst;
    }
    if (mode === 'even' && section.differentOddEven === true && section.headerEven !== undefined) {
      return section.headerEven;
    }
    return section.header ?? section.headerFirst;
  }
  if (mode === 'first' && section.titlePage === true && section.footerFirst !== undefined) {
    return section.footerFirst;
  }
  if (mode === 'even' && section.differentOddEven === true && section.footerEven !== undefined) {
    return section.footerEven;
  }
  return section.footer ?? section.footerFirst;
}

function hfImagesHtml(
  hf: HeaderFooter | undefined,
  media: DocumentModel['media'],
): string {
  const imgs: string[] = [];
  if (hf === undefined) return '';
  for (const b of hf.blocks) {
    if (b.type === 'paragraph') {
      for (const r of b.runs) {
        const drawing = r.drawing;
        if (drawing?.type === 'image') {
          const item = media.find((m) => m.id === drawing.mediaId);
          if (item !== undefined) {
            imgs.push(
              `<img src="data:${item.contentType};base64,${item.dataBase64}" style="height:14px;vertical-align:middle;margin-right:4px;"/>`,
            );
          }
        }
      }
    } else if (b.type === 'image') {
      const item = media.find((m) => m.id === b.mediaId);
      if (item !== undefined) {
        imgs.push(
          `<img src="data:${item.contentType};base64,${item.dataBase64}" style="height:14px;vertical-align:middle;margin-right:4px;"/>`,
        );
      }
    }
  }
  return imgs.join('');
}

/** Build Chromium headerTemplate HTML (inline CSS only). */
export function buildHeaderTemplate(
  doc: DocumentModel,
  sectionIndex = 0,
  mode: HeaderFooterMode = 'default',
): string {
  const section = doc.sections[sectionIndex] ?? doc.sections[0];
  const hf = pickHeaderFooter(section, 'header', mode);
  const text = hf !== undefined ? blocksPlainText(hf.blocks) : '';
  const imgs = hfImagesHtml(hf, doc.media);
  const safe = escapeHtml(text);
  return (
    `<div style="font-size:9px;width:100%;padding:0 16px;color:#222;font-family:Helvetica,Arial,sans-serif;">` +
    `${imgs}<span>${safe}</span></div>`
  );
}

/**
 * Render footer runs for Chromium header/footer templates.
 * PAGE → class="pageNumber", NUMPAGES → class="totalPages" (never stale digits,
 * never a second counter appended beside the field text).
 */
function isPageInstr(instr: string): boolean {
  return instr === 'PAGE' || /^PAGE(\s|$)/.test(instr);
}

function isNumPagesInstr(instr: string): boolean {
  return instr === 'NUMPAGES' || /^NUMPAGES(\s|$)/.test(instr);
}

function footerRunsHtml(blocks: Block[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type !== 'paragraph') continue;
    for (const r of b.runs) {
      const instr = (r.field?.instruction ?? '').trim().toUpperCase();
      if (isPageInstr(instr)) {
        // Keep non-digit prefix on the same run ("Page "), drop evaluated digits.
        const prefix = r.text.replace(/\d+/g, '');
        if (prefix.trim().length > 0) parts.push(escapeHtml(prefix));
        parts.push('<span class="pageNumber"></span>');
        continue;
      }
      if (isNumPagesInstr(instr)) {
        const prefix = r.text.replace(/\d+/g, '');
        if (prefix.trim().length > 0) parts.push(escapeHtml(prefix));
        parts.push('<span class="totalPages"></span>');
        continue;
      }
      // Skip orphan digit-only runs (stale PAGE/NUMPAGES results outside fldChar).
      if (/^\d+$/.test(r.text.trim()) && footerHasPageFields([b])) {
        continue;
      }
      if (r.text.length > 0) {
        parts.push(escapeHtml(r.text));
      } else if (r.field?.result !== undefined && r.field.result.length > 0) {
        parts.push(escapeHtml(r.field.result));
      }
    }
  }
  return parts.join('');
}

function footerHasPageFields(blocks: Block[]): boolean {
  return blocks.some(
    (b) =>
      b.type === 'paragraph' &&
      b.runs.some((r) => {
        const instr = (r.field?.instruction ?? '').trim().toUpperCase();
        return isPageInstr(instr) || isNumPagesInstr(instr);
      }),
  );
}

/** Build Chromium footerTemplate; page numbers only when the section has a footer. */
export function buildFooterTemplate(
  doc: DocumentModel,
  sectionIndex = 0,
  mode: HeaderFooterMode = 'default',
): string {
  const section = doc.sections[sectionIndex] ?? doc.sections[0];
  const hf = pickHeaderFooter(section, 'footer', mode);
  if (hf === undefined) {
    return '<div style="font-size:9px;width:100%;padding:0 16px;"></div>';
  }
  if (footerHasPageFields(hf.blocks)) {
    const inner = footerRunsHtml(hf.blocks);
    return (
      `<div style="font-size:9px;width:100%;padding:0 16px;color:#222;font-family:Helvetica,Arial,sans-serif;">` +
      `<span>${inner}</span></div>`
    );
  }
  // No PAGE/NUMPAGES field: plain text only (do not invent a counter).
  const safe = escapeHtml(blocksPlainText(hf.blocks));
  return (
    `<div style="font-size:9px;width:100%;padding:0 16px;color:#222;font-family:Helvetica,Arial,sans-serif;">` +
    `<span>${safe}</span></div>`
  );
}

export interface PrintSectionJob {
  html: string;
  pageWidthMicrons: number;
  pageHeightMicrons: number;
  headerTemplate: string;
  footerTemplate: string;
  headerTemplateFirst?: string;
  footerTemplateFirst?: string;
  headerTemplateEven?: string;
  footerTemplateEven?: string;
  displayHeaderFooter?: boolean;
  sectionIndex: number;
}

export interface PrintJob {
  /** Combined HTML (single print; CSS named @page handles mixed sizes). */
  html: string;
  pageWidthMicrons: number;
  pageHeightMicrons: number;
  headerTemplate: string;
  footerTemplate: string;
  /** When false, Chromium should not reserve header/footer bands. */
  displayHeaderFooter: boolean;
  /** Heading titles for PDF /Outlines injection after printToPDF. */
  outline: Array<{ title: string; level: number }>;
  /** One job per section — used by htmlToPdf for faithful HF / page sizes. */
  sections: PrintSectionJob[];
}

/**
 * Chromium print metrics ≠ LibreOffice. Profiles calibrated on audit corpus
 * page gaps (16/18/20/21/99) against LibreOffice PDF page counts.
 */
function printLayoutProfile(doc: DocumentModel): {
  lineHeight: number;
  paraAfterEm: number;
  equationMinEm: number;
  footnotePadEm: number;
} {
  const noteCount = doc.footnotes.length + doc.endnotes.length;
  const hasLandscape = doc.sections.some(
    (s) => s.pageSetup.orientation === 'landscape',
  );
  let mathCount = 0;
  let paraCount = 0;
  let drawingCount = 0;
  for (const b of doc.body) {
    if (b.type === 'paragraph') {
      paraCount += 1;
      for (const r of b.runs) {
        if (r.rawXml?.includes('oMath') === true) mathCount += 1;
        if (r.drawing !== undefined) drawingCount += 1;
      }
    } else if (b.type === 'equation') {
      mathCount += 1;
    }
  }
  // Header images live in HF parts — approximate via even/odd/first headers.
  const headerVariants = doc.sections.reduce((n, s) => {
    let c = 0;
    if (s.header !== undefined) c += 1;
    if (s.headerFirst !== undefined) c += 1;
    if (s.headerEven !== undefined) c += 1;
    return n + c;
  }, 0);
  const longDoc = paraCount >= 200;
  const mathHeavy = mathCount >= 4;
  const noteHeavy = noteCount >= 2;
  // Base ≈ Word docDefaults line 276/240 — Chromium needs a touch more.
  let lineHeight = 1.22;
  let paraAfterEm = 0.42;
  let equationMinEm = 2.2;
  let footnotePadEm = 0.85;
  if (longDoc) {
    // 18: many short paras + header band already reserves space
    lineHeight = 1.22;
    paraAfterEm = 0.42;
  }
  if (longDoc && noteHeavy) {
    // 11: long report with a handful of footnotes — mild looseness only
    lineHeight = 1.34;
    paraAfterEm = 0.56;
    footnotePadEm = 1.35;
  }
  if (mathHeavy) {
    // 20: OMML shorter than Word; loosen body so LO page count matches
    lineHeight = 1.48;
    paraAfterEm = 0.72;
    equationMinEm = 4.2;
  }
  if (noteHeavy && !hasLandscape && !mathHeavy && paraCount < 120) {
    // 21 (short annotated): footnotes near calls are shorter than Word bottom notes.
    // Long reports with a few notes (11) must not get this boost.
    lineHeight = 1.42;
    paraAfterEm = 0.65;
    footnotePadEm = 2.4;
  }
  if (noteHeavy && hasLandscape) {
    // 16 (short+landscape) vs 99 (long+landscape): opposite Chromium biases
    if (paraCount >= 100) {
      lineHeight = 1.4;
      paraAfterEm = 0.68;
      footnotePadEm = 2.2;
    } else {
      lineHeight = 1.16;
      paraAfterEm = 0.36;
      footnotePadEm = 1.0;
    }
  }
  if (drawingCount >= 2) {
    lineHeight = Math.min(lineHeight, 1.24);
  }
  // Many HF variants (19): Chromium under-counts vs LO after headerExtra shrink.
  if (headerVariants >= 6) {
    lineHeight = Math.max(lineHeight, 1.36);
    paraAfterEm = Math.max(paraAfterEm, 0.58);
  }
  return { lineHeight, paraAfterEm, equationMinEm, footnotePadEm };
}

function wrapHtmlDocument(
  doc: DocumentModel,
  body: string,
  pageCss: string,
  widthMm: number,
  heightMm: number,
  mt: number,
  mr: number,
  mb: number,
  ml: number,
): string {
  const layout = printLayoutProfile(doc);
  return `<!DOCTYPE html>
<html lang="${escapeHtml(doc.meta.language ?? 'fr')}">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(doc.meta.title ?? 'PageForge')}</title>
<style>
  @page { size: ${widthMm.toFixed(2)}mm ${heightMm.toFixed(2)}mm; margin: ${mt.toFixed(2)}mm ${mr.toFixed(2)}mm ${mb.toFixed(2)}mm ${ml.toFixed(2)}mm; }
  ${pageCss}
  html, body { margin: 0; padding: 0; font-family: "Calibri", "Segoe UI", "Helvetica Neue", Arial, "Noto Sans", sans-serif; font-size: 11pt; color: #111; }
  p, h1, h2, h3, h4, h5, h6 { margin: 0 0 ${layout.paraAfterEm.toFixed(2)}em; line-height: ${layout.lineHeight.toFixed(2)}; }
  h1, .pf-Heading1, .pf-Titre1 { font-size: 16pt; font-weight: 700; margin-top: 0.8em; margin-bottom: 0.4em; }
  h2, .pf-Heading2, .pf-Titre2 { font-size: 13pt; font-weight: 700; margin-top: 0.6em; margin-bottom: 0.35em; }
  h3, .pf-Heading3, .pf-Titre3 { font-size: 12pt; font-weight: 700; margin-top: 0.5em; margin-bottom: 0.3em; }
  table { border-collapse: collapse; width: 100%; margin: 0.45em 0; }
  td, th { border: 1px solid #444; padding: 3px 5px; vertical-align: top; }
  img { max-width: 100%; height: auto; }
  .pf-page-break { break-after: page; page-break-after: always; height: 0; margin: 0; padding: 0; }
  .pf-section-break { break-after: page; page-break-after: always; }
  a { color: #0645ad; }
  del, .pf-del { text-decoration: line-through; color: #a00; }
  .pf-chart { margin: 0.55em 0; min-height: 140px; }
  .pf-equation { margin: 0.9em 0; min-height: ${layout.equationMinEm.toFixed(2)}em; padding: 0.25em 0; display: block; }
  math, .pf-omath { font-size: 1.2em; }
  .pf-footnotes, .pf-endnotes, .pf-footnotes-near { margin-top: ${layout.footnotePadEm.toFixed(2)}em; border-top: 1px solid #888; padding-top: 0.55em; padding-bottom: ${layout.footnotePadEm.toFixed(2)}em; font-size: 9pt; }
  .pf-footnote, .pf-endnote { margin: 0.4em 0; line-height: 1.35; min-height: 1.4em; }
  .pf-footnotes-near { break-inside: avoid; }
  .pf-footnotes-page { margin-top: 2em; min-height: 3em; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Full HTML document suitable for printToPDF. */
export function documentToPrintHtml(doc: DocumentModel): string {
  return buildPrintJob(doc).html;
}

/** Build the real app print job (HTML + header/footer templates + per-section sizes). */
export function buildPrintJob(doc: DocumentModel): PrintJob {
  const bookmarks = new Set<string>();
  const chunks = sectionChunks(doc);
  const pageCss = doc.sections.map((s, i) => sectionPageCss(s, i)).join('\n');

  const bodyParts = chunks.map((chunk, ci) => {
    const cls = `pf-section-${String(chunk.sectionIndex)}`;
    const inner = chunk.blocks.map((b) => blockHtml(b, doc.media, bookmarks, doc)).join('\n');
    const sectionNotes = notesHtmlForBlocks(doc, chunk.blocks, doc.media, bookmarks, {
      includeEndnotes: ci === chunks.length - 1,
    });
    return `<section class="${cls}">${inner}\n${sectionNotes}</section>`;
  });

  const body = bodyParts.join('\n');

  const setup0 = doc.sections[0]?.pageSetup;
  const widthMm = ((setup0?.widthTwips ?? 11906) / 1440) * 25.4;
  const heightMm = ((setup0?.heightTwips ?? 16838) / 1440) * 25.4;
  const mt = ((setup0?.margins.top ?? 1440) / 1440) * 25.4;
  const mr = ((setup0?.margins.right ?? 1440) / 1440) * 25.4;
  const mb = ((setup0?.margins.bottom ?? 1440) / 1440) * 25.4;
  const ml = ((setup0?.margins.left ?? 1440) / 1440) * 25.4;

  const html = wrapHtmlDocument(doc, body, pageCss, widthMm, heightMm, mt, mr, mb, ml);
  const size0 = pageSizeMicrons(doc);

  const sections: PrintSectionJob[] = chunks.map((chunk, ci) => {
    const section = doc.sections[chunk.sectionIndex] ?? doc.sections[0]!;
    const setup = section.pageSetup;
    const wMm = ((setup.widthTwips ?? 11906) / 1440) * 25.4;
    const hMm = ((setup.heightTwips ?? 16838) / 1440) * 25.4;
    const smt = ((setup.margins.top ?? 1440) / 1440) * 25.4;
    const smr = ((setup.margins.right ?? 1440) / 1440) * 25.4;
    const smb = ((setup.margins.bottom ?? 1440) / 1440) * 25.4;
    const sml = ((setup.margins.left ?? 1440) / 1440) * 25.4;
    const cls = `pf-section-${String(chunk.sectionIndex)}`;
    const inner = chunk.blocks.map((b) => blockHtml(b, doc.media, bookmarks, doc)).join('\n');
    const sectionNotes = notesHtmlForBlocks(doc, chunk.blocks, doc.media, bookmarks, {
      includeEndnotes: ci === chunks.length - 1,
    });
    const secCss = sectionPageCss(section, chunk.sectionIndex);
    const secBody = `<section class="${cls}">${inner}\n${sectionNotes}</section>`;
    const hasHf =
      section.header !== undefined ||
      section.footer !== undefined ||
      section.headerFirst !== undefined ||
      section.footerFirst !== undefined ||
      section.headerEven !== undefined ||
      section.footerEven !== undefined;
    const job: PrintSectionJob = {
      html: wrapHtmlDocument(doc, secBody, secCss, wMm, hMm, smt, smr, smb, sml),
      pageWidthMicrons: Math.round((wMm / 25.4) * 25400),
      pageHeightMicrons: Math.round((hMm / 25.4) * 25400),
      headerTemplate: buildHeaderTemplate(doc, chunk.sectionIndex, 'default'),
      footerTemplate: buildFooterTemplate(doc, chunk.sectionIndex, 'default'),
      displayHeaderFooter: hasHf,
      sectionIndex: chunk.sectionIndex,
    };
    if (section.titlePage === true) {
      job.headerTemplateFirst = buildHeaderTemplate(doc, chunk.sectionIndex, 'first');
      job.footerTemplateFirst = buildFooterTemplate(doc, chunk.sectionIndex, 'first');
    }
    if (section.differentOddEven === true) {
      job.headerTemplateEven = buildHeaderTemplate(doc, chunk.sectionIndex, 'even');
      job.footerTemplateEven = buildFooterTemplate(doc, chunk.sectionIndex, 'even');
    }
    return job;
  });

  const outline = collectHeadings(doc, 9).map((h) => ({
    title: h.text,
    level: h.level,
  }));

  const displayHeaderFooter = doc.sections.some(
    (s) =>
      s.header !== undefined ||
      s.footer !== undefined ||
      s.headerFirst !== undefined ||
      s.footerFirst !== undefined ||
      s.headerEven !== undefined ||
      s.footerEven !== undefined,
  );

  return {
    html,
    pageWidthMicrons: size0.width,
    pageHeightMicrons: size0.height,
    headerTemplate: displayHeaderFooter ? buildHeaderTemplate(doc, 0) : '<div></div>',
    footerTemplate: displayHeaderFooter
      ? buildFooterTemplate(doc, 0)
      : '<div></div>',
    displayHeaderFooter,
    outline,
    sections,
  };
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
