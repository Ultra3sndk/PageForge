import { describe, expect, it } from 'vitest';

import {
  documentFromPlainText,
  setParagraphStyle,
  type DocumentModel,
} from '@pageforge/model';

import { documentToPdf, pdfBookmarkTitles } from '../src/renderer/pdf.js';

describe('PDF export with bookmarks and links', () => {
  it('emits PDF header, bookmarks and URI link annotations', () => {
    let doc: DocumentModel = documentFromPlainText('Chapter One');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = {
      ...doc,
      body: [
        ...doc.body,
        {
          type: 'paragraph',
          styleId: 'Normal',
          runs: [{ text: 'See ', link: undefined }, { text: 'site', link: 'https://example.com' }],
        },
      ],
    };
    expect(pdfBookmarkTitles(doc)).toContain('Chapter One');
    const bytes = documentToPdf(doc, { bookmarks: true, links: true });
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Outlines');
    expect(text).toContain('/Type /Annot');
    expect(text).toContain('https://example.com');
    expect(text).toContain('%%EOF');
  });
});
