/**
 * Footnotes, comments, and tracked changes — model helpers.
 */

import type { Comment, DocumentModel, Note, Revision } from './types.js';
import { emptyParagraph } from './document.js';

/** Adds a footnote and returns its id. */
export function addFootnote(doc: DocumentModel, text: string): { document: DocumentModel; id: string } {
  const id = `fn${String(doc.footnotes.length + 1)}`;
  const note: Note = {
    id,
    blocks: [{ type: 'paragraph', runs: [{ text }] }],
  };
  return { document: { ...doc, footnotes: [...doc.footnotes, note] }, id };
}

/** Adds a comment anchored to a block range. */
export function addComment(
  doc: DocumentModel,
  args: { author: string; text: string; startBlock: number; endBlock: number },
): { document: DocumentModel; id: string } {
  const id = `c${String(doc.comments.length + 1)}`;
  const comment: Comment = {
    id,
    author: args.author,
    dateIso: new Date().toISOString(),
    blocks: [{ type: 'paragraph', runs: [{ text: args.text }] }],
    startBlock: args.startBlock,
    endBlock: args.endBlock,
  };
  return { document: { ...doc, comments: [...doc.comments, comment] }, id };
}

/** Records an insert/delete revision (track changes). */
export function addRevision(
  doc: DocumentModel,
  args: { kind: 'insert' | 'delete'; author: string; blockIndex: number; text: string },
): DocumentModel {
  const revision: Revision = {
    id: `r${String(doc.revisions.length + 1)}`,
    kind: args.kind,
    author: args.author,
    dateIso: new Date().toISOString(),
    blockIndex: args.blockIndex,
    text: args.text,
  };
  return {
    ...doc,
    trackChanges: true,
    revisions: [...doc.revisions, revision],
  };
}

/** Ensures headers/footers exist on the first section. */
export function ensureHeaderFooter(doc: DocumentModel): DocumentModel {
  const section = doc.sections[0];
  if (section === undefined) return doc;
  return {
    ...doc,
    sections: [
      {
        ...section,
        header: section.header ?? { blocks: [emptyParagraph()] },
        footer: section.footer ?? {
          blocks: [{ type: 'paragraph', align: 'center', runs: [{ text: 'Page ' }] }],
        },
      },
    ],
  };
}
