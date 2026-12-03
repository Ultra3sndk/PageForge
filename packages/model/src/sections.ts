/**
 * Sections, columns, orientation, watermark and page borders.
 */

import { clone } from './clone.js';
import { emptyParagraph, insertBlock } from './document.js';
import {
  DEFAULT_PAGE_SETUP,
  type ColumnLayout,
  type DocumentModel,
  type PageBorder,
  type PageSetup,
  type Watermark,
} from './types.js';

/** Appends a new section with optional page setup and a section break in the body. */
export function addSection(
  doc: DocumentModel,
  setup?: Partial<PageSetup>,
): DocumentModel {
  const pageSetup: PageSetup = {
    ...clone(DEFAULT_PAGE_SETUP),
    ...setup,
    margins: { ...DEFAULT_PAGE_SETUP.margins, ...setup?.margins },
  };
  const sections = [...doc.sections, { pageSetup }];
  const withBreak = insertBlock(doc, doc.body.length, {
    type: 'sectionBreak',
    sectionIndex: Math.max(0, doc.sections.length - 1),
  });
  return {
    ...withBreak,
    sections,
    body: [...withBreak.body, emptyParagraph()],
  };
}

/** Updates page setup for a section (orientation, margins, paper). */
export function setSectionPageSetup(
  doc: DocumentModel,
  sectionIndex: number,
  patch: Partial<PageSetup>,
): DocumentModel {
  const section = doc.sections[sectionIndex];
  if (section === undefined) return doc;
  const sections = [...doc.sections];
  sections[sectionIndex] = {
    ...section,
    pageSetup: {
      ...section.pageSetup,
      ...patch,
      margins: { ...section.pageSetup.margins, ...patch.margins },
    },
  };
  return { ...doc, sections };
}

/** Sets multi-column layout. */
export function setColumns(
  doc: DocumentModel,
  sectionIndex: number,
  columns: ColumnLayout,
): DocumentModel {
  return setSectionPageSetup(doc, sectionIndex, { columns });
}

/** Sets page borders. */
export function setPageBorders(
  doc: DocumentModel,
  sectionIndex: number,
  borders: NonNullable<PageSetup['pageBorders']>,
): DocumentModel {
  return setSectionPageSetup(doc, sectionIndex, { pageBorders: borders });
}

/** Convenience: uniform single border. */
export function setUniformPageBorder(
  doc: DocumentModel,
  sectionIndex: number,
  border: PageBorder,
): DocumentModel {
  return setPageBorders(doc, sectionIndex, {
    top: border,
    right: border,
    bottom: border,
    left: border,
  });
}

/** Sets or clears a watermark. */
export function setWatermark(
  doc: DocumentModel,
  sectionIndex: number,
  watermark: Watermark | undefined,
): DocumentModel {
  return setSectionPageSetup(doc, sectionIndex, { watermark });
}

/** Toggles landscape orientation, swapping width/height when needed. */
export function setOrientation(
  doc: DocumentModel,
  sectionIndex: number,
  orientation: 'portrait' | 'landscape',
): DocumentModel {
  const section = doc.sections[sectionIndex];
  if (section === undefined) return doc;
  let { widthTwips, heightTwips } = section.pageSetup;
  const current = section.pageSetup.orientation;
  if (current !== orientation) {
    const tmp = widthTwips;
    widthTwips = heightTwips;
    heightTwips = tmp;
  }
  return setSectionPageSetup(doc, sectionIndex, { orientation, widthTwips, heightTwips });
}

/** Sets page numbering start / format. */
export function setPageNumbering(
  doc: DocumentModel,
  sectionIndex: number,
  numbering: NonNullable<PageSetup['pageNumbering']>,
): DocumentModel {
  return setSectionPageSetup(doc, sectionIndex, { pageNumbering: numbering });
}
