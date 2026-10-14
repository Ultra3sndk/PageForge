export type {
  Align,
  Block,
  Comment,
  DocumentMeta,
  DocumentModel,
  HeaderFooter,
  ImageBlock,
  Indent,
  ListMarker,
  MediaItem,
  Note,
  PageBreak,
  PageSetup,
  Paragraph,
  Revision,
  Run,
  Section,
  Spacing,
  StyleDefinition,
  StyleId,
  Table,
  TableCell,
  TableRow,
  TocBlock,
} from './types.js';

export { BUILTIN_STYLES, DEFAULT_PAGE_SETUP } from './types.js';

export {
  cloneDocument,
  createEmptyDocument,
  documentFromPlainText,
  documentPlainText,
  emptyParagraph,
  formatParagraphRuns,
  insertBlock,
  removeBlock,
  setBody,
  setParagraphAlign,
  setParagraphRuns,
  setParagraphStyle,
} from './document.js';

export type { HistoryState } from './history.js';
export { canRedo, canUndo, createHistory, pushHistory, redo, undo } from './history.js';

export type { TextMatch } from './search.js';
export { findInDocument, replaceAllInDocument } from './search.js';

export { addComment, addFootnote, addRevision, ensureHeaderFooter } from './annotations.js';
