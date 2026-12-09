/**
 * Word-style document statistics modal showing pages, words, characters,
 * paragraphs, tables, images, notes, comments, and estimated reading time.
 */

import type { DocumentStats } from '@pageforge/model';
import { useEffect, type ReactElement } from 'react';

export interface DocumentStatsDialogProps {
  open: boolean;
  stats: DocumentStats;
  pageCount: number;
  title: string;
  onClose: () => void;
}

export function DocumentStatsDialog(props: DocumentStatsDialogProps): ReactElement | null {
  const { open, stats, pageCount, title, onClose } = props;

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const rows: Array<{ label: string; value: string }> = [
    { label: 'Pages estimées', value: String(pageCount) },
    { label: 'Mots', value: String(stats.words) },
    { label: 'Caractères (espaces compris)', value: String(stats.characters) },
    { label: 'Caractères (sans espaces)', value: String(stats.charactersNoSpaces) },
    { label: 'Paragraphes', value: String(stats.paragraphs) },
    { label: 'Tableaux', value: String(stats.tables) },
    { label: 'Images', value: String(stats.images) },
    { label: 'Notes (bas de page / fin)', value: `${String(stats.footnotes)} / ${String(stats.endnotes)}` },
    { label: 'Commentaires', value: String(stats.comments) },
    {
      label: 'Temps de lecture estimé',
      value: stats.readingMinutes === 0 ? '< 1 min' : `~ ${String(stats.readingMinutes)} min`,
    },
  ];

  return (
    <div
      className="pf-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Statistiques du document"
      onClick={onClose}
    >
      <div className="pf-modal pf-stats-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pf-modal-head">
          <h3>Statistiques — {title}</h3>
          <button type="button" onClick={onClose} aria-label="Fermer">
            ×
          </button>
        </div>
        <dl className="pf-stats-grid">
          {rows.map((r) => (
            <div key={r.label} className="pf-stats-row">
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
        <div className="pf-modal-actions">
          <button type="button" className="pf-btn-primary" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
