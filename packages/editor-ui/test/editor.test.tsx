import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  addComment,
  addFootnote,
  addIndexMark,
  addRevision,
  addSection,
  documentFromPlainText,
  insertChart,
  insertEquation,
  insertImage,
  insertIndex,
  setWatermark,
  TINY_PNG_BASE64,
  updateAllFields,
} from '@pageforge/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Editor, PromptDialog, ReviewsPanel, ToolsPanel } from '../src/index.js';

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
    expect(html).toContain('Ventes');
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
  });

  it('never calls window.prompt or imports Node-only @pageforge/spell in editor-ui/src', () => {
    const files = readdirSync(SRC_DIR).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(path.join(SRC_DIR, file), 'utf8');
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
