/**
 * Side panel: comments, footnotes/endnotes, tracked changes.
 */

import {
  acceptAllRevisions,
  acceptRevision,
  addComment,
  addEndnote,
  addFootnote,
  deleteComment,
  rejectAllRevisions,
  rejectRevision,
  resolveComment,
  type DocumentModel,
} from '@pageforge/model';
import { createElement, type ReactElement } from 'react';

import type { PromptRequest } from './PromptDialog.js';

export interface ReviewsPanelProps {
  document: DocumentModel;
  onChange: (doc: DocumentModel) => void;
  selectedBlock: number;
  onRequestPrompt: (request: PromptRequest) => void;
  /** Optional anchored comment handler (anchors to current ProseMirror word selection). */
  onAddAnchoredComment?: (text: string) => void;
  onClose?: () => void;
}

export function ReviewsPanel(props: ReviewsPanelProps): ReactElement {
  const {
    document: doc,
    onChange,
    selectedBlock,
    onRequestPrompt,
    onAddAnchoredComment,
    onClose,
  } = props;

  const addFn = () => {
    onRequestPrompt({
      title: 'Note de bas de page',
      placeholder: 'Texte de la note…',
      onSubmit: (text) => onChange(addFootnote(doc, text, selectedBlock).document),
    });
  };
  const addEn = () => {
    onRequestPrompt({
      title: 'Note de fin',
      placeholder: 'Texte de la note de fin…',
      onSubmit: (text) => onChange(addEndnote(doc, text, selectedBlock).document),
    });
  };
  const addCm = () => {
    onRequestPrompt({
      title: 'Commentaire',
      placeholder: 'Votre commentaire…',
      onSubmit: (text) => {
        if (onAddAnchoredComment !== undefined) {
          onAddAnchoredComment(text);
          return;
        }
        onChange(
          addComment(doc, {
            author: doc.meta.author ?? 'Auteur',
            text,
            startBlock: selectedBlock,
            endBlock: selectedBlock,
          }).document,
        );
      },
    });
  };

  return createElement(
    'aside',
    { className: 'pf-reviews pf-panel', 'aria-label': 'Notes et révisions' },
    createElement(
      'div',
      { className: 'pf-panel-header' },
      createElement('h2', null, 'Révisions'),
      onClose !== undefined
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'pf-icon-btn',
              onClick: onClose,
              'aria-label': 'Fermer le volet Révisions',
              title: 'Fermer',
            },
            '×',
          )
        : null,
    ),
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: addFn }, 'Note bas'),
      createElement('button', { type: 'button', onClick: addEn }, 'Note fin'),
      createElement('button', { type: 'button', onClick: addCm }, 'Commentaire'),
      createElement(
        'button',
        { type: 'button', onClick: () => onChange(acceptAllRevisions(doc)) },
        'Tout accepter',
      ),
      createElement(
        'button',
        { type: 'button', onClick: () => onChange(rejectAllRevisions(doc)) },
        'Tout refuser',
      ),
    ),
    createElement('h3', null, `Commentaires (${String(doc.comments.length)})`),
    createElement(
      'ul',
      { className: 'pf-review-list' },
      ...doc.comments.map((c) =>
        createElement(
          'li',
          { key: c.id, className: c.done === true ? 'done' : undefined },
          createElement('strong', null, c.author),
          createElement(
            'p',
            null,
            c.blocks
              .filter((b) => b.type === 'paragraph')
              .map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : ''))
              .join(' '),
          ),
          createElement(
            'div',
            { className: 'pf-reviews-actions' },
            createElement(
              'button',
              { type: 'button', onClick: () => onChange(resolveComment(doc, c.id)) },
              'Résoudre',
            ),
            createElement(
              'button',
              { type: 'button', onClick: () => onChange(deleteComment(doc, c.id)) },
              'Supprimer',
            ),
          ),
        ),
      ),
    ),
    createElement('h3', null, `Notes (${String(doc.footnotes.length + doc.endnotes.length)})`),
    createElement(
      'ul',
      { className: 'pf-review-list' },
      ...doc.footnotes.map((n, i) =>
        createElement(
          'li',
          { key: n.id },
          createElement('strong', null, `Bas ${String(i + 1)}`),
          createElement(
            'p',
            null,
            n.blocks
              .filter((b) => b.type === 'paragraph')
              .map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : ''))
              .join(' '),
          ),
        ),
      ),
      ...doc.endnotes.map((n, i) =>
        createElement(
          'li',
          { key: n.id },
          createElement('strong', null, `Fin ${String(i + 1)}`),
          createElement(
            'p',
            null,
            n.blocks
              .filter((b) => b.type === 'paragraph')
              .map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : ''))
              .join(' '),
          ),
        ),
      ),
    ),
    createElement(
      'h3',
      null,
      `Modifications (${String(doc.revisions.filter((r) => r.status !== 'accepted' && r.status !== 'rejected').length)})`,
    ),
    createElement(
      'ul',
      { className: 'pf-review-list' },
      ...doc.revisions.map((r) =>
        createElement(
          'li',
          { key: r.id },
          createElement('strong', null, `${r.kind} — ${r.author}`),
          createElement('p', null, r.text),
          r.status === 'pending' || r.status === undefined
            ? createElement(
                'div',
                { className: 'pf-reviews-actions' },
                createElement(
                  'button',
                  { type: 'button', onClick: () => onChange(acceptRevision(doc, r.id)) },
                  'Accepter',
                ),
                createElement(
                  'button',
                  { type: 'button', onClick: () => onChange(rejectRevision(doc, r.id)) },
                  'Refuser',
                ),
              )
            : createElement('em', null, r.status),
        ),
      ),
    ),
  );
}
