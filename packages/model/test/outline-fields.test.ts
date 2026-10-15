import { describe, expect, it } from 'vitest';

import {
  addIndexMark,
  addSection,
  documentFromPlainText,
  insertCaption,
  insertCrossRef,
  insertIndex,
  insertMergeField,
  insertToc,
  mergeActiveRecord,
  setColumns,
  setMailMerge,
  setParagraphStyle,
  setWatermark,
  ommlToMathMl,
  updateAllFields,
  updateTableOfContents,
} from '../src/index.js';

describe('TOC / index / captions (model)', () => {
  it('updates TOC and captions without I/O', () => {
    let doc = documentFromPlainText('Intro');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = insertToc(doc, 0, 3);
    doc = updateTableOfContents(doc);
    const toc = doc.body.find((b) => b.type === 'toc');
    expect(toc?.type === 'toc' && (toc.entries?.length ?? 0) >= 1).toBe(true);

    doc = insertCaption(doc, 1, 'Figure', 'Schéma');
    const caption = doc.body.find(
      (b) => b.type === 'paragraph' && b.caption?.label === 'Figure',
    );
    expect(caption?.type).toBe('paragraph');
    if (caption?.type !== 'paragraph' || caption.bookmark === undefined) return;
    doc = insertCrossRef(doc, doc.body.length, {
      target: caption.bookmark,
      kind: 'caption',
      display: 'text',
    });
    doc = addIndexMark(doc, { term: 'Intro', blockIndex: 1 });
    doc = insertIndex(doc, doc.body.length);
    doc = updateAllFields(doc);
    expect(doc.body.some((b) => b.type === 'crossRef')).toBe(true);
  });
});

describe('Mail merge and sections (model)', () => {
  it('merges fields and configures section layout', () => {
    let doc = documentFromPlainText('Hi ');
    doc = insertMergeField(doc, 0, 'Name');
    doc = setMailMerge(doc, {
      fields: ['Name'],
      records: [{ Name: 'Ada' }],
      activeRecord: 0,
    });
    expect(mergeActiveRecord(doc).body[0]?.type === 'paragraph').toBe(true);
    doc = addSection(doc);
    doc = setColumns(doc, 1, { count: 3, equalWidth: true });
    doc = setWatermark(doc, 0, { kind: 'text', text: 'BROUILLON' });
    expect(doc.sections[1]?.pageSetup.columns?.count).toBe(3);
    expect(doc.sections[0]?.pageSetup.watermark?.text).toBe('BROUILLON');
  });
});

describe('ommlToMathMl', () => {
  it('converts OMML fraction and superscript to MathML', () => {
    const omml =
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
      '<m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>' +
      '<m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>' +
      '</m:oMath>';
    const math = ommlToMathMl(omml);
    expect(math).toContain('<math');
    expect(math).toContain('<msup');
    expect(math).toContain('<mfrac');
  });

  it('converts n-ary Σ/∫ with bounds to munderover', () => {
    const sum =
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
      '<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr>' +
      '<m:sub><m:r><m:t>i=1</m:t></m:r></m:sub>' +
      '<m:sup><m:r><m:t>n</m:t></m:r></m:sup>' +
      '<m:e><m:r><m:t>i</m:t></m:r></m:e></m:nary></m:oMath>';
    const sumMl = ommlToMathMl(sum);
    expect(sumMl).toContain('<munderover');
    expect(sumMl).toContain('∑');
    expect(sumMl).not.toMatch(/i=1ni/);

    const integral =
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
      '<m:nary><m:naryPr><m:chr m:val="∫"/></m:naryPr>' +
      '<m:sub><m:r><m:t>0</m:t></m:r></m:sub>' +
      '<m:sup><m:r><m:t>1</m:t></m:r></m:sup>' +
      '<m:e><m:r><m:t>x dx</m:t></m:r></m:e></m:nary></m:oMath>';
    const intMl = ommlToMathMl(integral);
    expect(intMl).toContain('∫');
    expect(intMl).toContain('<munderover');
  });

  it('converts OMML matrix to mtable', () => {
    const omml =
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
      '<m:m><m:mr><m:e><m:r><m:t>a</m:t></m:r></m:e><m:e><m:r><m:t>b</m:t></m:r></m:e></m:mr>' +
      '<m:mr><m:e><m:r><m:t>c</m:t></m:r></m:e><m:e><m:r><m:t>d</m:t></m:r></m:e></m:mr></m:m>' +
      '</m:oMath>';
    const math = ommlToMathMl(omml);
    expect(math).toContain('<mtable');
    expect(math).toContain('<mtr');
    expect(math).toContain('<mtd');
    expect(math).not.toMatch(/>abcd</);
  });
});
