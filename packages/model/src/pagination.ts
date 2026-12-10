/**
 * Pure multi-page layout pagination calculator for WYSIWYG multi-page preview.
 *
 * Splits `DocumentModel.body` across physical sheets honoring:
 * - Per-section paper dimensions, orientation (portrait/landscape), and margins
 * - Explicit `pageBreak` and `sectionBreak` blocks (plus paragraph `sectionEndIndex`)
 * - Estimated or DOM-measured block heights against printable body area
 * - Per-page header/footer selection (`titlePage`, `differentOddEven`)
 * - Live `PAGE` / `NUMPAGES` / `DATE` / `TITLE` field evaluation
 * - Per-page footnote collection
 */

import { evaluateSimpleField } from './fields.js';
import {
  DEFAULT_PAGE_SETUP,
  emuToPx,
  type Block,
  type DocumentModel,
  type HeaderFooter,
  type PageSetup,
  type Paragraph,
  type Section,
} from './types.js';

export interface PageSlice {
  pageNumber: number;
  totalPages: number;
  sectionIndex: number;
  pageSetup: PageSetup;
  blockIndices: number[];
  headerText: string;
  footerText: string;
  footnoteIds: string[];
  isFirstOfSection: boolean;
  isEvenPage: boolean;
}

const TWIPS_PER_PX = 15;
const HEADER_FOOTER_RESERVE_PX = 76;

function estimateBlockHeightPx(block: Block, printableWidthPx: number): number {
  switch (block.type) {
    case 'paragraph': {
      const text = block.runs.map((r) => r.text).join('');
      const fontSizePt =
        block.styleId === 'Heading1'
          ? 16
          : block.styleId === 'Heading2'
            ? 13
            : block.styleId === 'Heading3'
              ? 12
              : (block.runs[0]?.sizePt ?? 11);
      const lineHeightPx = fontSizePt * 1.333 * 1.55;
      const charsPerLine = Math.max(20, Math.floor(printableWidthPx / (fontSizePt * 0.65)));
      const lines = Math.max(1, Math.ceil(Math.max(1, text.length) / charsPerLine));
      const spacingBefore = (block.spacing?.before ?? 0) / TWIPS_PER_PX;
      const spacingAfter = (block.spacing?.after ?? 120) / TWIPS_PER_PX;
      return Math.ceil(lines * lineHeightPx + spacingBefore + spacingAfter);
    }
    case 'table':
      return Math.max(48, block.rows.length * 36 + 20);
    case 'image':
      return (
        (block.heightPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.heightEmu) : 180)) +
        36
      );
    case 'shape':
    case 'textBox':
      return emuToPx(block.geometry.heightEmu) + 24;
    case 'chart':
      return 250;
    case 'equation':
      return 56;
    case 'toc':
      return Math.max(64, (block.entries?.length ?? 2) * 24 + 44);
    case 'index':
      return Math.max(64, (block.entries?.length ?? 2) * 22 + 44);
    case 'pageBreak':
    case 'sectionBreak':
      return 0;
    default:
      return 32;
  }
}

function collectFootnoteIdsInBlock(block: Block): string[] {
  const ids: string[] = [];
  if (block.type === 'paragraph') {
    for (const run of block.runs) {
      if (run.noteRef?.kind === 'footnote') ids.push(run.noteRef.id);
    }
  } else if (block.type === 'table') {
    for (const row of block.rows) {
      for (const cell of row.cells) {
        for (const inner of cell.blocks) {
          ids.push(...collectFootnoteIdsInBlock(inner));
        }
      }
    }
  } else if (block.type === 'textBox') {
    for (const inner of block.blocks) {
      ids.push(...collectFootnoteIdsInBlock(inner));
    }
  }
  return ids;
}

export function renderHeaderFooterText(
  hf: HeaderFooter | undefined,
  ctx: { page: number; pages: number; title?: string },
): string {
  if (hf === undefined) return '';
  return hf.blocks
    .filter((b): b is Paragraph => b.type === 'paragraph')
    .map((p) =>
      p.runs
        .map((r) => {
          if (r.field !== undefined) {
            const evaluated = evaluateSimpleField(r.field.instruction, ctx);
            if (evaluated !== r.field.instruction) return evaluated;
            return r.field.result ?? r.text;
          }
          return r.text;
        })
        .join(''),
    )
    .join('\n')
    .trim();
}

export function pickHeaderFooterForPage(
  section: Section,
  slot: 'header' | 'footer',
  isFirstOfSection: boolean,
  isEvenPage: boolean,
): HeaderFooter | undefined {
  if (section.titlePage === true && isFirstOfSection) {
    return slot === 'header' ? section.headerFirst : section.footerFirst;
  }
  if (section.differentOddEven === true && isEvenPage) {
    return slot === 'header' ? section.headerEven : section.footerEven;
  }
  return slot === 'header' ? section.header : section.footer;
}

