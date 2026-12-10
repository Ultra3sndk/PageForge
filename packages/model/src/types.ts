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

/** Vertical alignment of characters (OOXML w:vertAlign). */
export type VertAlign = 'baseline' | 'superscript' | 'subscript';

/** Inline break inside a run (OOXML w:br). */
export type RunBreak = 'line' | 'page' | 'column';

/** Relationship target captured from raw OOXML fragments for write-time rId remapping. */
export interface RawRelInfo {
  kind: 'hyperlink' | 'image' | 'oleObject' | 'diagram' | 'other';
  target: string;
  mediaId?: string;
  relType?: string;
  targetMode?: string;
}

/** A run of text with uniform character formatting. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Strikethrough (w:strike). */
  strike?: boolean;
  /** Double strikethrough (w:dstrike). */
  doubleStrike?: boolean;
  /** Run shading fill (w:shd @w:fill), hex without `#`. */
  shading?: string;
  /** All caps (w:caps). */
  caps?: boolean;
  /** Small caps (w:smallCaps). */
  smallCaps?: boolean;
  /** Superscript / subscript. */
  vertAlign?: VertAlign;
  /** Explicit tab character slot (emitted as w:tab, not as text). */
  tab?: boolean;
  /** Explicit break (emitted as w:br). */
  break?: RunBreak;
  /** Text-wrapping break clear side (OOXML w:br w:type="textWrapping" w:clear="left|right|all"). */
  breakClear?: 'left' | 'right' | 'all';
  /** Highlight color name or hex (e.g. `yellow`). */
  highlight?: string;
  font?: string;
  /** Font size in points. */
  sizePt?: number;
  /** sRGB hex without `#`, e.g. `000000`. */
  color?: string;
  /** Hyperlink target when this run is a link (URL or `#anchor`). */
  link?: string;
  /** Field code when this run is a field (PAGE, REF, MERGEFIELD…). */
  field?: FieldCode;
  /**
   * True when this run is part of a complex field's cached result
   * (between fldChar separate and end). Prevents write-time merge from
   * pulling following body text into the field.
   */
  fieldResult?: boolean;
  /** Footnote / endnote reference id. */
  noteRef?: { kind: 'footnote' | 'endnote'; id: string };
  /** Comment range marker. */
  commentRef?: { id: string; edge: 'start' | 'end' | 'ref' };
  /** Bookmark markers attached to this run. */
  bookmarkStart?: string[];
  bookmarkEnd?: string[];
  /** Revision marker overlay. */
  revisionId?: string;
  /** Raw OOXML for format change (w:rPrChange) round-trip. */
  rPrChangeXml?: string;
  /** Raw serialized w:rPr for lossless round-trip of typography attributes (rStyle, spacing, w, kern, lang, theme colors…). */
  rPrRawXml?: string;
  /** When set, this run carries a DrawingML object (text may be empty). */
  drawing?: ImageBlock | ShapeBlock | TextBoxBlock | ChartBlock;
  /** Raw OOXML fragment for fidelity (fldSimple, complex field piece, SDT, w:object, w:pict, w:sym, SmartArt…). */
  rawXml?: string;
  /** When true, `rawXml` is emitted as a paragraph child (e.g. w:sdt), not wrapped in w:r. */
  opaqueBlock?: boolean;
  /** Layout hint: w:lastRenderedPageBreak as first child of w:r. */
  lastRenderedPageBreak?: boolean;
  /** Relationship targets referenced inside `rawXml` (e.g. mc:AlternateContent, w:object, w:pict, SmartArt). */
  rawRels?: Record<string, RawRelInfo>;
}

/** Word-like field codes carried on runs or as dedicated blocks. */
export interface FieldCode {
  /** Instruction text, e.g. `PAGE`, `TOC \\o "1-3"`, `MERGEFIELD Name`. */
  instruction: string;
  /** Cached display result. */
  result?: string;
  /** Dirty when result must be refreshed. */
  dirty?: boolean;
  /** Serialized `w:r` elements from fldChar begin through fldChar separate (instrText fidelity). */
  prefixXml?: string;
  /** Serialized `w:r` element(s) for fldChar end. */
  suffixXml?: string;
}

