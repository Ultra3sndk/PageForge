import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  addComment,
  addFootnote,
  addIndexMark,
  addRevision,
  addSection,
  createDocumentFromTemplate,
  DEFAULT_PAGE_SETUP,
  documentFromPlainText,
  documentStats,
  insertChart,
  insertEquation,
  insertImage,
  insertIndex,
  setColumns,
  setWatermark,
  TINY_PNG_BASE64,
  updateAllFields,
} from '@pageforge/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  ChartView,
  CommandPalette,
  CommentMargin,
  DocumentStatsDialog,
  Editor,
  EquationPalette,
  MultiPagePreview,
  NavigationPane,
  PromptDialog,
  ReviewsPanel,
  RIBBON_TABS,
  Ruler,
  ShortcutsDialog,
  StyleEditorDialog,
  ToolsPanel,
} from '../src/index.js';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const SRC_DIR = path.join(fileURLToPath(new URL('..', import.meta.url)), 'src');

describe('@pageforge/editor-ui', () => {
  it('renders Editor with rich blocks (image, equation, chart, index, sectionBreak, revisions)', () => {
    let doc = documentFromPlainText('Premier paragraphe');
    doc = insertImage(doc, {
      at: 1,
      dataBase64: TINY_PNG_BASE64,
      alt: 'Logo test',
      widthPx: 48,
      heightPx: 48,
    });
    doc = insertEquation(doc, 2, 'E = mc^2');
    doc = insertChart(doc, 3, {
      chartType: 'bar',
      title: 'Ventes',
      categories: ['Q1', 'Q2'],
      series: [{ name: 'CA', values: [10, 20] }],
    });
    doc = addIndexMark(doc, { term: 'PageForge', blockIndex: 0 });
    doc = insertIndex(doc, 4);
    doc = addSection(doc, { orientation: 'landscape' });
    doc = setWatermark(doc, 0, { kind: 'text', text: 'CONFIDENTIEL' });
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 0, text: ' ajouté' });
    const revId = doc.revisions[0]!.id;
    doc = {
      ...doc,
      body: doc.body.map((b, i) =>
        i === 0 && b.type === 'paragraph'
          ? {
              ...b,
              runs: [
                ...b.runs,
                { text: ' ajouté', revisionId: revId },
                { text: '', noteRef: { kind: 'footnote', id: 'fn-1' } },
              ],
            }
          : b,
      ),
    };
    doc = updateAllFields(doc);

    const html = renderToStaticMarkup(
      createElement(Editor, {
        document: doc,
        onChange: () => undefined,
        fileName: 'rapport.docx',
      }),
    );

    expect(html).toContain('Premier paragraphe');
    expect(html).toContain('data:image/png;base64,');
    expect(html).toContain('alt="Logo test"');
    expect(html).toContain('pf-equation');
    expect(html).toContain('<math');
    expect(html).toContain('pf-chart');
    expect(html).toContain('<svg');
    expect(html).toContain('Ventes');
    expect(html).toContain('pf-ribbon-tabs');
    expect(html).toContain('Accueil');
    expect(html).toContain('Insertion');
    expect(html).toContain('Mise en page');
    expect(html).toContain('pf-index');
    expect(html).toContain('PageForge');
    expect(html).toContain('pf-section-break');
    expect(html).toContain('pf-rev-ins');
    expect(html).toContain('pf-note-ref');
    expect(html).toContain('pf-watermark');
    expect(html).toContain('CONFIDENTIEL');
    expect(html).toContain('mots');
    expect(html).toContain('car.');
  });

  it('renders SVG ChartView (bar/line/area/pie), NavigationPane, multi-column layout, and footnotes area', () => {
    expect(RIBBON_TABS).toHaveLength(6);

    for (const chartType of ['bar', 'line', 'area', 'pie'] as const) {
      const svgHtml = renderToStaticMarkup(
        createElement(ChartView, {
          chart: {
            type: 'chart',
            chartType,
            title: `Graphique ${chartType}`,
            categories: ['Q1', 'Q2', 'Q3'],
            series: [{ name: 'CA', values: [12, 24, 18] }],
          },
        }),
      );
      expect(svgHtml).toContain('<svg');
      expect(svgHtml).toContain(`Graphique ${chartType}`);
      if (chartType === 'pie') expect(svgHtml).toContain('<path');
      if (chartType === 'bar') expect(svgHtml).toContain('<rect');
      if (chartType === 'line' || chartType === 'area') expect(svgHtml).toContain('<polyline');
    }

    let doc = createDocumentFromTemplate('report');
    doc = setColumns(doc, 0, { count: 2, spaceTwips: 720, separator: true });
    doc = addFootnote(doc, 'Source interne 2026', 0).document;

    const navHtml = renderToStaticMarkup(
      createElement(NavigationPane, {
        document: doc,
        selectedBlock: 0,
        onSelectHeading: () => undefined,
      }),
    );
    expect(navHtml).toContain('Navigation');
    expect(navHtml).toContain('Rapport d’activité annuel');
    expect(navHtml).toContain('T1');
    expect(navHtml).toContain('T2');

    const editorHtml = renderToStaticMarkup(
      createElement(Editor, {
        document: doc,
        onChange: () => undefined,
        recentFiles: ['/tmp/demo.docx'],
        onOpenRecent: () => undefined,
      }),
    );
    expect(editorHtml).toContain('column-count:2');
    expect(editorHtml).toContain('pf-footnotes-area');
    expect(editorHtml).toContain('Source interne 2026');
    expect(editorHtml).toContain('Récents');
    expect(editorHtml).toContain('Modèles');

    const withComment = addComment(doc, {
      author: 'Ada',
      text: 'Vérifier les chiffres',
      startBlock: 0,
      endBlock: 0,
    }).document;
    const marginHtml = renderToStaticMarkup(
      createElement(CommentMargin, {
        document: withComment,
        activeCommentId: withComment.comments[0]?.id ?? null,
        onSelectComment: () => undefined,
        onChange: () => undefined,
      }),
    );
    expect(marginHtml).toContain('pf-comment-margin');
    expect(marginHtml).toContain('Vérifier les chiffres');
    expect(marginHtml).toContain('Ada');
  });

  it('renders Palier 3 Ruler, StyleEditorDialog, EquationPalette, and MultiPagePreview cleanly', () => {
    const rulerHtml = renderToStaticMarkup(
      createElement(Ruler, {
        pageSetup: DEFAULT_PAGE_SETUP,
        indentLeftTwips: 720,
        indentFirstLineTwips: 360,
        tabs: [{ posTwips: 2880, align: 'left' }],
        zoom: 1,
        onChangeMargins: () => undefined,
        onChangeIndent: () => undefined,
        onChangeTabs: () => undefined,
      }),
    );
    expect(rulerHtml).toContain('pf-ruler');
    expect(rulerHtml).toContain('pf-ruler-tab');
    expect(rulerHtml).toContain('Retrait de première ligne');

    let doc = createDocumentFromTemplate('report');
    doc = addSection(doc, { orientation: 'landscape' });

    const styleDialogHtml = renderToStaticMarkup(
      createElement(StyleEditorDialog, {
        open: true,
        document: doc,
        onChange: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(styleDialogHtml).toContain('Éditeur de styles');
    expect(styleDialogHtml).toContain('Aperçu typographique');

    const eqPaletteHtml = renderToStaticMarkup(
      createElement(EquationPalette, {
        open: true,
        initialLinear: 'a/b + sqrt(x)',
        onInsert: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(eqPaletteHtml).toContain('Palette d’équations');
    expect(eqPaletteHtml).toContain('<mfrac');
    expect(eqPaletteHtml).toContain('<msqrt');

    const multiPageHtml = renderToStaticMarkup(
      createElement(MultiPagePreview, {
        document: doc,
        mediaById: new Map(),
        zoom: 1,
        onJumpToBlock: () => undefined,
      }),
    );
    expect(multiPageHtml).toContain('pf-multipage-stack');
    expect(multiPageHtml).toContain('data-orientation="portrait"');
    expect(multiPageHtml).toContain('data-orientation="landscape"');
  });

  it('renders ReviewsPanel, ToolsPanel, and PromptDialog cleanly', () => {
    let doc = documentFromPlainText('Texte');
    doc = addFootnote(doc, 'Note bas', 0).document;
    doc = addComment(doc, { author: 'Ada', text: 'Vérifier', startBlock: 0, endBlock: 0 }).document;

    const reviewsHtml = renderToStaticMarkup(
      createElement(ReviewsPanel, {
        document: doc,
        onChange: () => undefined,
        selectedBlock: 0,
        onRequestPrompt: () => undefined,
      }),
    );
    expect(reviewsHtml).toContain('Note bas');
    expect(reviewsHtml).toContain('Vérifier');

    const toolsHtml = renderToStaticMarkup(
      createElement(ToolsPanel, {
        document: doc,
        onChange: () => undefined,
        selectedBlock: 0,
        onRequestPrompt: () => undefined,
      }),
    );
    expect(toolsHtml).toContain('pf-tools');
    expect(toolsHtml).toContain('Publipostage');
    expect(toolsHtml).toContain('Type de graphique');
    expect(toolsHtml).toContain('Actualiser champs');
    expect(toolsHtml).toContain('+ Section');

    const dialogHtml = renderToStaticMarkup(
      createElement(PromptDialog, {
        request: {
          title: 'Nouveau commentaire',
          defaultValue: 'Initial',
          onSubmit: () => undefined,
        },
        onClose: () => undefined,
      }),
    );
    expect(dialogHtml).toContain('role="dialog"');
    expect(dialogHtml).toContain('Nouveau commentaire');
    expect(dialogHtml).toContain('Initial');

    const paletteHtml = renderToStaticMarkup(
      createElement(CommandPalette, {
        open: true,
        commands: [
          {
            id: 'pdf',
            category: 'Fichier',
            label: 'Exporter en PDF…',
            shortcut: '⌘⌥P',
            run: () => undefined,
          },
        ],
        onClose: () => undefined,
      }),
    );
    expect(paletteHtml).toContain('Palette de commandes');
    expect(paletteHtml).toContain('Exporter en PDF');
    expect(paletteHtml).toContain('⌘⌥P');

    const shortcutsHtml = renderToStaticMarkup(
      createElement(ShortcutsDialog, {
        open: true,
        groups: [{ title: 'Document', items: [{ label: 'Enregistrer', keys: '⌘S' }] }],
        onClose: () => undefined,
      }),
    );
    expect(shortcutsHtml).toContain('Raccourcis clavier');
    expect(shortcutsHtml).toContain('Enregistrer');
    expect(shortcutsHtml).toContain('⌘S');

    const statsHtml = renderToStaticMarkup(
      createElement(DocumentStatsDialog, {
        open: true,
        stats: documentStats(doc),
        pageCount: 2,
        title: 'rapport.docx',
        onClose: () => undefined,
      }),
    );
    expect(statsHtml).toContain('Statistiques — rapport.docx');
    expect(statsHtml).toContain('Temps de lecture estimé');
    expect(statsHtml).toContain('Caractères (sans espaces)');
  });

  it('never calls window.prompt or imports Node-only @pageforge/spell in editor-ui/src', () => {
    const files = collectTsFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const withoutComments = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '');
      expect(withoutComments, `${file} must not call window.prompt`).not.toMatch(
        /\bwindow\.prompt\s*\(/,
      );
      expect(withoutComments, `${file} must not import Node-only @pageforge/spell`).not.toMatch(
        /from\s+['"]@pageforge\/spell['"]/,
      );
    }
  });
});
