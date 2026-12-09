/**
 * Word-style anchored comments margin rail displayed alongside the document page.
 */

import { deleteComment, resolveComment, type Comment, type DocumentModel } from '@pageforge/model';
import type { ReactElement } from 'react';

export interface CommentMarginProps {
  document: DocumentModel;
  activeCommentId: string | null;
  onSelectComment: (commentId: string, blockIndex: number) => void;
  onChange: (doc: DocumentModel) => void;
}

function commentBodyText(comment: Comment): string {
  return comment.blocks
    .filter((b) => b.type === 'paragraph')
    .map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : ''))
    .join(' ');
}

/** Extracts the anchored text excerpt between `commentRef` start and end markers. */
export function extractCommentExcerpt(doc: DocumentModel, commentId: string): string {
  const parts: string[] = [];
  let inside = false;
  for (const block of doc.body) {
    if (block.type !== 'paragraph') continue;
    for (const run of block.runs) {
      if (run.commentRef?.id === commentId) {
        if (run.commentRef.edge === 'start') inside = true;
        else if (run.commentRef.edge === 'end') inside = false;
        continue;
      }
      if (inside && run.text.length > 0) parts.push(run.text);
    }
  }
  const joined = parts.join('').trim();
  return joined.length > 48 ? `${joined.slice(0, 47)}…` : joined;
}

export function CommentMargin(props: CommentMarginProps): ReactElement | null {
  const { document: doc, activeCommentId, onSelectComment, onChange } = props;
  if (doc.comments.length === 0) return null;

  return (
    <aside className="pf-comment-margin" aria-label="Commentaires en marge">
      <div className="pf-comment-margin-head">
        <span>{`Commentaires (${String(doc.comments.length)})`}</span>
      </div>
      <ul className="pf-comment-cards">
        {doc.comments.map((comment) => {
          const excerpt = extractCommentExcerpt(doc, comment.id);
          const isActive = activeCommentId === comment.id;
          return (
            <li
              key={comment.id}
              data-comment-card={comment.id}
              className={`pf-comment-card${isActive ? ' active' : ''}${comment.done === true ? ' done' : ''}`}
              onClick={() => onSelectComment(comment.id, comment.startBlock)}
            >
              <div className="pf-comment-card-meta">
                <strong>{comment.author}</strong>
                <span>{comment.dateIso.slice(0, 10)}</span>
              </div>
              {excerpt !== '' ? (
                <blockquote className="pf-comment-excerpt">{`« ${excerpt} »`}</blockquote>
              ) : null}
              <p className="pf-comment-body">{commentBodyText(comment)}</p>
              <div className="pf-comment-card-actions">
                {comment.done !== true ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(resolveComment(doc, comment.id));
                    }}
                  >
                    Résoudre
                  </button>
                ) : (
                  <span className="pf-comment-resolved">Résolu</span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(deleteComment(doc, comment.id));
                  }}
                >
                  Supprimer
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