/** List marker attached to a paragraph. */
export interface ListMarker {
  type: 'bullet' | 'number';
  /** Nesting level, 0-based. */
  level: number;
  /** Restart / continue hint for numbered lists. */
  start?: number;
  /** OOXML numId from numbering.xml. */
  numId?: string;
}

/** Indentation in twips (1/20 pt), Word's native unit. */
export interface Indent {
  left?: number;
  right?: number;
  firstLine?: number;
}

/** Custom paragraph tab stop (OOXML w:tabs / w:tab). */
export interface TabStop {
  /** Position from the left margin in twips (1440 twips = 2.54 cm). */
  posTwips: number;
  align: 'left' | 'center' | 'right' | 'decimal';
  leader?: 'none' | 'dot' | 'hyphen' | 'underscore';
}

/** Paragraph spacing. Line spacing is a multiple when `lineRule` is `auto`. */
export interface Spacing {
  before?: number;
  after?: number;
  line?: number;
  lineRule?: 'auto' | 'exact' | 'atLeast';
}

/** Text wrapping around floating drawings (DrawingML / wp:wrap*). */
export type WrapMode =
  | 'inline'
  | 'square'
  | 'tight'
  | 'through'
  | 'topAndBottom'
  | 'behind'
  | 'inFront';

/** Floating position relative to page / margin / paragraph. */
export interface DrawingPosition {
  /** Horizontal offset in EMUs (914400 EMU = 1 inch). */
  xEmu?: number;
  /** Vertical offset in EMUs. */
  yEmu?: number;
  relativeFromH?: 'page' | 'margin' | 'column' | 'character';
  relativeFromV?: 'page' | 'margin' | 'paragraph' | 'line';
}

/** Shared geometry for images, shapes and text boxes. */
export interface DrawingGeometry {
  /** Width in EMUs. */
  widthEmu: number;
  /** Height in EMUs. */
  heightEmu: number;
  wrap: WrapMode;
  position?: DrawingPosition;
  /** Distance from text in EMUs when wrapped. */
  distEmu?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Name shown in the Selection pane. */
  name?: string;
  /** Alt / decorative description. */
  description?: string;
}

/** Paragraph border visual preset (OOXML w:pBdr). */
export type ParagraphBorder = 'none' | 'bottom' | 'box' | 'left-accent';

/** Text case transformation mode. */
export type TextCaseKind = 'upper' | 'lower' | 'title' | 'sentence';

/** A paragraph block. */
export interface Paragraph {
  type: 'paragraph';
  styleId?: StyleId;
  align?: Align;
  indent?: Indent;
  /** Custom paragraph tab stops (OOXML w:tabs). */
  tabs?: TabStop[];
  spacing?: Spacing;
  /** Paragraph border preset (OOXML w:pBdr). */
  border?: ParagraphBorder;
  /** Paragraph background shading hex without `#` (OOXML w:shd). */
  shading?: string;
  list?: ListMarker;
  runs: Run[];
  /** Bookmark name starting at this paragraph (first bookmarkStart). */
  bookmark?: string;
  /** All bookmark names that start on this paragraph. */
  bookmarks?: string[];
  /** Caption label (Figure, Table…) when this paragraph is a caption. */
  caption?: { label: string; number?: number };
  /** Keep with next paragraph (w:keepNext). */
  keepNext?: boolean;
  /** Keep lines together (w:keepLines). */
  keepLines?: boolean;
  /** Widow/orphan control (w:widowControl); default true in Word. */
  widowControl?: boolean;
  /** Raw OOXML for paragraph property change (w:pPrChange) round-trip. */
  pPrChangeXml?: string;
  /** Serialized w:rPr under w:pPr (paragraph mark formatting / revisions). */
  pPrRPrXml?: string;
  /** Section whose w:sectPr is embedded in this paragraph's w:pPr. */
  sectionEndIndex?: number;
  /** Paragraph-mark revision (ins/del on pPr). */
  paragraphMarkRevision?: {
    kind: 'insert' | 'delete';
    author?: string;
    dateIso?: string;
    rawXml?: string;
  };
  /** Surrounding runs kept when a form field is promoted — prefer mixed runs instead. */
  formField?: FormFieldBlock;
  /** Raw OOXML body (children of w:p except w:pPr) for complex / multi-paragraph fields. */
  bodyXml?: string;
  /** Raw serialized w:pPr for lossless round-trip of exact pBdr, shd, spacing, tabs, framePr, autoSpaceDE, etc. */
  pPrRawXml?: string;
  /** Relationship targets captured from raw XML fragments (bodyXml / AlternateContent) for remapping on write. */
  rawRels?: Record<string, RawRelInfo>;
}

