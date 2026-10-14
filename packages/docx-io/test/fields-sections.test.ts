import { describe, expect, it } from 'vitest';

import {
  addSection,
  documentFromPlainText,
  insertChart,
  insertEquation,
  insertFormField,
  insertMergeField,
  mergeActiveRecord,
  mergeAllRecords,
  setColumns,
  setFormFieldValue,
  setMailMerge,
  setOrientation,
  setUniformPageBorder,
  setWatermark,
} from '@pageforge/model';
import { writeDocument, readDocument } from '../src/index.js';

describe('Mail merge, forms, equations, charts', () => {
  it('merges MERGEFIELD records', () => {
    let doc = documentFromPlainText('Hello ');
    doc = insertMergeField(doc, 0, 'Name');
    doc = setMailMerge(doc, {
      fields: ['Name'],
      records: [{ Name: 'Ada' }, { Name: 'Bob' }],
      activeRecord: 0,
    });
    const merged = mergeActiveRecord(doc);
    expect(merged.body[0]?.type === 'paragraph' && merged.body[0].runs.some((r) => r.text === 'Ada')).toBe(
      true,
    );
    expect(mergeAllRecords(doc)).toHaveLength(2);
  });

  it('handles form fields, equations and charts', () => {
    let doc = documentFromPlainText('Form');
    doc = insertFormField(doc, 1, { name: 'Agree', kind: 'checkbox', value: false });
    doc = setFormFieldValue(doc, 'Agree', true);
    doc = insertEquation(doc, 2, 'E=mc^2');
    doc = insertChart(doc, 3, {
      chartType: 'bar',
      title: 'Sales',
      categories: ['Q1', 'Q2'],
      series: [{ name: 'A', values: [1, 2] }],
    });
    expect(doc.body.some((b) => b.type === 'formField' && b.value === true)).toBe(true);
    expect(doc.body.some((b) => b.type === 'equation')).toBe(true);
    expect(doc.body.some((b) => b.type === 'chart')).toBe(true);
  });
});

describe('Columns, sections, orientation, watermark, borders', () => {
  it('adds a landscape section with columns, border and watermark', () => {
    let doc = documentFromPlainText('Portrait body');
    doc = addSection(doc, { orientation: 'landscape' });
    doc = setOrientation(doc, 1, 'landscape');
    doc = setColumns(doc, 1, { count: 2, spaceTwips: 720, equalWidth: true });
    doc = setUniformPageBorder(doc, 1, { style: 'single', color: '000000', size: 24 });
    doc = setWatermark(doc, 0, {
      kind: 'text',
      text: 'CONFIDENTIEL',
      color: 'C0C0C0',
      rotationDeg: -45,
      opacity: 0.3,
    });
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[1]?.pageSetup.columns?.count).toBe(2);
    expect(doc.sections[0]?.pageSetup.watermark?.text).toBe('CONFIDENTIEL');
    expect(doc.body.some((b) => b.type === 'sectionBreak')).toBe(true);

    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('pageSetup');
    const { document } = readDocument(bytes);
    expect(document.sections[0]?.pageSetup).toBeDefined();
  });
});