/** Splits a document into visual `PageSlice` sheets honoring sections, breaks, and heights. */
export function paginateDocument(
  doc: DocumentModel,
  measuredHeightsPx?: ReadonlyMap<number, number>,
): PageSlice[] {
  const sections =
    doc.sections.length > 0 ? doc.sections : [{ pageSetup: DEFAULT_PAGE_SETUP }];

  interface DraftPage {
    sectionIndex: number;
    pageSetup: PageSetup;
    blockIndices: number[];
    footnoteIds: string[];
    isFirstOfSection: boolean;
    usedHeightPx: number;
  }

  const drafts: DraftPage[] = [];
  let sectionIdx = 0;
  let sectionPageCount = 0;

  const openPage = (secIdx: number): DraftPage => {
    const safeSec = Math.max(0, Math.min(secIdx, sections.length - 1));
    const sec = sections[safeSec]!;
    sectionPageCount += 1;
    const page: DraftPage = {
      sectionIndex: safeSec,
      pageSetup: sec.pageSetup,
      blockIndices: [],
      footnoteIds: [],
      isFirstOfSection: sectionPageCount === 1,
      usedHeightPx: 0,
    };
    drafts.push(page);
    return page;
  };

  let curPage = openPage(0);

  for (let i = 0; i < doc.body.length; i += 1) {
    const block = doc.body[i]!;
    if (block.type === 'pageBreak') {
      curPage = openPage(sectionIdx);
      continue;
    }
    if (block.type === 'sectionBreak') {
      sectionIdx = Math.min(sections.length - 1, block.sectionIndex + 1);
      sectionPageCount = 0;
      curPage = openPage(sectionIdx);
      continue;
    }

    const ps = curPage.pageSetup;
    const printableWidthPx = Math.max(
      180,
      (ps.widthTwips - ps.margins.left - ps.margins.right) / TWIPS_PER_PX,
    );
    const printableHeightPx = Math.max(
      240,
      (ps.heightTwips - ps.margins.top - ps.margins.bottom) / TWIPS_PER_PX - HEADER_FOOTER_RESERVE_PX,
    );
    const colCount = Math.max(1, ps.columns?.count ?? 1);
    const rawHeight = measuredHeightsPx?.get(i) ?? estimateBlockHeightPx(block, printableWidthPx / colCount);
    const effectiveHeight = colCount > 1 ? Math.ceil(rawHeight / colCount) : rawHeight;

    // Honor `keepNext`: avoid stranding a heading/keepNext paragraph alone at the bottom of a page.
    let neededWithNext = effectiveHeight;
    if (block.type === 'paragraph' && block.keepNext === true && i + 1 < doc.body.length) {
      const nextBlock = doc.body[i + 1]!;
      if (nextBlock.type !== 'pageBreak' && nextBlock.type !== 'sectionBreak') {
        const nextRaw =
          measuredHeightsPx?.get(i + 1) ?? estimateBlockHeightPx(nextBlock, printableWidthPx / colCount);
        neededWithNext += colCount > 1 ? Math.ceil(nextRaw / colCount) : nextRaw;
      }
    }

    if (
      curPage.blockIndices.length > 0 &&
      (curPage.usedHeightPx + effectiveHeight > printableHeightPx ||
        (neededWithNext > effectiveHeight && curPage.usedHeightPx + neededWithNext > printableHeightPx))
    ) {
      curPage = openPage(sectionIdx);
    }

    curPage.blockIndices.push(i);
    curPage.usedHeightPx += effectiveHeight;
    const fnIds = collectFootnoteIdsInBlock(block);
    for (const id of fnIds) {
      if (!curPage.footnoteIds.includes(id)) curPage.footnoteIds.push(id);
    }

    if (block.type === 'paragraph' && block.sectionEndIndex !== undefined) {
      const nextSec = Math.min(sections.length - 1, block.sectionEndIndex + 1);
      if (nextSec !== sectionIdx && i + 1 < doc.body.length) {
        sectionIdx = nextSec;
        sectionPageCount = 0;
        curPage = openPage(sectionIdx);
      }
    }
  }

  const totalPages = Math.max(1, drafts.length);
  return drafts.map((d, idx) => {
    const pageNumber = idx + 1;
    const isEvenPage = pageNumber % 2 === 0;
    const section = sections[d.sectionIndex] ?? sections[0]!;
    const evalCtx = { page: pageNumber, pages: totalPages, title: doc.meta.title };
    const headerHf = pickHeaderFooterForPage(section, 'header', d.isFirstOfSection, isEvenPage);
    const footerHf = pickHeaderFooterForPage(section, 'footer', d.isFirstOfSection, isEvenPage);
    const headerText = renderHeaderFooterText(headerHf, evalCtx);
    const footerRaw = renderHeaderFooterText(footerHf, evalCtx);
    const footerText = footerRaw !== '' ? footerRaw : `Page ${String(pageNumber)} sur ${String(totalPages)}`;
    return {
      pageNumber,
      totalPages,
      sectionIndex: d.sectionIndex,
      pageSetup: d.pageSetup,
      blockIndices: d.blockIndices,
      headerText,
      footerText,
      footnoteIds: d.footnoteIds,
      isFirstOfSection: d.isFirstOfSection,
      isEvenPage,
    };
  });
}