/** A table cell. */
export interface TableCell {
  blocks: Block[];
  /** Column span; default 1 (w:gridSpan). */
  colSpan?: number;
  /** Row span; default 1. */
  rowSpan?: number;
  /** Vertical merge (w:vMerge). */
  vMerge?: 'restart' | 'continue';
  /** Cell shading fill hex. */
  shading?: string;
  /** Preferred width in twips. */
  widthTwips?: number;
  /** Raw serialized w:tcPr for lossless round-trip (tcBorders, shd, vAlign, tcMar, noWrap, hideMark, pct width…). */
  tcPrRawXml?: string;
}

/** A table row. */
export interface TableRow {
  cells: TableCell[];
  /** Row height in twips. */
  heightTwips?: number;
  /** Repeat row as table header across page breaks (OOXML w:tblHeader). */
  isHeader?: boolean;
  /** Prevent row from splitting across page breaks (OOXML w:cantSplit). */
  cantSplit?: boolean;
  /** Raw serialized w:trPr for lossless round-trip (trHeight hRule, jc, gridAfter, wAfter, cnfStyle…). */
  trPrRawXml?: string;
}

/** Table border visual preset. */
export type TableBorderStyle = 'grid' | 'outer' | 'horizontal' | 'header' | 'none';

/** OOXML border stroke kind. */
export type TableBorderKind = 'single' | 'double' | 'dashed' | 'dotted';

/** Built-in Word-style visual table presets. */
export type TablePresetId = 'plain' | 'grid-light' | 'sapphire-header' | 'striped' | 'minimal';

/** A table block. */
export interface Table {
  type: 'table';
  rows: TableRow[];
  /** Optional caption id for cross-refs. */
  captionId?: string;
  /** Table style id. */
  styleId?: string;
  /** Visual border preset (OOXML w:tblBorders). */
  borderStyle?: TableBorderStyle;
  /** Custom border color hex without `#` (e.g. `1F2937`). */
  borderColor?: string;
  /** Border thickness in points (default 0.5 pt). */
  borderSizePt?: number;
  /** Border line style (`single`, `double`, `dashed`, `dotted`). */
  borderKind?: TableBorderKind;
  /** Preferred table width in twips. */
  widthTwips?: number;
  /** Column widths from tblGrid. */
  columnWidthsTwips?: number[];
  /** Raw serialized w:tblPr for lossless round-trip (tblpPr, tblBorders, tblCellMar, tblInd, jc, tblLook, tblLayout, shd…). */
  tblPrRawXml?: string;
  /** Raw serialized w:tblGrid for lossless round-trip. */
  tblGridRawXml?: string;
}

/** An inline or floating image reference (bytes live in `DocumentModel.media`). */
export interface ImageBlock {
  type: 'image';
  mediaId: string;
  widthPx?: number;
  heightPx?: number;
  alt?: string;
  geometry?: DrawingGeometry;
  /** Caption paragraph index or id. */
  captionId?: string;
  /** Raw serialized w:drawing for lossless round-trip (crops, borders, effects, exact anchor/wrapPolygon). */
  rawDrawingXml?: string;
  /** Relationships referenced inside rawDrawingXml. */
  rawRels?: Record<string, RawRelInfo>;
  /** Original paragraph w:pPr when promoted from a drawing-only paragraph (preserves centering, spacing…). */
  paragraphPPrRawXml?: string;
}

