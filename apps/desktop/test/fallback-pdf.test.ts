import { writeDocument } from '@pageforge/docx-io';
import {
  addFootnote,
  documentFromPlainText,
  ensureHeaderFooter,
  insertBlock,
  insertChart,
  insertEquation,
  insertHeaderFooterField,
  setParagraphStyle,
  setWatermark,
  updateHeaderFooterText,
} from '@pageforge/model';
import { describe, expect, it } from 'vitest';

import {
  documentToPrintableHtml,
  docxBytesToFallbackPdf,
  shouldUseFallbackPdf,
} from '../src/main/fallback-pdf.js';
import { LibreOfficeExportError, LibreOfficeMissingError } from '../src/main/libreoffice-pdf.js';

describe('Standalone built-in fallback PDF engine (Palier 4)', () => {
  it('only enables fallback when LibreOffice is missing and PAGEFORGE_SOFFICE is unset', () => {
    const missingErr = new LibreOfficeMissingError();
    expect(shouldUseFallbackPdf(missingErr, {})).toBe(true);
    // Invariant #6: an explicitly configured invalid PAGEFORGE_SOFFICE must never fall back silently.
    expect(shouldUseFallbackPdf(missingErr, { PAGEFORGE_SOFFICE: '/no/such/soffice' })).toBe(false);
    expect(shouldUseFallbackPdf(new LibreOfficeExportError('TIMEOUT', 'timeout'), {})).toBe(false);
    expect(shouldUseFallbackPdf(new Error('other'), {})).toBe(false);
  });

  it('renders rich multi-page HTML with escaping, headers/footers, footnotes, heading numbers, tables, charts, and equations', () => {
    let doc = documentFromPlainText('Introduction <script>alert(1)</script>\nCorps du texte');
    doc = { ...doc, autoNumberHeadings: true };
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = ensureHeaderFooter(doc, 0);
    doc = updateHeaderFooterText(doc, 0, 'header', 'Rapport Annuel');
    doc = insertHeaderFooterField(doc, 0, 'footer', 'page');
    doc = addFootnote(doc, 'Note explicative', 1).document;
    doc = setWatermark(doc, 0, { kind: 'text', text: 'CONFIDENTIEL', color: 'C0C0C0', opacity: 0.3 });
    doc = insertBlock(doc, 2, {
      type: 'table',
      borderStyle: 'horizontal',
      borderColor: '1D4ED8',
      rows: [
        {
          isHeader: true,
          cantSplit: true,
          cells: [{ blocks: [{ type: 'paragraph', runs: [{ text: 'Poste' }] }] }],
        },
        {
          cells: [{ blocks: [{ type: 'paragraph', runs: [{ text: 'Budget' }] }] }],
        },
      ],
    });
    doc = insertEquation(doc, 3, 'a/b + sqrt(x)');
    doc = insertChart(doc, 4, {
      title: 'Ventes',
      chartType: 'bar',
      categories: ['T1', 'T2'],
      series: [{ name: '2026', values: [12, 24] }],
    });

    const html = documentToPrintableHtml(doc);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('1. </span>Introduction');
    expect(html).toContain('Rapport Annuel');
    expect(html).toContain('CONFIDENTIEL');
    expect(html).toContain('Note explicative');
    expect(html).toContain('<thead>');
    expect(html).toContain('<math');
    expect(html).toContain('<svg');
    expect(html).toContain('@page pfpage0');
  });

  it('orchestrates docx -> HTML -> PDF bytes and rejects invalid PDF output', async () => {
    const doc = documentFromPlainText('Bonjour PDF intégré');
    const { bytes: docxBytes } = writeDocument(doc);

    let capturedHtml = '';
    const fakePdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
    const out = await docxBytesToFallbackPdf(docxBytes, async (html) => {
      capturedHtml = html;
      return fakePdf;
    });
    expect(out).toBe(fakePdf);
    expect(capturedHtml).toContain('Bonjour PDF intégré');

    await expect(
      docxBytesToFallbackPdf(docxBytes, async () => new Uint8Array([0x00, 0x01, 0x02])),
    ).rejects.toThrow(/invalide/i);
  });
});
