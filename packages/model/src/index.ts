export type {
  Align,
  Block,
  ChartBlock,
  ColumnLayout,
  Comment,
  CrossRefBlock,
  DocDefaults,
  DocumentMeta,
  DocumentModel,
  DocumentStats,
  DrawingGeometry,
  DrawingPosition,
  EquationBlock,
  FieldCode,
  FormFieldBlock,
  HeaderFooter,
  ImageBlock,
  Indent,
  IndexBlock,
  IndexMark,
  ListMarker,
  MailMerge,
  MediaItem,
  Note,
  NumberingAbstract,
  NumberingInstance,
  NumberingLevel,
  PageBorder,
  PageBreak,
  PageNumbering,
  PageSetup,
  Paragraph,
  ParagraphBorder,
  RawRelInfo,
  Revision,
  Run,
  Section,
  SectionBreak,
  ShapeBlock,
  Spacing,
  StyleDefinition,
  StyleId,
  TabStop,
  Table,
  TableBorderKind,
  TableBorderStyle,
  TableCell,
  TablePresetId,
  TableRow,
  TextBoxBlock,
  TextCaseKind,
  TocBlock,
  Watermark,
  WrapMode,
} from './types.js';

export {
  BUILTIN_STYLES,
  DEFAULT_PAGE_SETUP,
  DOCUMENT_SCHEMA_VERSION,
  defaultImageGeometry,
  emuToPx,
  pxToEmu,
} from './types.js';

export {
  addTableColumn,
  addTableRow,
  applyTablePreset,
  blockPlainText,
  cloneDocument,
  createEmptyDocument,
  documentFromPlainText,
  documentPlainText,
  documentStats,
  emptyParagraph,
  formatParagraphRange,
  formatParagraphRuns,
  insertBlock,
  insertHeaderFooterField,
  mergeTableCellsRight,
  removeBlock,
  removeTableColumn,
  removeTableRow,
  setBody,
  setParagraphAlign,
  setParagraphRuns,
  setParagraphStyle,
  setTableCellShading,
  sortTableByColumn,
  spliceParagraphText,
  splitTableCell,
  toggleTableRowFlag,
  transformTextCase,
  updateFootnoteText,
  updateHeaderFooterText,
  updateParagraphTextPreservingRuns,
  updateTableCellText,
  upsertMedia,
} from './document.js';

export type { DocumentTemplateId, DocumentTemplateInfo } from './templates.js';
export { createDocumentFromTemplate, DOCUMENT_TEMPLATES } from './templates.js';

export type { DocumentTheme, DocumentThemeId } from './styles.js';
export {
  applyDocumentTheme,
  deleteStyle,
  DOCUMENT_THEMES,
  resolveStyleChain,
  upsertStyle,
} from './styles.js';

export type { PageSlice } from './pagination.js';
export {
  paginateDocument,
  pickHeaderFooterForPage,
  renderHeaderFooterText,
} from './pagination.js';

export type { HistoryState } from './history.js';
export { canRedo, canUndo, createHistory, pushHistory, redo, undo } from './history.js';

export type { TextMatch } from './search.js';
export { findInDocument, replaceAllInDocument, replaceMatchInDocument } from './search.js';

export {
  acceptAllRevisions,
  acceptRevision,
  addComment,
  addEndnote,
  addFootnote,
  addRevision,
  deleteComment,
  ensureHeaderFooter,
  rejectAllRevisions,
  rejectRevision,
  resolveComment,
  setHeaderFooterModes,
} from './annotations.js';

export {
  TINY_PNG_BASE64,
  insertImage,
  insertShape,
  insertTextBox,
  resizeDrawing,
  setDrawingWrap,
} from './drawing.js';

export {
  addIndexMark,
  collectHeadings,
  computeHeadingNumbers,
  insertCaption,
  insertCrossRef,
  insertIndex,
  insertToc,
  outlineTree,
  resolveCrossRef,
  resolveOutlineLevel,
  updateAllFields,
  updateCrossRefs,
  updateIndex,
  updateTableOfContents,
} from './outline.js';

export type { CompareResult } from './compare.js';
export { compareDocuments } from './compare.js';

export { linearToOmml, ommlToMathMl } from './omml.js';

export {
  evaluateDynamicFields,
  evaluateIfField,
  evaluateSimpleField,
  evaluateStyleRef,
  evaluateTableFormula,
  insertChart,
  insertEquation,
  insertFormField,
  insertMergeField,
  mergeActiveRecord,
  mergeAllRecords,
  refreshPageFields,
  setFormFieldValue,
  setMailMerge,
  updateChart,
} from './fields.js';

export {
  addSection,
  setColumns,
  setOrientation,
  setPageBorders,
  setPageNumbering,
  setSectionPageSetup,
  setUniformPageBorder,
  setWatermark,
} from './sections.js';
