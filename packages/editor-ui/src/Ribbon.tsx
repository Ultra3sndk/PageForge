/**
 * Word-style tabbed formatting ribbon (Accueil, Insertion, Mise en page,
 * Références, Révision, Affichage) + quick-access toggles.
 */

import type { Align, Paragraph, Section, StyleId } from '@pageforge/model';
import type { SpellLocale } from '@pageforge/spell/browser';
import type { ReactElement } from 'react';

import {
  IconAlignCenter,
  IconAlignJustify,
  IconAlignLeft,
  IconAlignRight,
  IconChart,
  IconColumns,
  IconEquation,
  IconImage,
  IconIndent,
  IconKeyboard,
  IconLineSpacing,
  IconLink,
  IconListBullet,
  IconListNumber,
  IconOrientation,
  IconOutline,
  IconPageBreak,
  IconRedo,
  IconReviews,
  IconShape,
  IconSpell,
  IconTable,
  IconTextBox,
  IconTools,
  IconUndo,
} from './icons.js';

export type RibbonTab = 'home' | 'insert' | 'layout' | 'references' | 'review' | 'view';

export const RIBBON_TABS: ReadonlyArray<{ id: RibbonTab; label: string }> = [
  { id: 'home', label: 'Accueil' },
  { id: 'insert', label: 'Insertion' },
  { id: 'layout', label: 'Mise en page' },
  { id: 'references', label: 'Références' },
  { id: 'review', label: 'Révision' },
  { id: 'view', label: 'Affichage' },
];

