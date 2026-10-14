import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  ensureHeaderFooter,
  refreshPageFields,
  setHeaderFooterModes,
  setPageNumbering,
} from '@pageforge/model';
import { writeDocument, readDocument } from '../src/index.js';

describe('Rich headers and footers', () => {
  it('writes first/even headers and page fields', () => {
    let doc = documentFromPlainText('Body');
    doc = ensureHeaderFooter(doc);
    doc = setHeaderFooterModes(doc, 0, { titlePage: true, differentOddEven: true });
    doc = setPageNumbering(doc, 0, { start: 1, format: 'decimal' });
    doc = refreshPageFields(doc, 2, 5);

    const footer = doc.sections[0]?.footer?.blocks[0];
    expect(footer?.type).toBe('paragraph');
    if (footer?.type === 'paragraph') {
      expect(footer.runs.some((r) => r.field?.instruction === 'PAGE')).toBe(true);
      expect(footer.runs.some((r) => r.text === '2' || r.field?.result === '2')).toBe(true);
    }

    const { bytes, report } = writeDocument(doc);
    expect(report.preserved).toContain('headersFooters');
    const { document, report: readReport } = readDocument(bytes);
    expect(readReport.preserved).toContain('headersFooters');
    expect(document.sections[0]?.titlePage).toBe(true);
    expect(document.sections[0]?.header).toBeDefined();
    expect(document.sections[0]?.footer).toBeDefined();
  });
});