/** DrawingML auto-shape (rectangle, ellipse, line…). */
export interface ShapeBlock {
  type: 'shape';
  shapeType: 'rect' | 'ellipse' | 'line' | 'roundRect' | 'triangle';
  geometry: DrawingGeometry;
  fill?: string;
  stroke?: string;
  strokeWidthPt?: number;
  /** Optional text inside the shape. */
  text?: Paragraph[];
  /** Raw serialized w:drawing for lossless round-trip. */
  rawDrawingXml?: string;
  /** Relationships referenced inside rawDrawingXml. */
  rawRels?: Record<string, RawRelInfo>;
  /** Original paragraph w:pPr when promoted from a drawing-only paragraph. */
  paragraphPPrRawXml?: string;
}

/** Floating text box (wps:wsp / txbxContent). */
export interface TextBoxBlock {
  type: 'textBox';
  geometry: DrawingGeometry;
  blocks: Block[];
  fill?: string;
  stroke?: string;
  /** Raw serialized w:drawing shell for lossless round-trip. */
  rawDrawingXml?: string;
  /** Relationships referenced inside rawDrawingXml. */
  rawRels?: Record<string, RawRelInfo>;
  /** Original paragraph w:pPr when promoted from a drawing-only paragraph. */
  paragraphPPrRawXml?: string;
}

/** Explicit page break. */
export interface PageBreak {
  type: 'pageBreak';
}

/** Section break inside the body (page setup follows on the next Section). */
export interface SectionBreak {
  type: 'sectionBreak';
  /** Index into `DocumentModel.sections` for the section that ends here. */
  sectionIndex: number;
}

/** Table of contents (field-backed). */
export interface TocBlock {
  type: 'toc';
  /** Heading levels to include, inclusive. */
  maxLevel?: number;
  /** Last generated entries (auto-updated). */
  entries?: Array<{ text: string; level: number; page?: number; bookmark?: string }>;
  field?: FieldCode;
}

/** Index (XE fields + INDEX field). */
export interface IndexBlock {
  type: 'index';
  entries?: Array<{ term: string; page?: number; subTerm?: string }>;
  field?: FieldCode;
}

/** Cross-reference to a bookmark, heading, footnote or caption. */
export interface CrossRefBlock {
  type: 'crossRef';
  target: string;
  kind: 'bookmark' | 'heading' | 'footnote' | 'endnote' | 'caption';
  display: 'text' | 'page' | 'number' | 'aboveBelow';
  result?: string;
  field?: FieldCode;
}

/** Form field (legacy FORMTEXT / checkbox / dropdown). */
export interface FormFieldBlock {
  type: 'formField';
  name: string;
  kind: 'text' | 'checkbox' | 'dropdown';
  value?: string | boolean;
  options?: string[];
  enabled?: boolean;
}

/** Equation (OMML subset stored as linear MathML-ish / OMML XML). */
export interface EquationBlock {
  type: 'equation';
  /** Linear form, e.g. `a^2+b^2=c^2`. */
  linear: string;
  /** Optional OMML fragment for round-trip. */
  omml?: string;
}

/** Embedded chart (values only — rendered by UI / PDF). */
export interface ChartBlock {
  type: 'chart';
  title?: string;
  chartType: 'bar' | 'line' | 'pie' | 'area';
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  /** Opaque chart OOXML part (base64) for binary round-trip. */
  chartPartBase64?: string;
  /** Relationship / part path hint. */
  chartPartPath?: string;
  /** Raw serialized w:drawing for lossless round-trip. */
  rawDrawingXml?: string;
  /** Relationships referenced inside rawDrawingXml. */
  rawRels?: Record<string, RawRelInfo>;
  /** Original paragraph w:pPr when promoted from a drawing-only paragraph. */
  paragraphPPrRawXml?: string;
}

export type Block =
  | Paragraph
  | Table
  | ImageBlock
  | ShapeBlock
  | TextBoxBlock
  | PageBreak
  | SectionBreak
  | TocBlock
  | IndexBlock
  | CrossRefBlock
  | FormFieldBlock
  | EquationBlock
  | ChartBlock;

/** Header or footer content for a section. */
export interface HeaderFooter {
  blocks: Block[];
}

