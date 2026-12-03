/**
 * Footnotes, endnotes, comments, and tracked changes — model helpers.
 */

import { emptyParagraph, spliceParagraphText } from './document.js';
import type { Block, Comment, DocumentModel, Note, Paragraph, Revision } from './types.js';

/** Allocates a collision-free id (`prefix` + `max(existing numeric suffix) + 1`). */
function nextUniqueId(prefix: string, existingIds: readonly string[]): string {
  const used = new Set(existingIds);
  let maxNum = 0;
  for (const raw of existingIds) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length > 0) {
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`${prefix}${String(candidate)}`)) candidate += 1;
  return `${prefix}${String(candidate)}`;
}

/** Adds a footnote, optionally anchoring its reference run on `anchorBlockIndex`. */
export function addFootnote(
  doc: DocumentModel,
  text: string,
  anchorBlockIndex?: number,
): { document: DocumentModel; id: string } {
  const id = nextUniqueId(
    'fn',
    doc.footnotes.map((n) => n.id),
  );
  const note: Note = {
    id,
    blocks: [{ type: 'paragraph', runs: [{ text }] }],
  };
  let body = doc.body;
  if (anchorBlockIndex !== undefined) {
    const target = doc.body[anchorBlockIndex];
    if (target?.type === 'paragraph') {
      const nextBody = [...doc.body];
      nextBody[anchorBlockIndex] = {
        ...target,
        runs: [...target.runs, { text: '', noteRef: { kind: 'footnote', id } }],
        bodyXml: undefined,
        rawRels: undefined,
      };
      body = nextBody;
    }
  }
  return { document: { ...doc, body, footnotes: [...doc.footnotes, note] }, id };
}

/** Adds an endnote, optionally anchoring its reference run on `anchorBlockIndex`. */
export function addEndnote(
  doc: DocumentModel,
  text: string,
  anchorBlockIndex?: number,
): { document: DocumentModel; id: string } {
  const id = nextUniqueId(
    'en',
    doc.endnotes.map((n) => n.id),
  );
  const note: Note = {
    id,
    blocks: [{ type: 'paragraph', runs: [{ text }] }],
  };
  let body = doc.body;
  if (anchorBlockIndex !== undefined) {
    const target = doc.body[anchorBlockIndex];
    if (target?.type === 'paragraph') {
      const nextBody = [...doc.body];
      nextBody[anchorBlockIndex] = {
        ...target,
        runs: [...target.runs, { text: '', noteRef: { kind: 'endnote', id } }],
        bodyXml: undefined,
        rawRels: undefined,
      };
      body = nextBody;
    }
  }
  return { document: { ...doc, body, endnotes: [...doc.endnotes, note] }, id };
}

/** Adds a comment anchored to a block range (and attaches commentRef markers when paragraph). */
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
  const id = nextUniqueId(
    'c',
    doc.comments.map((c) => c.id),
  );
  const comment: Comment = {
    id,
    author: args.author,
    dateIso: new Date().toISOString(),
    blocks: [{ type: 'paragraph', runs: [{ text: args.text }] }],
    startBlock: args.startBlock,
    endBlock: args.endBlock,
    parentId: args.parentId,
  };

  let body = doc.body;
  const startIdx = Math.max(0, Math.min(args.startBlock, doc.body.length - 1));
  const endIdx = Math.max(startIdx, Math.min(args.endBlock, doc.body.length - 1));
  const startPara = doc.body[startIdx];
  const endPara = doc.body[endIdx];
  if (startPara?.type === 'paragraph' && endPara?.type === 'paragraph') {
    const nextBody = [...doc.body];
    if (startIdx === endIdx) {
      nextBody[startIdx] = {
        ...startPara,
        runs: [
          { text: '', commentRef: { id, edge: 'start' } },
          ...startPara.runs,
          { text: '', commentRef: { id, edge: 'end' } },
          { text: '', commentRef: { id, edge: 'ref' } },
        ],
        bodyXml: undefined,
        rawRels: undefined,
      };
    } else {
      nextBody[startIdx] = {
        ...startPara,
        runs: [{ text: '', commentRef: { id, edge: 'start' } }, ...startPara.runs],
        bodyXml: undefined,
        rawRels: undefined,
      };
      nextBody[endIdx] = {
        ...endPara,
        runs: [
          ...endPara.runs,
          { text: '', commentRef: { id, edge: 'end' } },
          { text: '', commentRef: { id, edge: 'ref' } },
        ],
        bodyXml: undefined,
        rawRels: undefined,
      };
    }
    body = nextBody;
  }

  return { document: { ...doc, body, comments: [...doc.comments, comment] }, id };
}

/** Marks a comment as done. */
export function resolveComment(doc: DocumentModel, id: string): DocumentModel {
  return {
    ...doc,
    comments: doc.comments.map((c) => (c.id === id ? { ...c, done: true } : c)),
  };
}

