/**
 * Left-hand Navigation / Outline pane listing document headings.
 */

import { computeHeadingNumbers, outlineTree, type DocumentModel } from '@pageforge/model';
import type { ReactElement } from 'react';

export interface NavigationPaneProps {
  document: DocumentModel;
  selectedBlock: number;
  onSelectHeading: (blockIndex: number) => void;
  onClose?: () => void;
}

export function NavigationPane(props: NavigationPaneProps): ReactElement {
  const { document: doc, selectedBlock, onSelectHeading, onClose } = props;
  const headings = outlineTree(doc);
  const headingNums = computeHeadingNumbers(doc);

  return (
    <aside className="pf-nav-pane pf-panel" aria-label="Volet de navigation">
      <div className="pf-panel-header">
        <h2>Navigation</h2>
        {onClose !== undefined ? (
          <button
            type="button"
            className="pf-icon-btn"
            onClick={onClose}
            aria-label="Fermer le volet Navigation"
            title="Fermer"
          >
            ×
          </button>
        ) : null}
      </div>
      {headings.length === 0 ? (
        <p className="pf-hint">
          Aucun titre détecté. Appliquez un style <strong>Titre 1</strong>, <strong>Titre 2</strong> ou{' '}
          <strong>Titre 3</strong> pour structurer le plan du document.
        </p>
      ) : (
        <nav aria-label="Plan du document">
          <ul className="pf-outline-list">
            {headings.map((item) => {
              const active = selectedBlock === item.blockIndex;
              const indentPx = Math.min(4, Math.max(0, item.level - 1)) * 12;
              return (
                <li key={`${String(item.blockIndex)}-${String(item.level)}`}>
                  <button
                    type="button"
                    className={`pf-outline-item${active ? ' active' : ''}`}
                    style={{ paddingLeft: `${String(10 + indentPx)}px` }}
                    data-heading-level={item.level}
                    onClick={() => onSelectHeading(item.blockIndex)}
                  >
                    <span className="pf-outline-badge">
                      {headingNums.get(item.blockIndex) ?? `T${String(item.level)}`}
                    </span>
                    <span className="pf-outline-text">{item.text.trim() || '(Titre vide)'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </aside>
  );
}
