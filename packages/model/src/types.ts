/**
 * Document model types.
 *
 * No DOM, no Node, no Date objects: plain data that can round-trip through
 * JSON for autosave and through OOXML for .docx without silent coercion.
 */

/** Horizontal alignment of a paragraph. */
export type Align = 'left' | 'center' | 'right' | 'justify';

/** Built-in or custom paragraph style identifier. */
export type StyleId = string;

/** A run of text with uniform character formatting. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: string;
  /** Font size in points. */
  sizePt?: number;
  /** sRGB hex without `#`, e.g. `000000`. */
  color?: string;
  /** Hyperlink target when this run is a link. */
  link?: string;
}

/** List marker attached to a paragraph. */
export interface ListMarker {
  type: 'bullet' | 'number';
  /** Nesting level, 0-based. */
  level: number;
  /** Restart / continue hint for numbered lists. */
  start?: number;
}

/** Indentation in twips (1/20 pt), Word's native unit. */
export interface Indent {
  left?: number;
  right?: number;
  firstLine?: number;
}

/** Paragraph spacing. Line spacing is a multiple when `lineRule` is `auto`. */
export interface Spacing {
  before?: number;
  after?: number;
  line?: number;
  lineRule?: 'auto' | 'exact' | 'atLeast';
}

/** A paragraph block. */
export interface Paragraph {
  type: 'paragraph';
  styleId?: StyleId;
  align?: Align;
  indent?: Indent;
  spacing?: Spacing;
  list?: ListMarker;
  runs: Run[];
}

/** A table cell. */
export interface TableCell {
  blocks: Block[];
  /** Column span; default 1. */
  colSpan?: number;
  /** Row span; default 1. */
  rowSpan?: number;
}

/** A table row. */
export interface TableRow {
  cells: TableCell[];
}

/** A table block. */
export interface Table {
  type: 'table';
  rows: TableRow[];
}

/** An inline or floating image reference (bytes live in `DocumentModel.media`). */
export interface ImageBlock {
  type: 'image';
  mediaId: string;
  widthPx?: number;
  heightPx?: number;
  alt?: string;
}

/** Explicit page break. */
export interface PageBreak {
  type: 'pageBreak';
}

/** Table of contents placeholder (fields resolved at render / export). */
export interface TocBlock {
  type: 'toc';
  /** Heading levels to include, inclusive. */
  maxLevel?: number;
}

export type Block = Paragraph | Table | ImageBlock | PageBreak | TocBlock;

/** Header or footer content for a section. */
export interface HeaderFooter {
  blocks: Block[];
}

/** A footnote or endnote. */
export interface Note {
  id: string;
  blocks: Block[];
}

/** A comment anchored to a range (block + run indices in the body). */
export interface Comment {
  id: string;
  author: string;
  /** ISO 8601 timestamp string — never a JS Date. */
  dateIso: string;
  blocks: Block[];
  /** Inclusive start in document order (block index). */
  startBlock: number;
  endBlock: number;
}

/** A tracked change (insert or delete). */
export interface Revision {
  id: string;
  kind: 'insert' | 'delete';
  author: string;
  dateIso: string;
  blockIndex: number;
  text: string;
}

/** Page setup for a section. */
export interface PageSetup {
  /** Paper width in twips (A4 default 11906). */
  widthTwips: number;
  /** Paper height in twips (A4 default 16838). */
  heightTwips: number;
  orientation: 'portrait' | 'landscape';
  margins: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
}

/** One section of the document. */
export interface Section {
  pageSetup: PageSetup;
  header?: HeaderFooter;
  footer?: HeaderFooter;
  /** Different first page header/footer when set. */
  titlePage?: boolean;
}

/** Binary media stored beside the body. */
export interface MediaItem {
  id: string;
  /** MIME type, e.g. `image/png`. */
  contentType: string;
  /** Base64 payload — keeps the model JSON-serialisable without Node Buffers. */
  dataBase64: string;
}

/** Named paragraph style definition. */
export interface StyleDefinition {
  id: StyleId;
  name: string;
  basedOn?: StyleId;
  /** Default run props for the style. */
  run?: Omit<Run, 'text'>;
  align?: Align;
  spacing?: Spacing;
  indent?: Indent;
  /** Outline level for TOC (0 = body, 1–9 = headings). */
  outlineLevel?: number;
}

/** Document properties. */
export interface DocumentMeta {
  title?: string;
  author?: string;
  createdIso?: string;
  modifiedIso?: string;
}

/**
 * Source of truth for a PageForge document.
 *
 * Unknown OOXML parts the I/O layer cannot regenerate may be attached as
 * opaque bags by `@pageforge/docx-io` outside this type; the model itself stays
 * pure application data.
 */
export interface DocumentModel {
  meta: DocumentMeta;
  styles: StyleDefinition[];
  body: Block[];
  sections: Section[];
  footnotes: Note[];
  comments: Comment[];
  revisions: Revision[];
  media: MediaItem[];
  /** When true, show tracked changes in the editor. */
  trackChanges?: boolean;
}

/** A4 portrait with 2.54 cm margins (1440 twips). */
export const DEFAULT_PAGE_SETUP: PageSetup = {
  widthTwips: 11906,
  heightTwips: 16838,
  orientation: 'portrait',
  margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
};

/** Built-in styles every new document starts with. */
export const BUILTIN_STYLES: StyleDefinition[] = [
  { id: 'Normal', name: 'Normal', outlineLevel: 0, run: { font: 'Calibri', sizePt: 11 } },
  {
    id: 'Heading1',
    name: 'Heading 1',
    basedOn: 'Normal',
    outlineLevel: 1,
    run: { font: 'Calibri', sizePt: 16, bold: true },
    spacing: { before: 240, after: 120 },
  },
  {
    id: 'Heading2',
    name: 'Heading 2',
    basedOn: 'Normal',
    outlineLevel: 2,
    run: { font: 'Calibri', sizePt: 13, bold: true },
    spacing: { before: 200, after: 100 },
  },
  {
    id: 'Heading3',
    name: 'Heading 3',
    basedOn: 'Normal',
    outlineLevel: 3,
    run: { font: 'Calibri', sizePt: 12, bold: true },
    spacing: { before: 160, after: 80 },
  },
];
