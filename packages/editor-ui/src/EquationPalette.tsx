/**
 * Visual Equation Builder Palette with clickable math structures, Greek/math
 * symbols, and live OMML -> MathML preview.
 */

import { linearToOmml, ommlToMathMl } from '@pageforge/model';
import { useMemo, useState, type ReactElement } from 'react';

export interface EquationPaletteProps {
  open: boolean;
  initialLinear?: string;
  onInsert: (linear: string) => void;
  onClose: () => void;
}

const STRUCTURE_SNIPPETS: ReadonlyArray<{ label: string; snippet: string; title: string }> = [
  { label: 'a/b', snippet: '(a)/(b)', title: 'Fraction' },
  { label: 'x²', snippet: 'x^2', title: 'Exposant' },
  { label: 'xᵢ', snippet: 'x_i', title: 'Indice' },
  { label: '√x', snippet: 'sqrt(x)', title: 'Racine carrée' },
  { label: '∑', snippet: '∑_(i=1)^n x_i', title: 'Somme' },
  { label: '∫', snippet: '∫_a^b f(x) dx', title: 'Intégrale' },
  { label: 'lim', snippet: 'lim_(x→∞) f(x)', title: 'Limite' },
  { label: 'E=mc²', snippet: 'E = mc^2', title: 'Relativité' },
  { label: 'Quad.', snippet: 'x = (-b ± sqrt(b^2 - 4ac))/(2a)', title: 'Équation du second degré' },
];

const MATH_SYMBOLS: readonly string[] = [
  'π',
  'α',
  'β',
  'γ',
  'Δ',
  'θ',
  'λ',
  'μ',
  'σ',
  'Ω',
  '±',
  '×',
  '÷',
  '≤',
  '≥',
  '≠',
  '≈',
  '∞',
  '→',
  '∈',
  '∀',
  '∃',
];

export function EquationPalette(props: EquationPaletteProps): ReactElement | null {
  const { open, initialLinear = 'E = mc^2', onInsert, onClose } = props;
  const [expr, setExpr] = useState(initialLinear);

  const previewHtml = useMemo(() => {
    const trimmed = expr.trim();
    if (trimmed === '') return '';
    try {
      return ommlToMathMl(linearToOmml(trimmed), 'block');
    } catch {
      return '';
    }
  }, [expr]);

  if (!open) return null;

  const appendToken = (token: string) => {
    setExpr((prev) => (prev.trim() === '' ? token : `${prev}${token}`));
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
        className="pf-dialog pf-equation-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Palette d’équations"
      >
        <div className="pf-dialog-head">
          <h3>Palette d’équations (OMML / MathML)</h3>
          <button type="button" className="pf-icon-btn" onClick={onClose} aria-label="Fermer">
            ×
          </button>
        </div>

        <div className="pf-dialog-body pf-eq-body">
          <div className="pf-eq-section">
            <span className="pf-eq-label">Structures</span>
            <div className="pf-eq-grid">
              {STRUCTURE_SNIPPETS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="pf-eq-chip"
                  title={item.title}
                  onClick={() => setExpr(item.snippet)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pf-eq-section">
            <span className="pf-eq-label">Symboles mathématiques</span>
            <div className="pf-eq-symbols">
              {MATH_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className="pf-eq-sym"
                  onClick={() => appendToken(sym)}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>

          <label className="pf-eq-input-label">
            <span>Expression linéaire</span>
            <input
              type="text"
              aria-label="Formule mathématique"
              value={expr}
              onChange={(e) => setExpr(e.target.value)}
              placeholder="Ex: (a+b)/c, sqrt(x^2+y^2), E = mc^2"
            />
          </label>

          <div className="pf-eq-preview-box" aria-label="Aperçu MathML en direct">
            {previewHtml !== '' ? (
              <div className="pf-equation" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            ) : (
              <span className="pf-hint">Saisissez une formule pour voir l’aperçu MathML.</span>
            )}
          </div>
        </div>

        <div className="pf-dialog-actions">
          <button type="button" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="pf-primary"
            disabled={expr.trim() === ''}
            onClick={() => {
              const trimmed = expr.trim();
              if (trimmed !== '') {
                onInsert(trimmed);
                onClose();
              }
            }}
          >
            Insérer l’équation
          </button>
        </div>
      </div>
    </div>
  );
}
