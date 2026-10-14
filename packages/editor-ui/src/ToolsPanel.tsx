/**
 * Side panel: mail merge, forms, equations, charts, compare, columns, watermark, TOC.
 */

import {
  compareDocuments,
  insertChart,
  insertEquation,
  insertFormField,
  insertMergeField,
  insertToc,
  mergeActiveRecord,
  setColumns,
  setMailMerge,
  setOrientation,
  setUniformPageBorder,
  setWatermark,
  type DocumentModel,
} from '@pageforge/model';
import { createElement, useState, type ReactElement } from 'react';

export interface ToolsPanelProps {
  document: DocumentModel;
  onChange: (doc: DocumentModel) => void;
  selectedBlock: number;
  /** Optional baseline for comparison. */
  compareBaseline?: DocumentModel | null;
  onSetBaseline?: (doc: DocumentModel) => void;
}

export function ToolsPanel(props: ToolsPanelProps): ReactElement {
  const { document: doc, onChange, selectedBlock, compareBaseline, onSetBaseline } = props;
  const [mergeCsv, setMergeCsv] = useState('Nom,Ville\nAlice,Paris\nBob,Lyon');
  const [eqLinear, setEqLinear] = useState('E = mc^2');
  const [chartTitle, setChartTitle] = useState('Ventes');
  const [chartCats, setChartCats] = useState('Q1,Q2,Q3');
  const [chartSeries, setChartSeries] = useState('CA:12,18,9');
  const [compareSummary, setCompareSummary] = useState('');

  const applyMergeSource = () => {
    const lines = mergeCsv
      .split(/\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) return;
    const fields = (lines[0] ?? '').split(',').map((f) => f.trim());
    const records = lines.slice(1).map((line) => {
      const cells = line.split(',').map((c) => c.trim());
      const row: Record<string, string> = {};
      fields.forEach((f, i) => {
        row[f] = cells[i] ?? '';
      });
      return row;
    });
    onChange(setMailMerge(doc, { fields, records, activeRecord: 0 }));
  };

  const insertField = () => {
    const name = doc.mailMerge?.fields[0] ?? window.prompt('Nom du champ MERGEFIELD', 'Nom');
    if (name === null || name === '') return;
    onChange(insertMergeField(doc, selectedBlock, name));
  };

  const runMerge = () => {
    onChange(mergeActiveRecord(doc));
  };

  const addForm = (kind: 'text' | 'checkbox' | 'dropdown') => {
    const name = window.prompt('Nom du champ formulaire', kind === 'checkbox' ? 'Accord' : 'Champ');
    if (name === null || name === '') return;
    onChange(
      insertFormField(doc, selectedBlock + 1, {
        name,
        kind,
        value: kind === 'checkbox' ? false : '',
        options: kind === 'dropdown' ? ['A', 'B', 'C'] : undefined,
      }),
    );
  };

  const addEquation = () => {
    onChange(insertEquation(doc, selectedBlock + 1, eqLinear));
  };

  const addChart = () => {
    const categories = chartCats.split(',').map((c) => c.trim()).filter(Boolean);
    const series = chartSeries.split(';').map((chunk) => {
      const [namePart, valsPart] = chunk.split(':');
      return {
        name: (namePart ?? 'Série').trim(),
        values: (valsPart ?? '')
          .split(',')
          .map((v) => Number.parseFloat(v.trim()) || 0),
      };
    });
    onChange(
      insertChart(doc, selectedBlock + 1, {
        title: chartTitle,
        chartType: 'bar',
        categories,
        series,
      }),
    );
  };

  const addToc = () => {
    onChange(insertToc(doc, selectedBlock + 1));
  };

  const applyColumns = (count: number) => {
    onChange(setColumns(doc, 0, { count, spaceTwips: 720, equalWidth: true }));
  };

  const toggleLandscape = () => {
    const orient =
      doc.sections[0]?.pageSetup.orientation === 'landscape' ? 'portrait' : 'landscape';
    onChange(setOrientation(doc, 0, orient));
  };

  const addBorder = () => {
    onChange(setUniformPageBorder(doc, 0, { style: 'single', size: 24, color: '000000', space: 24 }));
  };

  const addWatermark = () => {
    const text = window.prompt('Texte du filigrane', 'BROUILLON');
    if (text === null || text === '') return;
    onChange(
      setWatermark(doc, 0, {
        kind: 'text',
        text,
        opacity: 0.3,
        rotationDeg: -45,
        color: 'C0C0C0',
      }),
    );
  };

  const doCompare = () => {
    if (compareBaseline === null || compareBaseline === undefined) {
      onSetBaseline?.(doc);
      setCompareSummary('Référence enregistrée. Modifiez le document puis comparez à nouveau.');
      return;
    }
    const result = compareDocuments(compareBaseline, doc);
    onChange(result.document);
    setCompareSummary(
      `Comparaison : +${String(result.summary.inserts)} / −${String(result.summary.deletes)}`,
    );
  };

  return createElement(
    'aside',
    { className: 'pf-tools', 'aria-label': 'Outils avancés' },
    createElement('h2', null, 'Outils'),
    createElement('h3', null, 'Publipostage'),
    createElement('textarea', {
      'aria-label': 'Données CSV',
      rows: 4,
      value: mergeCsv,
      onChange: (e: { target: { value: string } }) => setMergeCsv(e.target.value),
      style: { width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '12px' },
    }),
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: applyMergeSource }, 'Charger CSV'),
      createElement('button', { type: 'button', onClick: insertField }, 'MERGEFIELD'),
      createElement('button', { type: 'button', onClick: runMerge }, 'Fusionner'),
    ),
    createElement(
      'p',
      { className: 'pf-hint' },
      doc.mailMerge !== undefined
        ? `${String(doc.mailMerge.records.length)} enregistrement(s) · champs: ${doc.mailMerge.fields.join(', ')}`
        : 'Aucune source.',
    ),
    createElement('h3', null, 'Formulaires'),
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: () => addForm('text') }, 'Texte'),
      createElement('button', { type: 'button', onClick: () => addForm('checkbox') }, 'Case'),
      createElement('button', { type: 'button', onClick: () => addForm('dropdown') }, 'Liste'),
    ),
    createElement('h3', null, 'Équation (OMML)'),
    createElement('input', {
      'aria-label': 'Équation linéaire',
      value: eqLinear,
      onChange: (e: { target: { value: string } }) => setEqLinear(e.target.value),
      style: { width: '100%' },
      placeholder: 'E = mc^2  ou  a/b  ou  sqrt(x)',
    }),
    createElement('p', { className: 'pf-hint' }, '^ exposant · _ indice · a/b fraction · sqrt(x)'),
    createElement('button', { type: 'button', onClick: addEquation }, 'Insérer équation'),
    createElement('h3', null, 'Graphique'),
    createElement('input', {
      'aria-label': 'Titre du graphique',
      value: chartTitle,
      onChange: (e: { target: { value: string } }) => setChartTitle(e.target.value),
      style: { width: '100%', marginBottom: 4 },
      placeholder: 'Titre',
    }),
    createElement('input', {
      'aria-label': 'Catégories',
      value: chartCats,
      onChange: (e: { target: { value: string } }) => setChartCats(e.target.value),
      style: { width: '100%', marginBottom: 4 },
      placeholder: 'Q1,Q2,Q3',
    }),
    createElement('input', {
      'aria-label': 'Séries',
      value: chartSeries,
      onChange: (e: { target: { value: string } }) => setChartSeries(e.target.value),
      style: { width: '100%', marginBottom: 4 },
      placeholder: 'CA:12,18,9',
    }),
    createElement('button', { type: 'button', onClick: addChart }, 'Insérer graphique barre'),
    createElement('h3', null, 'Table des matières'),
    createElement('button', { type: 'button', onClick: addToc }, 'Insérer TdM'),
    createElement('h3', null, 'Mise en page'),
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: () => applyColumns(1) }, '1 col'),
      createElement('button', { type: 'button', onClick: () => applyColumns(2) }, '2 col'),
      createElement('button', { type: 'button', onClick: () => applyColumns(3) }, '3 col'),
      createElement('button', { type: 'button', onClick: toggleLandscape }, 'Orientation'),
      createElement('button', { type: 'button', onClick: addBorder }, 'Bordures'),
      createElement('button', { type: 'button', onClick: addWatermark }, 'Filigrane'),
    ),
    createElement('h3', null, 'Comparaison'),
    createElement('button', { type: 'button', onClick: doCompare }, 'Comparer / référence'),
    compareSummary !== ''
      ? createElement('p', { className: 'pf-hint' }, compareSummary)
      : null,
  );
}