/** Page number format for a section. */
export interface PageNumbering {
  start?: number;
  format?: 'decimal' | 'upperRoman' | 'lowerRoman' | 'upperLetter' | 'lowerLetter';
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
  /** Resolved / done. */
  done?: boolean;
  /** Parent comment id for replies. */
  parentId?: string;
}

/** A tracked change (insert, delete or format). */
export interface Revision {
  id: string;
  kind: 'insert' | 'delete' | 'format';
  author: string;
  dateIso: string;
  blockIndex: number;
  text: string;
  /** Accepted or rejected clears from active list. */
  status?: 'pending' | 'accepted' | 'rejected';
  /** Raw OOXML fragment for format revisions (rPrChange / pPrChange). */
  rawXml?: string;
}

/** Column layout for a section. */
export interface ColumnLayout {
  count: number;
  spaceTwips?: number;
  equalWidth?: boolean;
  /** Per-column widths when unequal. */
  widthsTwips?: number[];
  separator?: boolean;
}

/** Page border. */
export interface PageBorder {
  style: 'single' | 'double' | 'dashed' | 'dotted' | 'none';
  color?: string;
  /** Width in eighths of a point. */
  size?: number;
  space?: number;
}

/** Watermark overlay. */
export interface Watermark {
  kind: 'text' | 'image';
  text?: string;
  mediaId?: string;
  font?: string;
  color?: string;
  opacity?: number;
  rotationDeg?: number;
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
    /** Header margin from w:pgMar @w:header. */
    header?: number;
    /** Footer margin from w:pgMar @w:footer. */
    footer?: number;
    gutter?: number;
  };
  columns?: ColumnLayout;
  pageBorders?: {
    top?: PageBorder;
    right?: PageBorder;
    bottom?: PageBorder;
    left?: PageBorder;
  };
  watermark?: Watermark;
  pageNumbering?: PageNumbering;
  /** w:docGrid @w:linePitch — document grid line spacing in twips. */
  docGridLinePitch?: number;
}

/** One section of the document. */
export interface Section {
  pageSetup: PageSetup;
  header?: HeaderFooter;
  footer?: HeaderFooter;
  /** First-page header/footer when titlePage is true. */
  headerFirst?: HeaderFooter;
  footerFirst?: HeaderFooter;
  /** Even-page header/footer when differentOddEven is true. */
  headerEven?: HeaderFooter;
  footerEven?: HeaderFooter;
  /** Different first page header/footer when set. */
  titlePage?: boolean;
  /** Different odd/even headers and footers. */
  differentOddEven?: boolean;
  /** Section break type (OOXML w:sectPr/w:type: nextPage, continuous, evenPage, oddPage, nextColumn). */
  sectionType?: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage' | 'nextColumn';
  /** Raw serialized w:sectPr (minus header/footer refs) for lossless round-trip. */
  sectPrRawXml?: string;
}

/** Binary media stored beside the body. */
export interface MediaItem {
  id: string;
  /** MIME type, e.g. `image/png`. */
  contentType: string;
  /** Base64 payload — keeps the model JSON-serialisable without Node Buffers. */
  dataBase64: string;
  /** Preferred file extension for OOXML packaging. */
  extension?: string;
  /** Source part path inside the package (dedup on import). */
  packagePath?: string;
}

/** Named style definition (paragraph, character or table). */
export interface StyleDefinition {
  id: StyleId;
  name: string;
  basedOn?: StyleId;
  /** Style kind; defaults to paragraph. */
  kind?: 'paragraph' | 'character' | 'table';
  /** Default run props for the style. */
  run?: Omit<Run, 'text' | 'drawing' | 'rawXml' | 'field' | 'noteRef' | 'commentRef' | 'revisionId' | 'link'>;
  align?: Align;
  spacing?: Spacing;
  indent?: Indent;
  /** Outline level for TOC (0 = body, 1–9 = headings). */
  outlineLevel?: number;
  keepNext?: boolean;
  keepLines?: boolean;
  widowControl?: boolean;
}

/** Document-level defaults from styles.xml `w:docDefaults`. */
export interface DocDefaults {
  run?: StyleDefinition['run'];
  spacing?: Spacing;
  align?: Align;
  indent?: Indent;
}