const FONTS = ['Calibri', 'Cambria', 'Georgia', 'Times New Roman', 'Arial', 'Courier New'];
const SIZES = [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

export interface RibbonProps {
  activeTab: RibbonTab;
  onTabChange: (tab: RibbonTab) => void;
  mod: string;
  altKey: string;
  shiftKey: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  selectedParagraph: Paragraph | undefined;
  styleOptions: ReadonlyArray<{ id: string; label: string }>;
  currentColor: string;
  onApplyStyle: (styleId: StyleId) => void;
  onApplyRunPatch: (patch: {
    font?: string;
    sizePt?: number;
    color?: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
  }) => void;
  onApplyAlign: (align: Align) => void;
  onToggleList: (type: 'bullet' | 'number') => void;
  onIncreaseIndent: () => void;
  onDoubleLineSpacing: () => void;
  onInsertTable: () => void;
  onInsertLink: () => void;
  onInsertPageBreak: () => void;
  onInsertToc: () => void;
  onPickImage: () => void;
  onInsertShape: () => void;
  onInsertTextBox: () => void;
  onEnsureHeaderFooter: () => void;
  onInsertFootnote: () => void;
  onInsertEndnote: () => void;
  onQuickEquation: () => void;
  onQuickChart: () => void;
  section0: Section | undefined;
  onToggleOrientation: () => void;
  onSetColumns: (count: number, separator?: boolean) => void;
  onSetMarginsPreset: (preset: 'normal' | 'narrow' | 'wide') => void;
  onSetWatermarkPrompt: () => void;
  onTogglePageBorder: () => void;
  onAddSectionBreak: () => void;
  onToggleHeaderFooterMode: (mode: 'titlePage' | 'differentOddEven') => void;
  onUpdateAllFields: () => void;
  onInsertCaption: () => void;
  onInsertCrossRef: () => void;
  onAddIndexTerm: () => void;
  onInsertIndex: () => void;
  spellLocale: SpellLocale;
  onSpellLocaleChange: (locale: SpellLocale) => void;
  autoSpell: boolean;
  onToggleAutoSpell: () => void;
  onCheckSpelling: () => void;
  trackChanges: boolean;
  onToggleTrackChanges: () => void;
  onAddComment: () => void;
  onAcceptAllRevisions: () => void;
  onRejectAllRevisions: () => void;
  showNav: boolean;
  onToggleNav: () => void;
  showReviews: boolean;
  onToggleReviews: () => void;
  showTools: boolean;
  onToggleTools: () => void;
  zoom: number;
  onZoomChange?: (nextZoom: number) => void;
  themeLabel: string;
  onCycleTheme: () => void;
  onOpenShortcuts: () => void;
}

export function Ribbon(props: RibbonProps): ReactElement {
  const {
    activeTab,
    onTabChange,
    mod,
    altKey,
    shiftKey,
    canUndo: canUndoNow,
    canRedo: canRedoNow,
    onUndo,
    onRedo,
    selectedParagraph,
    styleOptions,
    currentColor,
    onApplyStyle,
    onApplyRunPatch,
    onApplyAlign,
    onToggleList,
    onIncreaseIndent,
    onDoubleLineSpacing,
    onInsertTable,
    onInsertLink,
    onInsertPageBreak,
    onInsertToc,
    onPickImage,
    onInsertShape,
    onInsertTextBox,
    onEnsureHeaderFooter,
    onInsertFootnote,
    onInsertEndnote,
    onQuickEquation,
    onQuickChart,
    section0,
    onToggleOrientation,
    onSetColumns,
    onSetMarginsPreset,
    onSetWatermarkPrompt,
    onTogglePageBorder,
    onAddSectionBreak,
    onToggleHeaderFooterMode,
    onUpdateAllFields,
    onInsertCaption,
    onInsertCrossRef,
    onAddIndexTerm,
    onInsertIndex,
    spellLocale,
    onSpellLocaleChange,
    autoSpell,
    onToggleAutoSpell,
    onCheckSpelling,
    trackChanges,
    onToggleTrackChanges,
    onAddComment,
    onAcceptAllRevisions,
    onRejectAllRevisions,
    showNav,
    onToggleNav,
    showReviews,
    onToggleReviews,
    showTools,
    onToggleTools,
    zoom,
    onZoomChange,
    themeLabel,
    onCycleTheme,
    onOpenShortcuts,
  } = props;

  const colCount = section0?.pageSetup.columns?.count ?? 1;
  const colSeparator = section0?.pageSetup.columns?.separator === true;
  const hasPageBorder = section0?.pageSetup.pageBorders !== undefined;
  const orientation = section0?.pageSetup.orientation ?? 'portrait';

  return (
    <div className="pf-ribbon">
      <div className="pf-ribbon-tabs" role="tablist" aria-label="Onglets du ruban">
        <div className="pf-ribbon-tab-list">
          {RIBBON_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-ribbon-tab={tab.id}
              className={`pf-ribbon-tab${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => onTabChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="pf-ribbon-quick">
          <button
            type="button"
            className={showNav ? 'active' : ''}
            title={`Volet Navigation (${mod}${shiftKey}N)`}
            onClick={onToggleNav}
          >
            <IconOutline />
            <span>Plan</span>
          </button>
          <button type="button" onClick={onCheckSpelling} title="Vérifier l’orthographe (F7)">
            <IconSpell />
            <span>Orthographe</span>
          </button>
          <button
            type="button"
            className={showReviews ? 'active' : ''}
            title={`Volet Révisions (${mod}${altKey}M)`}
            onClick={onToggleReviews}
          >
            <IconReviews />
            <span>Révisions</span>
          </button>
          <button
            type="button"
            className={showTools ? 'active' : ''}
            title={`Volet Outils (${mod}${shiftKey}O)`}
            onClick={onToggleTools}
          >
            <IconTools />
            <span>Outils</span>
          </button>
        </div>
      </div>

      <div className="pf-toolbar" role="toolbar" aria-label={`Commandes ${RIBBON_TABS.find((t) => t.id === activeTab)?.label ?? 'Accueil'}`}>
        {activeTab === 'home' ? (
          <>
            <div className="pf-group">
              <button
                type="button"
                disabled={!canUndoNow}
                onClick={onUndo}
                title={`Annuler (${mod}Z)`}
              >
                <IconUndo />
                Annuler
              </button>
              <button
                type="button"
                disabled={!canRedoNow}
                onClick={onRedo}
                title={`Rétablir (${mod}${shiftKey}Z)`}
              >
                <IconRedo />
                Rétablir
              </button>
            </div>

            <div className="pf-group">
              <select
                aria-label="Style"
                value={selectedParagraph?.styleId ?? 'Normal'}
                onChange={(e) => onApplyStyle(e.target.value)}
                title={`Style (${mod}${altKey}0–3)`}
              >
                {styleOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Police"
                value={selectedParagraph?.runs[0]?.font ?? 'Calibri'}
                onChange={(e) => onApplyRunPatch({ font: e.target.value })}
              >
                {FONTS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <select
                aria-label="Taille"
                value={String(selectedParagraph?.runs[0]?.sizePt ?? 11)}
                onChange={(e) => onApplyRunPatch({ sizePt: Number(e.target.value) })}
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                type="color"
                aria-label="Couleur"
                title="Couleur du texte"
                value={`#${currentColor}`}
                onChange={(e) => onApplyRunPatch({ color: e.target.value.slice(1).toUpperCase() })}
              />
            </div>

            <div className="pf-group">
              <button
                type="button"
                className={`pf-fmt-btn pf-fmt-bold${selectedParagraph?.runs[0]?.bold === true ? ' active' : ''}`}
                title={`Gras (${mod}B)`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onApplyRunPatch({ bold: !(selectedParagraph?.runs[0]?.bold === true) })}
              >
                G
              </button>
              <button
                type="button"
                className={`pf-fmt-btn pf-fmt-italic${selectedParagraph?.runs[0]?.italic === true ? ' active' : ''}`}
                title={`Italique (${mod}I)`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onApplyRunPatch({ italic: !(selectedParagraph?.runs[0]?.italic === true) })}
              >
                I
              </button>
              <button
                type="button"
                className={`pf-fmt-btn pf-fmt-underline${selectedParagraph?.runs[0]?.underline === true ? ' active' : ''}`}
                title={`Souligné (${mod}U)`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  onApplyRunPatch({ underline: !(selectedParagraph?.runs[0]?.underline === true) })
                }
              >
                S
              </button>
              <button
                type="button"
                className={`pf-fmt-btn pf-fmt-strike${selectedParagraph?.runs[0]?.strike === true ? ' active' : ''}`}
                aria-label="Barré"
                title={`Barré (${mod}${shiftKey}X)`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onApplyRunPatch({ strike: !(selectedParagraph?.runs[0]?.strike === true) })}
              >
                ab
              </button>
            </div>

            <div className="pf-group">
              <button
                type="button"
                className={selectedParagraph?.align === 'left' ? 'active' : ''}
                title={`Aligner à gauche (${mod}${shiftKey}L)`}
                onClick={() => onApplyAlign('left')}
              >
                <IconAlignLeft />
                Gauche
              </button>
              <button
                type="button"
                className={selectedParagraph?.align === 'center' ? 'active' : ''}
                title={`Centrer (${mod}${shiftKey}E)`}
                onClick={() => onApplyAlign('center')}
              >
                <IconAlignCenter />
                Centre
              </button>
              <button
                type="button"
                className={selectedParagraph?.align === 'right' ? 'active' : ''}
                title={`Aligner à droite (${mod}${shiftKey}R)`}
                onClick={() => onApplyAlign('right')}
              >
                <IconAlignRight />
                Droite
              </button>
              <button
                type="button"
                className={selectedParagraph?.align === 'justify' ? 'active' : ''}
                title={`Justifier (${mod}${shiftKey}J)`}
                onClick={() => onApplyAlign('justify')}
              >
                <IconAlignJustify />
                Justifier
              </button>
            </div>

            <div className="pf-group">
              <button
                type="button"
                className={selectedParagraph?.list?.type === 'bullet' ? 'active' : ''}
                title={`Liste à puces (${mod}${shiftKey}8)`}
                onClick={() => onToggleList('bullet')}
              >
                <IconListBullet />
                Puces
              </button>
              <button
                type="button"
                className={selectedParagraph?.list?.type === 'number' ? 'active' : ''}
                title={`Liste numérotée (${mod}${shiftKey}7)`}
                onClick={() => onToggleList('number')}
              >
                <IconListNumber />
                Numéros
              </button>
              <button type="button" title="Augmenter le retrait" onClick={onIncreaseIndent}>
                <IconIndent />
                Retrait+
              </button>
              <button type="button" title="Appliquer double interligne" onClick={onDoubleLineSpacing}>
                <IconLineSpacing />
                Interligne
              </button>
            </div>
          </>
        ) : null}

        {activeTab === 'insert' ? (
          <>
            <div className="pf-group">
              <button type="button" onClick={onInsertTable} title={`Insérer un tableau (${mod}${shiftKey}T)`}>
                <IconTable />
                Tableau
              </button>
              <button type="button" onClick={onPickImage} title="Insérer une image">
                <IconImage />
                Image
              </button>
              <button type="button" onClick={onInsertShape} title="Insérer une forme">
                <IconShape />
                Forme
              </button>
              <button type="button" onClick={onInsertTextBox} title="Insérer une zone de texte">
                <IconTextBox />
                Zone
              </button>
            </div>
            <div className="pf-group">
              <button type="button" onClick={onInsertLink} title={`Insérer un lien (${mod}K)`}>
                <IconLink />
                Lien
              </button>
              <button type="button" onClick={onInsertPageBreak} title={`Saut de page (${mod}↵)`}>
                <IconPageBreak />
                Saut de page
              </button>
              <button type="button" onClick={onEnsureHeaderFooter} title="Activer l’en-tête et le pied de page">
                En-tête / Pied
              </button>
            </div>
            <div className="pf-group">
              <button type="button" onClick={onQuickEquation} title="Insérer une équation mathématique">
                <IconEquation />
                Équation
              </button>
              <button type="button" onClick={onQuickChart} title="Insérer un graphique vectoriel">
                <IconChart />
                Graphique
              </button>
              <button type="button" onClick={onInsertFootnote} title="Insérer une note de bas de page">
                Note bas
              </button>
              <button type="button" onClick={onInsertToc} title="Insérer une table des matières">
                TdM
              </button>
            </div>
          </>
        ) : null}

        {activeTab === 'layout' ? (
          <>
            <div className="pf-group">
              <button type="button" onClick={onToggleOrientation} title="Basculer portrait / paysage">
                <IconOrientation />
                {orientation === 'landscape' ? 'Paysage' : 'Portrait'}
              </button>
            </div>
            <div className="pf-group">
              <button
                type="button"
                className={colCount === 1 ? 'active' : ''}
                onClick={() => onSetColumns(1, false)}
              >
                <IconColumns />1 col
              </button>
              <button
                type="button"
                className={colCount === 2 ? 'active' : ''}
                onClick={() => onSetColumns(2, colSeparator)}
              >
                2 col
              </button>
              <button
                type="button"
                className={colCount === 3 ? 'active' : ''}
                onClick={() => onSetColumns(3, colSeparator)}
              >
                3 col
              </button>
              {colCount > 1 ? (
                <button
                  type="button"
                  className={colSeparator ? 'active' : ''}
                  onClick={() => onSetColumns(colCount, !colSeparator)}
                  title="Afficher un filet séparateur entre les colonnes"
                >
                  Filet
                </button>
              ) : null}
            </div>
            <div className="pf-group">
              <button type="button" onClick={() => onSetMarginsPreset('normal')} title="Marges 2,54 cm">
                Marges normales
              </button>
              <button type="button" onClick={() => onSetMarginsPreset('narrow')} title="Marges 1,27 cm">
                Étroites
              </button>
              <button type="button" onClick={() => onSetMarginsPreset('wide')} title="Marges 3,18 cm">
                Larges
              </button>
            </div>
            <div className="pf-group">
              <button type="button" onClick={onSetWatermarkPrompt}>
                Filigrane
              </button>
              <button
                type="button"
                className={hasPageBorder ? 'active' : ''}
                onClick={onTogglePageBorder}
              >
                Bordure page
              </button>
              <button type="button" onClick={onAddSectionBreak}>
                + Section
              </button>
            </div>
            <div className="pf-group">
              <button
                type="button"
                className={section0?.titlePage === true ? 'active' : ''}
                onClick={() => onToggleHeaderFooterMode('titlePage')}
                title="En-tête et pied de page différents sur la 1re page"
              >
                1re page diff.
              </button>
              <button
                type="button"
                className={section0?.differentOddEven === true ? 'active' : ''}
                onClick={() => onToggleHeaderFooterMode('differentOddEven')}
                title="En-têtes et pieds distincts pages paires / impaires"
              >
                Paires / Impaires
              </button>
            </div>
          </>
        ) : null}

        {activeTab === 'references' ? (
          <>
            <div className="pf-group">
              <button type="button" onClick={onInsertToc}>
                Table des matières
              </button>
              <button type="button" onClick={onUpdateAllFields}>
                Actualiser champs
              </button>
            </div>
            <div className="pf-group">
              <button type="button" onClick={onInsertFootnote}>
                Note de bas de page
              </button>
              <button type="button" onClick={onInsertEndnote}>
                Note de fin
              </button>
            </div>
            <div className="pf-group">
              <button type="button" onClick={onInsertCaption}>
                Légende
              </button>
              <button type="button" onClick={onInsertCrossRef}>
                Renvoi
              </button>
              <button type="button" onClick={onAddIndexTerm}>
                Marquer index
              </button>
              <button type="button" onClick={onInsertIndex}>
                Insérer index
              </button>
            </div>
          </>
        ) : null}

        {activeTab === 'review' ? (
          <>
            <div className="pf-group">
              <select
                aria-label="Langue correcteur"
                value={spellLocale}
                onChange={(e) => onSpellLocaleChange(e.target.value as SpellLocale)}
              >
                <option value="fr">FR</option>
                <option value="en">EN</option>
                <option value="de">DE</option>
              </select>
              <button type="button" onClick={onCheckSpelling} title="Vérifier l’orthographe (F7)">
                <IconSpell />
                Vérifier
              </button>
              <button
                type="button"
                className={autoSpell ? 'active' : ''}
                onClick={onToggleAutoSpell}
                title="Souligner automatiquement les fautes au fil de la frappe"
              >
                Auto-ortho
              </button>
            </div>
            <div className="pf-group">
              <button type="button" onClick={onAddComment}>
                + Commentaire
              </button>
              <button
                type="button"
                className={trackChanges ? 'active' : ''}
                onClick={onToggleTrackChanges}
              >
                Suivi des modifications
              </button>
              <button type="button" onClick={onAcceptAllRevisions}>
                Tout accepter
              </button>
              <button type="button" onClick={onRejectAllRevisions}>
                Tout refuser
              </button>
            </div>
          </>
        ) : null}

        {activeTab === 'view' ? (
          <>
            <div className="pf-group">
              <button type="button" className={showNav ? 'active' : ''} onClick={onToggleNav}>
                <IconOutline />
                Volet Navigation
              </button>
              <button type="button" className={showReviews ? 'active' : ''} onClick={onToggleReviews}>
                <IconReviews />
                Volet Révisions
              </button>
              <button type="button" className={showTools ? 'active' : ''} onClick={onToggleTools}>
                <IconTools />
                Volet Outils
              </button>
            </div>
            {onZoomChange !== undefined ? (
              <div className="pf-group">
                <button
                  type="button"
                  onClick={() => onZoomChange(Math.max(0.5, Number((zoom - 0.1).toFixed(2))))}
                >
                  Zoom −
                </button>
                <button type="button" onClick={() => onZoomChange(1)}>
                  {`${String(Math.round(zoom * 100))} %`}
                </button>
                <button
                  type="button"
                  onClick={() => onZoomChange(Math.min(2, Number((zoom + 0.1).toFixed(2))))}
                >
                  Zoom +
                </button>
              </div>
            ) : null}
            <div className="pf-group">
              <button type="button" onClick={onCycleTheme}>
                {themeLabel}
              </button>
              <button type="button" onClick={onOpenShortcuts}>
                <IconKeyboard />
                Raccourcis
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
