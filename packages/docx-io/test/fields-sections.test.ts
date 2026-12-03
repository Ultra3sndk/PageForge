import { describe, expect, it } from 'vitest';

import {
  addSection,
  documentFromPlainText,
  documentPlainText,
  ensureHeaderFooter,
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
  setParagraphAlign,
  setUniformPageBorder,
  setWatermark,
  updateParagraphTextPreservingRuns,
} from '@pageforge/model';
import { readDocument, validateDocxSchema, writeDocument } from '../src/index.js';
import { readText, unzip } from '../src/zip.js';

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

    const { bytes } = writeDocument(doc);
    const { document: round } = readDocument(bytes);
    const eq = round.body.find((b) => b.type === 'equation');
    expect(eq?.type === 'equation' && eq.omml).toMatch(/m:sSup|m:r/);
    expect(eq?.type === 'equation' && eq.omml).toContain('mc');
  });

  it('emits valid pieChart XML without illegal axis references', () => {
    let doc = documentFromPlainText('Parts');
    doc = insertChart(doc, 1, {
      chartType: 'pie',
      title: 'Répartition',
      categories: ['A', 'B'],
      series: [{ name: 'Parts', values: [40, 60] }],
    });
    const { bytes } = writeDocument(doc);
    const entries = unzip(bytes);
    const chartXml = readText(entries, 'word/charts/chart1.xml') ?? '';
    expect(chartXml).toContain('<c:pieChart>');
    expect(chartXml).not.toContain('<c:axId');
    expect(chartXml).not.toContain('<c:catAx>');
    expect(chartXml).not.toContain('<c:valAx>');
  });

  it('exports UI chart with series/categories and equation as OMML superscript', async () => {
    const { unzipSync, strFromU8 } = await import('fflate');
    let doc = documentFromPlainText('Body');
    doc = insertEquation(doc, 1, 'E = mc^2');
    doc = insertChart(doc, 2, {
      chartType: 'bar',
      title: 'Ventes',
      categories: ['Q1', 'Q2', 'Q3'],
      series: [{ name: 'CA', values: [12, 18, 9] }],
    });
    const { bytes } = writeDocument(doc);
    const entries = unzipSync(bytes);
    const chartXml = strFromU8(entries['word/charts/chart1.xml'] ?? new Uint8Array());
    expect(chartXml).toContain('<c:ser>');
    expect(chartXml).toContain('Q1');
    expect(chartXml).toContain('CA');
    expect(chartXml).toContain('<c:v>12</c:v>');
    expect(chartXml).not.toMatch(/<c:plotArea><c:layout\/><\/c:plotArea>/);

    const docXml = strFromU8(entries['word/document.xml'] ?? new Uint8Array());
    expect(docXml).toContain('<m:sSup>');
    expect(docXml).toContain('<m:sup>');
  });
});

describe('Columns, sections, orientation, watermark, borders', () => {
  it('adds a landscape section with columns, separator, border and watermark', () => {
    let doc = documentFromPlainText('Portrait body');
    doc = addSection(doc, { orientation: 'landscape' });
    doc = setOrientation(doc, 1, 'landscape');
    doc = setColumns(doc, 1, { count: 2, spaceTwips: 720, equalWidth: true, separator: true });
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
    expect(report.preserved).toContain('watermark');
    expect(validateDocxSchema(bytes).ok).toBe(true);

    const entries = unzip(bytes);
    const docXml = readText(entries, 'word/document.xml') ?? '';
    expect(docXml).toContain('w:sep="1"');
    const hdrXml = readText(entries, 'word/header1.xml') ?? '';
    expect(hdrXml).toContain('PowerPlusWaterMarkObject');
    expect(hdrXml).toContain('CONFIDENTIEL');

    const { document } = readDocument(bytes);
    expect(document.sections).toHaveLength(2);
    expect(document.sections[0]?.pageSetup.watermark?.text).toBe('CONFIDENTIEL');
    expect(document.sections[1]?.pageSetup.orientation).toBe('landscape');
    expect(document.sections[1]?.pageSetup.columns?.count).toBe(2);
    expect(document.sections[1]?.pageSetup.columns?.separator).toBe(true);
    expect(document.sections[1]?.pageSetup.pageBorders?.top?.style).toBe('single');

    // Unsupported image watermark must still honestly report degraded.
    const imgWmDoc = setWatermark(documentFromPlainText('Img'), 0, {
      kind: 'image',
      mediaId: 'img1',
    });
    expect(writeDocument(imgWmDoc).report.degraded).toContain('watermark');
  });

  it('keeps header hyperlinks scoped to header1.xml.rels and preserves edits after import', () => {
    let doc = documentFromPlainText('Original heading\nSecond line');
    doc = ensureHeaderFooter(doc, 0);
    const s0 = doc.sections[0]!;
    doc = {
      ...doc,
      sections: [
        {
          ...s0,
          header: {
            blocks: [
              {
                type: 'paragraph',
                runs: [{ text: 'Visit', link: 'https://example.org/docs' }],
              },
            ],
          },
        },
      ],
    };

    const first = writeDocument(doc);
    const entries = unzip(first.bytes);
    const headerRels = readText(entries, 'word/_rels/header1.xml.rels') ?? '';
    expect(headerRels).toContain('https://example.org/docs');
    expect(readText(entries, 'word/_rels/document.xml.rels') ?? '').not.toContain(
      'https://example.org/docs',
    );
    expect(validateDocxSchema(first.bytes).ok).toBe(true);

    // Re-read, mutate a paragraph that carried raw OOXML, and verify the edit persists.
    const imported = readDocument(first.bytes).document;
    expect(imported.sections[0]?.header?.blocks[0]?.type).toBe('paragraph');
    const hdrPara = imported.sections[0]?.header?.blocks[0];
    if (hdrPara?.type === 'paragraph') {
      expect(hdrPara.runs[0]?.link).toBe('https://example.org/docs');
    }

    const firstPara = imported.body[0];
    expect(firstPara?.type).toBe('paragraph');
    if (firstPara?.type !== 'paragraph') return;
    let edited = {
      ...imported,
      body: imported.body.map((b, i) =>
        i === 0 ? updateParagraphTextPreservingRuns(firstPara, 'Edited heading') : b,
      ),
    };
    edited = setParagraphAlign(edited, 0, 'center');
    const second = writeDocument(edited);
    expect(validateDocxSchema(second.bytes).ok).toBe(true);

    const reimported = readDocument(second.bytes).document;
    expect(documentPlainText(reimported)).toBe('Edited heading\nSecond line');
    const p0 = reimported.body[0];
    expect(p0?.type === 'paragraph' && p0.align).toBe('center');
  });
});