/** Numbering definition imported from numbering.xml. */
export interface NumberingLevel {
  ilvl: number;
  numFmt: 'bullet' | 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman' | string;
  lvlText?: string;
  start?: number;
}

export interface NumberingAbstract {
  abstractId: string;
  levels: NumberingLevel[];
}

export interface NumberingInstance {
  numId: string;
  abstractId: string;
}

/** Document properties. */
export interface DocumentMeta {
  title?: string;
  author?: string;
  createdIso?: string;
  modifiedIso?: string;
  subject?: string;
  keywords?: string;
  language?: string;
}

/** Mail-merge data source binding. */
export interface MailMerge {
  /** Field names used as MERGEFIELD targets. */
  fields: string[];
  /** Data rows. */
  records: Array<Record<string, string>>;
  /** Active record index (0-based). */
  activeRecord?: number;
}

/** Index / XE mark stored for INDEX generation. */
export interface IndexMark {
  id: string;
  term: string;
  subTerm?: string;
  blockIndex: number;
}

/** Current additive schema version of `DocumentModel`. */
export const DOCUMENT_SCHEMA_VERSION = 1;

/** Lightweight live counts for the status bar and statistics dialog. */
export interface DocumentStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  paragraphs: number;
  blocks: number;
  tables: number;
  images: number;
  footnotes: number;
  endnotes: number;
  comments: number;
  readingMinutes: number;
}

/**
 * Source of truth for a PageForge document.
 *
 * Unknown OOXML parts the I/O layer cannot regenerate may be attached as
 * opaque bags by `@pageforge/docx-io` outside this type; the model itself stays
 * pure application data.
 */
export interface DocumentModel {
  /** Additive model schema version (defaults to `DOCUMENT_SCHEMA_VERSION`). */
  schemaVersion?: number;
  meta: DocumentMeta;
  styles: StyleDefinition[];
  /** From styles.xml w:docDefaults (font size, default spacing / line). */
  docDefaults?: DocDefaults;
  body: Block[];
  sections: Section[];
  footnotes: Note[];
  endnotes: Note[];
  comments: Comment[];
  revisions: Revision[];
  media: MediaItem[];
  /** When true, show tracked changes in the editor. */
  trackChanges?: boolean;
  /** When true, auto-number headings hierarchically (`1.`, `1.1.`, `1.1.1.`). */
  autoNumberHeadings?: boolean;
  mailMerge?: MailMerge;
  indexMarks?: IndexMark[];
  /** Document protection / forms lock (informational). */
  formsProtected?: boolean;
  /** numbering.xml abstract definitions. */
  numberingAbstracts?: NumberingAbstract[];
  /** numbering.xml num instances. */
  numberingInstances?: NumberingInstance[];
  /** Raw special footnote elements (separator, continuationSeparator, continuationNotice) for round-trip. */
  footnotesSpecialXml?: string;
  /** Raw special endnote elements (separator, continuationSeparator, continuationNotice) for round-trip. */
  endnotesSpecialXml?: string;
  /** Opaque package parts preserved for round-trip (charts, themes, embedded fonts, diagrams, stylesWithEffects, customXml…). */
  opaqueParts?: Array<{
    path: string;
    dataBase64: string;
    contentType?: string;
    relType?: string;
    relScope?: 'root' | 'document';
    origRelId?: string;
  }>;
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
  {
    id: 'Caption',
    name: 'Caption',
    basedOn: 'Normal',
    outlineLevel: 0,
    run: { font: 'Calibri', sizePt: 9, italic: true },
  },
];

/** Converts pixels (96 dpi) to EMUs. */
export function pxToEmu(px: number): number {
  return Math.round(px * 9525);
}

/** Converts EMUs to pixels (96 dpi). */
export function emuToPx(emu: number): number {
  return Math.round(emu / 9525);
}

/** Default geometry for a 320×240 image. */
export function defaultImageGeometry(widthPx = 320, heightPx = 240): DrawingGeometry {
  return {
    widthEmu: pxToEmu(widthPx),
    heightEmu: pxToEmu(heightPx),
    wrap: 'inline',
  };
}
