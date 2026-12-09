/**
 * Side panel: mail merge, forms, equations, charts, compare, columns, watermark, TOC.
 */

import {
  addIndexMark,
  addSection,
  compareDocuments,
  insertCaption,
  insertChart,
  insertCrossRef,
  insertEquation,
  insertFormField,
  insertIndex,
  insertMergeField,
  insertToc,
  mergeActiveRecord,
  setColumns,
  setMailMerge,
  setOrientation,
  setUniformPageBorder,
  setWatermark,
  updateAllFields,
  type ChartBlock,
  type DocumentModel,
} from '@pageforge/model';
import { createElement, useState, type ReactElement } from 'react';

import type { PromptRequest } from './PromptDialog.js';

export interface ToolsPanelProps {
  document: DocumentModel;
  onChange: (doc: DocumentModel) => void;
  selectedBlock: number;
  /** Optional baseline for comparison. */
  compareBaseline?: DocumentModel | null;
  onSetBaseline?: (doc: DocumentModel | null) => void;
  onRequestPrompt: (request: PromptRequest) => void;
  onOpenEquationPalette?: () => void;
  onBatchMailMerge?: (format: 'docx' | 'pdf') => void;
  onClose?: () => void;
}

/** RFC-4180-compatible single CSV row parser (handles quoted commas and escaped quotes). */
function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function ToolsPanel(props: ToolsPanelProps): ReactElement {
  const {
    document: doc,
    onChange,
    selectedBlock,
    compareBaseline,
    onSetBaseline,
    onRequestPrompt,
    onOpenEquationPalette,
    onBatchMailMerge,
    onClose,
  } = props;
  const [mergeCsv, setMergeCsv] = useState('Nom,Ville\nAlice,Paris\nBob,Lyon');
  const [selectedMergeField, setSelectedMergeField] = useState('');
  const [sectionIndex, setSectionIndex] = useState(0);
  const [eqLinear, setEqLinear] = useState('E = mc^2');
  const [chartType, setChartType] = useState<ChartBlock['chartType']>('bar');
  const [chartTitle, setChartTitle] = useState('Ventes');
  const [chartCats, setChartCats] = useState('Q1,Q2,Q3');
  const [chartSeries, setChartSeries] = useState('CA:12,18,9');
  const [compareSummary, setCompareSummary] = useState('');

  const safeSectionIdx = Math.min(sectionIndex, Math.max(0, doc.sections.length - 1));

  const applyMergeSource = () => {
    const lines = mergeCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) return;
    const fields = parseCsvRow(lines[0] ?? '').filter(Boolean);
    if (fields.length === 0) return;
    const records = lines.slice(1).map((line) => {
      const cells = parseCsvRow(line);
      const row: Record<string, string> = {};
      fields.forEach((f, i) => {
        row[f] = cells[i] ?? '';
      });
      return row;
    });
    setSelectedMergeField(fields[0] ?? '');
    onChange(setMailMerge(doc, { fields, records, activeRecord: 0 }));
  };

  const insertField = () => {
    const available = doc.mailMerge?.fields ?? [];
    if (available.length > 0) {
      const chosen = available.includes(selectedMergeField)
        ? selectedMergeField
        : (available[0] ?? '');
      if (chosen !== '') onChange(insertMergeField(doc, selectedBlock, chosen));
      return;
    }
    onRequestPrompt({
      title: 'Nom du champ MERGEFIELD',
      defaultValue: 'Nom',
      onSubmit: (name) => onChange(insertMergeField(doc, selectedBlock, name)),
    });
  };

  const runMerge = () => {
    onChange(mergeActiveRecord(doc));
  };

  const stepMergeRecord = (delta: -1 | 1) => {
    const merge = doc.mailMerge;
    if (merge === undefined || merge.records.length === 0) return;
    const cur = merge.activeRecord ?? 0;
    const nextIdx = (cur + delta + merge.records.length) % merge.records.length;
    onChange(setMailMerge(doc, { ...merge, activeRecord: nextIdx }));
  };

  const addForm = (kind: 'text' | 'checkbox' | 'dropdown') => {
    onRequestPrompt({
      title: 'Nom du champ formulaire',
      defaultValue: kind === 'checkbox' ? 'Accord' : 'Champ',
      onSubmit: (name) =>
        onChange(
          insertFormField(doc, selectedBlock + 1, {
            name,
            kind,
            value: kind === 'checkbox' ? false : '',
            options: kind === 'dropdown' ? ['A', 'B', 'C'] : undefined,
          }),
        ),
    });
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
        chartType,
        categories,
        series,
      }),
    );
  };

  const addToc = () => {
    onChange(updateAllFields(insertToc(doc, selectedBlock + 1)));
  };

  const refreshFields = () => {
    onChange(updateAllFields(doc));
  };

  const addCaptionBlock = () => {
    onRequestPrompt({
      title: 'Texte de la légende (Figure)',
      defaultValue: 'Schéma',
      onSubmit: (text) => onChange(insertCaption(doc, selectedBlock + 1, 'Figure', text)),
    });
  };

  const addCrossRefBlock = () => {
    const firstBookmark = doc.body.find(
      (b) => b.type === 'paragraph' && b.bookmark !== undefined,
    );
    const defaultTarget =
      firstBookmark?.type === 'paragraph' && firstBookmark.bookmark !== undefined
        ? firstBookmark.bookmark
        : '_Ref1';
    onRequestPrompt({
      title: 'Signet cible du renvoi',
      defaultValue: defaultTarget,
      onSubmit: (target) =>
        onChange(
          updateAllFields(
            insertCrossRef(doc, selectedBlock + 1, {
              target,
              kind: 'bookmark',
              display: 'text',
            }),
          ),
        ),
    });
  };

  const addIndexTerm = () => {
    onRequestPrompt({
      title: 'Terme à indexer',
      placeholder: 'Mot-clé…',
      onSubmit: (term) => onChange(addIndexMark(doc, { term, blockIndex: selectedBlock })),
    });
  };

  const addIndexBlock = () => {
    onChange(updateAllFields(insertIndex(doc, selectedBlock + 1)));
  };

  const insertSectionBreak = () => {
    onChange(addSection(doc));
  };

  const applyColumns = (count: number) => {
    onChange(setColumns(doc, safeSectionIdx, { count, spaceTwips: 720, equalWidth: true }));
  };

  const toggleLandscape = () => {
    const orient =
      doc.sections[safeSectionIdx]?.pageSetup.orientation === 'landscape' ? 'portrait' : 'landscape';
    onChange(setOrientation(doc, safeSectionIdx, orient));
  };

  const addBorder = () => {
    onChange(
      setUniformPageBorder(doc, safeSectionIdx, {
        style: 'single',
        size: 24,
        color: '000000',
        space: 24,
      }),
    );
  };

  const addWatermark = () => {
    onRequestPrompt({
      title: 'Texte du filigrane',
      defaultValue: 'BROUILLON',
      onSubmit: (text) =>
        onChange(
          setWatermark(doc, safeSectionIdx, {
            kind: 'text',
            text,
            opacity: 0.3,
            rotationDeg: -45,
            color: 'C0C0C0',
          }),
        ),
    });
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

  const mergeFields = doc.mailMerge?.fields ?? [];

  return createElement(
    'aside',
    { className: 'pf-tools pf-panel', 'aria-label': 'Outils avancés' },
    createElement(
      'div',
      { className: 'pf-panel-header' },
      createElement('h2', null, 'Outils'),
      onClose !== undefined
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'pf-icon-btn',
              onClick: onClose,
              'aria-label': 'Fermer le volet Outils',
              title: 'Fermer',
            },
            '×',
          )
        : null,
    ),
    createElement('h3', null, 'Publipostage'),
    createElement('textarea', {
      'aria-label': 'Données CSV',
      rows: 4,
      value: mergeCsv,
      onChange: (e: { target: { value: string } }) => setMergeCsv(e.target.value),
      style: { width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '12px' },
    }),
    mergeFields.length > 0
      ? createElement(
          'select',
          {
            'aria-label': 'Champ de fusion',
            value: mergeFields.includes(selectedMergeField) ? selectedMergeField : mergeFields[0],
            onChange: (e: { target: { value: string } }) => setSelectedMergeField(e.target.value),
            style: { width: '100%', marginBottom: 4 },
          },
          ...mergeFields.map((f) => createElement('option', { key: f, value: f }, f)),
        )
      : null,
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: applyMergeSource }, 'Charger CSV'),
      createElement('button', { type: 'button', onClick: insertField }, 'MERGEFIELD'),
      createElement('button', { type: 'button', onClick: runMerge }, 'Fusionner'),
    ),
    doc.mailMerge !== undefined && doc.mailMerge.records.length > 0
      ? createElement(
          'div',
          { className: 'pf-merge-nav', role: 'group', 'aria-label': 'Navigation enregistrements' },
          createElement(
            'button',
            {
              type: 'button',
              onClick: () => stepMergeRecord(-1),
              'aria-label': 'Enregistrement précédent',
            },
            '◀',
          ),
          createElement(
            'span',
            null,
            `${String((doc.mailMerge.activeRecord ?? 0) + 1)} / ${String(doc.mailMerge.records.length)}`,
          ),
          createElement(
            'button',
            {
              type: 'button',
              onClick: () => stepMergeRecord(1),
              'aria-label': 'Enregistrement suivant',
            },
            '▶',
          ),
        )
      : null,
    doc.mailMerge !== undefined &&
    doc.mailMerge.records.length > 0 &&
    onBatchMailMerge !== undefined
      ? createElement(
          'div',
          { className: 'pf-reviews-actions' },
          createElement(
            'button',
            { type: 'button', onClick: () => onBatchMailMerge('docx') },
            'Exporter lot .docx',
          ),
          createElement(
            'button',
            { type: 'button', onClick: () => onBatchMailMerge('pdf') },
            'Exporter lot .pdf',
          ),
        )
      : null,
    createElement(
      'p',
      { className: 'pf-hint' },
      doc.mailMerge !== undefined
        ? (() => {
            const idx = doc.mailMerge.activeRecord ?? 0;
            const rec = doc.mailMerge.records[idx];
            const preview =
              rec !== undefined
                ? Object.entries(rec)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(', ')
                : '';
            return `${String(doc.mailMerge.records.length)} enregistrement(s) · actif : ${preview}`;
          })()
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
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: addEquation }, 'Insérer équation'),
      onOpenEquationPalette !== undefined
        ? createElement(
            'button',
            { type: 'button', onClick: onOpenEquationPalette },
            'Palette visuelle…',
          )
        : null,
    ),
    createElement('h3', null, 'Graphique'),
    createElement(
      'select',
      {
        'aria-label': 'Type de graphique',
        value: chartType,
        onChange: (e: { target: { value: string } }) =>
          setChartType(e.target.value as ChartBlock['chartType']),
        style: { width: '100%', marginBottom: 4 },
      },
      createElement('option', { value: 'bar' }, 'Barres'),
      createElement('option', { value: 'line' }, 'Courbes'),
      createElement('option', { value: 'pie' }, 'Secteurs (camembert)'),
    ),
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
    createElement('button', { type: 'button', onClick: addChart }, 'Insérer graphique'),
    createElement('h3', null, 'Références'),
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: addToc }, 'Insérer TdM'),
      createElement('button', { type: 'button', onClick: refreshFields }, 'Actualiser champs'),
      createElement('button', { type: 'button', onClick: addCaptionBlock }, 'Légende'),
      createElement('button', { type: 'button', onClick: addCrossRefBlock }, 'Renvoi'),
      createElement('button', { type: 'button', onClick: addIndexTerm }, 'Marquer index'),
      createElement('button', { type: 'button', onClick: addIndexBlock }, 'Insérer index'),
    ),
    createElement('h3', null, 'Mise en page'),
    doc.sections.length > 1
      ? createElement(
          'select',
          {
            'aria-label': 'Section cible',
            value: String(safeSectionIdx),
            onChange: (e: { target: { value: string } }) =>
              setSectionIndex(Number.parseInt(e.target.value, 10) || 0),
            style: { width: '100%', marginBottom: 4 },
          },
          ...doc.sections.map((s, i) =>
            createElement(
              'option',
              { key: i, value: String(i) },
              `Section ${String(i + 1)} (${s.pageSetup.orientation})`,
            ),
          ),
        )
      : null,
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: () => applyColumns(1) }, '1 col'),
      createElement('button', { type: 'button', onClick: () => applyColumns(2) }, '2 col'),
      createElement('button', { type: 'button', onClick: () => applyColumns(3) }, '3 col'),
      createElement('button', { type: 'button', onClick: toggleLandscape }, 'Orientation'),
      createElement('button', { type: 'button', onClick: addBorder }, 'Bordures'),
      createElement('button', { type: 'button', onClick: addWatermark }, 'Filigrane'),
      createElement('button', { type: 'button', onClick: insertSectionBreak }, '+ Section'),
    ),
    createElement('h3', null, 'Comparaison'),
    createElement(
      'div',
      { className: 'pf-reviews-actions' },
      createElement('button', { type: 'button', onClick: doCompare }, 'Comparer / référence'),
      compareBaseline !== null && compareBaseline !== undefined
        ? createElement(
            'button',
            {
              type: 'button',
              onClick: () => {
                onSetBaseline?.(null);
                setCompareSummary('');
              },
            },
            'Effacer réf.',
          )
        : null,
    ),
    compareSummary !== ''
      ? createElement('p', { className: 'pf-hint' }, compareSummary)
      : null,
  );
}
