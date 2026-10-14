/**
 * Footnotes, endnotes, comments, and tracked changes — model helpers.
 */

import type { Comment, DocumentModel, Note, Revision } from './types.js';
import { emptyParagraph } from './document.js';

/** Adds a footnote and returns its id. */
export function addFootnote(
  doc: DocumentModel,
  text: string,
): { document: DocumentModel; id: string } {
  const id = `fn${String(doc.footnotes.length + 1)}`;
  const note: Note = {
    id,
    blocks: [{ type: 'paragraph', runs: [{ text }] }],
  };
  return { document: { ...doc, footnotes: [...doc.footnotes, note] }, id };
}

/** Adds an endnote. */
export function addEndnote(
  doc: DocumentModel,
  text: string,
): { document: DocumentModel; id: string } {
  const id = `en${String(doc.endnotes.length + 1)}`;
  const note: Note = {
    id,
    blocks: [{ type: 'paragraph', runs: [{ text }] }],
  };
  return { document: { ...doc, endnotes: [...doc.endnotes, note] }, id };
}

/** Adds a comment anchored to a block range. */
export function addComment(
  doc: DocumentModel,
  args: {
    author: string;
    text: string;
    startBlock: number;
    endBlock: number;
    parentId?: string;
  },
): { document: DocumentModel; id: string } {
  const id = `c${String(doc.comments.length + 1)}`;
  const comment: Comment = {
    id,
    author: args.author,
    dateIso: new Date().toISOString(),
    blocks: [{ type: 'paragraph', runs: [{ text: args.text }] }],
    startBlock: args.startBlock,
    endBlock: args.endBlock,
    parentId: args.parentId,
  };
  return { document: { ...doc, comments: [...doc.comments, comment] }, id };
}

/** Marks a comment as done. */
export function resolveComment(doc: DocumentModel, id: string): DocumentModel {
  return {
    ...doc,
    comments: doc.comments.map((c) => (c.id === id ? { ...c, done: true } : c)),
  };
}

/** Deletes a comment. */
export function deleteComment(doc: DocumentModel, id: string): DocumentModel {
  return { ...doc, comments: doc.comments.filter((c) => c.id !== id && c.parentId !== id) };
}

/** Records an insert/delete/format revision (track changes). */
export function addRevision(
  doc: DocumentModel,
  args: {
    kind: 'insert' | 'delete' | 'format';
    author: string;
    blockIndex: number;
    text: string;
  },
): DocumentModel {
  const revision: Revision = {
    id: `r${String(doc.revisions.length + 1)}`,
    kind: args.kind,
    author: args.author,
    dateIso: new Date().toISOString(),
    blockIndex: args.blockIndex,
    text: args.text,
    status: 'pending',
  };
  return {
    ...doc,
    trackChanges: true,
    revisions: [...doc.revisions, revision],
  };
}

/** Accepts a pending revision (applies insert / drops delete text tracking). */
export function acceptRevision(doc: DocumentModel, id: string): DocumentModel {
  const rev = doc.revisions.find((r) => r.id === id);
  if (rev === undefined || rev.status === 'accepted') return doc;
  let body = doc.body;
  if (rev.kind === 'delete') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph') {
      const text = block.runs.map((r) => r.text).join('').replace(rev.text, '');
      const next = [...body];
      next[rev.blockIndex] = { ...block, runs: [{ ...(block.runs[0] ?? {}), text }] };
      body = next;
    }
  } else if (rev.kind === 'insert') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph' && !block.runs.some((r) => r.text.includes(rev.text))) {
      const next = [...body];
      const runs = [...block.runs];
      const last = runs[runs.length - 1];
      if (last !== undefined) runs[runs.length - 1] = { ...last, text: last.text + rev.text };
      else runs.push({ text: rev.text });
      next[rev.blockIndex] = { ...block, runs };
      body = next;
    }
  }
  return {
    ...doc,
    body,
    revisions: doc.revisions.map((r) =>
      r.id === id ? { ...r, status: 'accepted' as const } : r,
    ),
  };
}

/** Rejects a pending revision (undoes insert / restores delete). */
export function rejectRevision(doc: DocumentModel, id: string): DocumentModel {
  const rev = doc.revisions.find((r) => r.id === id);
  if (rev === undefined || rev.status === 'rejected') return doc;
  let body = doc.body;
  if (rev.kind === 'insert') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph') {
      const text = block.runs.map((r) => r.text).join('').replace(rev.text, '');
      const next = [...body];
      next[rev.blockIndex] = { ...block, runs: [{ ...(block.runs[0] ?? {}), text }] };
      body = next;
    }
  } else if (rev.kind === 'delete') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph') {
      const next = [...body];
      const last = block.runs[block.runs.length - 1] ?? { text: '' };
      next[rev.blockIndex] = {
        ...block,
        runs: [...block.runs.slice(0, -1), { ...last, text: last.text + rev.text }],
      };
      body = next;
    }
  }
  return {
    ...doc,
    body,
    revisions: doc.revisions.map((r) =>
      r.id === id ? { ...r, status: 'rejected' as const } : r,
    ),
  };
}

/** Accepts all pending revisions. */
export function acceptAllRevisions(doc: DocumentModel): DocumentModel {
  return doc.revisions
    .filter((r) => r.status !== 'accepted' && r.status !== 'rejected')
    .reduce((d, r) => acceptRevision(d, r.id), doc);
}

/** Rejects all pending revisions. */
export function rejectAllRevisions(doc: DocumentModel): DocumentModel {
  return doc.revisions
    .filter((r) => r.status !== 'accepted' && r.status !== 'rejected')
    .reduce((d, r) => rejectRevision(d, r.id), doc);
}

/** Ensures headers/footers exist on the first section (default + first + even). */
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
          blocks: [
            {
              type: 'paragraph',
              align: 'center',
              runs: [{ text: '', field: { instruction: 'PAGE', result: '1' } }],
            },
          ],
        },
        headerFirst: section.headerFirst ?? section.header ?? { blocks: [emptyParagraph()] },
        footerFirst: section.footerFirst ?? {
          blocks: [{ type: 'paragraph', align: 'center', runs: [{ text: '' }] }],
        },
        headerEven: section.headerEven ?? section.header ?? { blocks: [emptyParagraph()] },
        footerEven: section.footerEven ?? section.footer,
        titlePage: section.titlePage ?? false,
        differentOddEven: section.differentOddEven ?? false,
      },
    ],
  };
}

/** Configures rich header/footer modes on a section. */
export function setHeaderFooterModes(
  doc: DocumentModel,
  sectionIndex: number,
  modes: { titlePage?: boolean; differentOddEven?: boolean },
): DocumentModel {
  const section = doc.sections[sectionIndex];
  if (section === undefined) return doc;
  const sections = [...doc.sections];
  sections[sectionIndex] = {
    ...section,
    titlePage: modes.titlePage ?? section.titlePage,
    differentOddEven: modes.differentOddEven ?? section.differentOddEven,
  };
  return { ...doc, sections };
}
