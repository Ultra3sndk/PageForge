/**
 * Style Editor modal for viewing, editing, creating, and deleting paragraph styles.
 */

import {
  deleteStyle,
  resolveStyleChain,
  upsertStyle,
  type Align,
  type DocumentModel,
  type StyleDefinition,
} from '@pageforge/model';
import { useEffect, useState, type ReactElement } from 'react';

const FONTS = ['Calibri', 'Cambria', 'Georgia', 'Times New Roman', 'Arial', 'Courier New'];
const PROTECTED_IDS = new Set(['Normal', 'Heading1', 'Heading2', 'Heading3', 'Caption']);

export interface StyleEditorDialogProps {
  open: boolean;
  document: DocumentModel;
  initialStyleId?: string;
  onChange: (nextDoc: DocumentModel) => void;
  onApplyStyle?: (styleId: string) => void;
  onClose: () => void;
}

function normalizeHex(raw: string | undefined, fallback = '181D22'): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

export function StyleEditorDialog(props: StyleEditorDialogProps): ReactElement | null {
  const { open, document: doc, initialStyleId = 'Normal', onChange, onApplyStyle, onClose } = props;

  const paragraphStyles = doc.styles.filter((s) => (s.kind ?? 'paragraph') === 'paragraph');
  const [selectedId, setSelectedId] = useState(initialStyleId);
  const [draftName, setDraftName] = useState('');
  const [draftBasedOn, setDraftBasedOn] = useState('Normal');
  const [draftFont, setDraftFont] = useState('Calibri');
  const [draftSizePt, setDraftSizePt] = useState(11);
  const [draftColor, setDraftColor] = useState('181D22');
  const [draftBold, setDraftBold] = useState(false);
  const [draftItalic, setDraftItalic] = useState(false);
  const [draftAlign, setDraftAlign] = useState<Align>('left');
  const [draftOutlineLevel, setDraftOutlineLevel] = useState(0);
  const [draftBeforePt, setDraftBeforePt] = useState(0);
  const [draftAfterPt, setDraftAfterPt] = useState(6);

  useEffect(() => {
    if (!open) return;
    const targetId = doc.styles.some((s) => s.id === selectedId) ? selectedId : 'Normal';
    if (targetId !== selectedId) setSelectedId(targetId);
    const resolved = resolveStyleChain(doc, targetId);
    const raw = doc.styles.find((s) => s.id === targetId);
    setDraftName(raw?.name ?? resolved.name);
    setDraftBasedOn(raw?.basedOn ?? '');
    setDraftFont(resolved.run?.font ?? 'Calibri');
    setDraftSizePt(resolved.run?.sizePt ?? 11);
    setDraftColor(normalizeHex(resolved.run?.color, '181D22'));
    setDraftBold(resolved.run?.bold === true);
    setDraftItalic(resolved.run?.italic === true);
    setDraftAlign(resolved.align ?? 'left');
    setDraftOutlineLevel(resolved.outlineLevel ?? 0);
    setDraftBeforePt(Math.round((resolved.spacing?.before ?? 0) / 20));
    setDraftAfterPt(Math.round((resolved.spacing?.after ?? 120) / 20));
  }, [doc, open, selectedId]);

  if (!open) return null;

  const handleSave = () => {
    const updated: StyleDefinition = {
      id: selectedId,
      name: draftName.trim() || selectedId,
      kind: 'paragraph',
      basedOn: draftBasedOn !== '' && draftBasedOn !== selectedId ? draftBasedOn : undefined,
      outlineLevel: draftOutlineLevel,
      align: draftAlign,
      spacing: {
        before: Math.max(0, draftBeforePt) * 20,
        after: Math.max(0, draftAfterPt) * 20,
      },
      run: {
        font: draftFont,
        sizePt: Math.max(6, Math.min(72, draftSizePt)),
        color: normalizeHex(draftColor, '181D22'),
        bold: draftBold,
        italic: draftItalic,
      },
    };
    onChange(upsertStyle(doc, updated));
    onApplyStyle?.(updated.id);
    onClose();
  };

  const handleCreateCustom = () => {
    let seq = 1;
    while (doc.styles.some((s) => s.id === `CustomStyle${String(seq)}`)) seq += 1;
    const newId = `CustomStyle${String(seq)}`;
    const created: StyleDefinition = {
      id: newId,
      name: `Style personnalisé ${String(seq)}`,
      kind: 'paragraph',
      basedOn: 'Normal',
      outlineLevel: 0,
      run: { font: 'Calibri', sizePt: 12, color: '0B6E4F', bold: true },
      spacing: { before: 120, after: 120 },
    };
    onChange(upsertStyle(doc, created));
    setSelectedId(newId);
  };

  const handleDelete = () => {
    if (PROTECTED_IDS.has(selectedId)) return;
    onChange(deleteStyle(doc, selectedId));
    setSelectedId('Normal');
  };

  return (
    <div
      className="pf-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="pf-dialog pf-style-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Éditeur de styles"
      >
        <div className="pf-dialog-head">
          <h3>Éditeur de styles</h3>
          <button type="button" className="pf-icon-btn" onClick={onClose} aria-label="Fermer">
            ×
          </button>
        </div>

        <div className="pf-style-editor-grid">
          <div className="pf-style-list-col">
            <div className="pf-style-list-head">
              <span>Styles du document</span>
              <button type="button" className="pf-find-btn" onClick={handleCreateCustom}>
                + Nouveau
              </button>
            </div>
            <ul className="pf-style-list">
              {paragraphStyles.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={`pf-style-list-btn${selectedId === s.id ? ' active' : ''}`}
                    onClick={() => setSelectedId(s.id)}
                  >
                    <span>{s.name}</span>
                    <small>{s.id}</small>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="pf-style-form-col">
            <div className="pf-style-field-row">
              <label>
                <span>Nom affiché</span>
                <input
                  type="text"
                  aria-label="Nom du style"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                />
              </label>
              <label>
                <span>Basé sur</span>
                <select
                  aria-label="Style parent"
                  value={draftBasedOn}
                  onChange={(e) => setDraftBasedOn(e.target.value)}
                >
                  <option value="">(Aucun)</option>
                  {paragraphStyles
                    .filter((s) => s.id !== selectedId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <div className="pf-style-field-row">
              <label>
                <span>Police</span>
                <select
                  aria-label="Police du style"
                  value={draftFont}
                  onChange={(e) => setDraftFont(e.target.value)}
                >
                  {FONTS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Taille (pt)</span>
                <input
                  type="number"
                  min={6}
                  max={72}
                  aria-label="Taille du style"
                  value={draftSizePt}
                  onChange={(e) => setDraftSizePt(Number.parseInt(e.target.value, 10) || 11)}
                />
              </label>
              <label>
                <span>Couleur</span>
                <input
                  type="color"
                  aria-label="Couleur du style"
                  value={`#${draftColor}`}
                  onChange={(e) => setDraftColor(e.target.value.slice(1).toUpperCase())}
                />
              </label>
            </div>

            <div className="pf-style-field-row">
              <label className="pf-checkbox-label">
                <input
                  type="checkbox"
                  checked={draftBold}
                  onChange={(e) => setDraftBold(e.target.checked)}
                />
                <span>Gras</span>
              </label>
              <label className="pf-checkbox-label">
                <input
                  type="checkbox"
                  checked={draftItalic}
                  onChange={(e) => setDraftItalic(e.target.checked)}
                />
                <span>Italique</span>
              </label>
              <label>
                <span>Alignement</span>
                <select
                  aria-label="Alignement du style"
                  value={draftAlign}
                  onChange={(e) => setDraftAlign(e.target.value as Align)}
                >
                  <option value="left">Gauche</option>
                  <option value="center">Centré</option>
                  <option value="right">Droite</option>
                  <option value="justify">Justifié</option>
                </select>
              </label>
            </div>

            <div className="pf-style-field-row">
              <label>
                <span>Espace avant (pt)</span>
                <input
                  type="number"
                  min={0}
                  max={72}
                  value={draftBeforePt}
                  onChange={(e) => setDraftBeforePt(Number.parseInt(e.target.value, 10) || 0)}
                />
              </label>
              <label>
                <span>Espace après (pt)</span>
                <input
                  type="number"
                  min={0}
                  max={72}
                  value={draftAfterPt}
                  onChange={(e) => setDraftAfterPt(Number.parseInt(e.target.value, 10) || 0)}
                />
              </label>
              <label>
                <span>Niveau plan</span>
                <select
                  aria-label="Niveau hiérarchique"
                  value={String(draftOutlineLevel)}
                  onChange={(e) => setDraftOutlineLevel(Number.parseInt(e.target.value, 10) || 0)}
                >
                  <option value="0">Corps de texte</option>
                  <option value="1">Titre niveau 1</option>
                  <option value="2">Titre niveau 2</option>
                  <option value="3">Titre niveau 3</option>
                </select>
              </label>
            </div>

            <div
              className="pf-style-preview"
              style={{
                fontFamily: draftFont,
                fontSize: `${String(draftSizePt)}pt`,
                color: `#${draftColor}`,
                fontWeight: draftBold ? 700 : 400,
                fontStyle: draftItalic ? 'italic' : 'normal',
                textAlign: draftAlign,
              }}
            >
              Aperçu typographique — {draftName || selectedId}
            </div>
          </div>
        </div>

        <div className="pf-dialog-actions">
          {!PROTECTED_IDS.has(selectedId) ? (
            <button type="button" onClick={handleDelete} style={{ marginRight: 'auto' }}>
              Supprimer ce style
            </button>
          ) : null}
          <button type="button" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="pf-primary" onClick={handleSave}>
            Enregistrer et appliquer
          </button>
        </div>
      </div>
    </div>
  );
}