/** Deletes a comment, all descendant replies, and their body commentRef anchors. */
export function deleteComment(doc: DocumentModel, id: string): DocumentModel {
  const removed = new Set<string>([id]);
  let growing = true;
  while (growing) {
    growing = false;
    for (const c of doc.comments) {
      if (c.parentId !== undefined && removed.has(c.parentId) && !removed.has(c.id)) {
        removed.add(c.id);
        growing = true;
      }
    }
  }

  const body = doc.body.map((block): Block => {
    if (block.type !== 'paragraph') return block;
    if (!block.runs.some((r) => r.commentRef !== undefined && removed.has(r.commentRef.id))) {
      return block;
    }
    const runs = block.runs.filter(
      (r) => !(r.commentRef !== undefined && removed.has(r.commentRef.id)),
    );
    return {
      ...block,
      runs: runs.length > 0 ? runs : [{ text: '' }],
      bodyXml: undefined,
      rawRels: undefined,
    };
  });

  return {
    ...doc,
    body,
    comments: doc.comments.filter((c) => !removed.has(c.id)),
  };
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
  const id = nextUniqueId(
    'r',
    doc.revisions.map((r) => r.id),
  );
  const revision: Revision = {
    id,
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

function findRevisionParagraphIndices(body: readonly Block[], id: string): number[] {
  const indices: number[] = [];
  body.forEach((b, idx) => {
    if (b.type === 'paragraph' && b.runs.some((r) => r.revisionId === id)) {
      indices.push(idx);
    }
  });
  return indices;
}

function stripRevisionRuns(paragraph: Paragraph, id: string, removeRuns: boolean): Paragraph {
  const runs = removeRuns
    ? paragraph.runs.filter((r) => r.revisionId !== id)
    : paragraph.runs.map((r) =>
        r.revisionId === id ? { ...r, revisionId: undefined } : r,
      );
  return {
    ...paragraph,
    runs: runs.length > 0 ? runs : [{ text: '' }],
    bodyXml: undefined,
    rawRels: undefined,
  };
}

/** Accepts a pending revision (applies insert / drops deleted runs or text). */
export function acceptRevision(doc: DocumentModel, id: string): DocumentModel {
  const rev = doc.revisions.find((r) => r.id === id);
  if (rev === undefined || rev.status === 'accepted' || rev.status === 'rejected') return doc;
  let body = doc.body;
  const taggedIndices = findRevisionParagraphIndices(body, id);

  if (taggedIndices.length > 0) {
    const next = [...body];
    for (const idx of taggedIndices) {
      const block = next[idx];
      if (block?.type !== 'paragraph') continue;
      next[idx] = stripRevisionRuns(block, id, rev.kind === 'delete');
    }
    body = next;
  } else if (rev.kind === 'delete') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph' && rev.text.length > 0) {
      const full = block.runs.map((r) => r.text).join('');
      const at = full.indexOf(rev.text);
      if (at >= 0) {
        const next = [...body];
        next[rev.blockIndex] = spliceParagraphText(block, at, at + rev.text.length, '');
        body = next;
      }
    }
  } else if (rev.kind === 'insert') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph' && rev.text.length > 0) {
      const full = block.runs.map((r) => r.text).join('');
      if (!full.includes(rev.text)) {
        const next = [...body];
        next[rev.blockIndex] = spliceParagraphText(block, full.length, full.length, rev.text);
        body = next;
      }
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
  if (rev === undefined || rev.status === 'rejected' || rev.status === 'accepted') return doc;
  let body = doc.body;
  const taggedIndices = findRevisionParagraphIndices(body, id);

  if (taggedIndices.length > 0) {
    const next = [...body];
    for (const idx of taggedIndices) {
      const block = next[idx];
      if (block?.type !== 'paragraph') continue;
      next[idx] = stripRevisionRuns(block, id, rev.kind === 'insert');
    }
    body = next;
  } else if (rev.kind === 'insert') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph' && rev.text.length > 0) {
      const full = block.runs.map((r) => r.text).join('');
      const at = full.indexOf(rev.text);
      if (at >= 0) {
        const next = [...body];
        next[rev.blockIndex] = spliceParagraphText(block, at, at + rev.text.length, '');
        body = next;
      }
    }
  } else if (rev.kind === 'delete') {
    const block = body[rev.blockIndex];
    if (block?.type === 'paragraph' && rev.text.length > 0) {
      const full = block.runs.map((r) => r.text).join('');
      if (!full.includes(rev.text)) {
        const next = [...body];
        next[rev.blockIndex] = spliceParagraphText(block, full.length, full.length, rev.text);
        body = next;
      }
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

/** Ensures headers/footers exist on the given section (default 0) without dropping other sections. */
export function ensureHeaderFooter(doc: DocumentModel, sectionIndex = 0): DocumentModel {
  const section = doc.sections[sectionIndex];
  if (section === undefined) return doc;
  const sections = [...doc.sections];
  sections[sectionIndex] = {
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
  };
  return { ...doc, sections };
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
