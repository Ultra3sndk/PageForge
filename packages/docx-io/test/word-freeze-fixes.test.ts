import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';

import { documentFromPlainText, type DocumentModel } from '@pageforge/model';
import { readDocument, writeDocument } from '../src/index.js';
import { encodeBase64 } from '../src/base64.js';

function unzipText(bytes: Uint8Array, path: string): string {
  const entries = unzipSync(bytes);
  const data = entries[path];
  if (data === undefined) throw new Error(`missing ${path}`);
  return strFromU8(data);
}

describe('Word freeze fixes (audit 7)', () => {
  it('writes w:delText inside w:del (not w:t)', () => {
    const base = documentFromPlainText('stable');
    const doc: DocumentModel = {
      ...base,
      revisions: [
        {
          id: 'del1',
          kind: 'delete',
          author: 'Bob',
          dateIso: '2026-10-01T11:00:00Z',
          blockIndex: 0,
          text: 'gone',
        },
      ],
      body: [
        {
          type: 'paragraph',
          runs: [
            { text: 'stable ' },
            { text: 'gone ', revisionId: 'del1' },
            { text: 'end' },
          ],
        },
      ],
    };
    const { bytes } = writeDocument(doc);
    const xml = unzipText(bytes, 'word/document.xml');
    const delBlock = xml.match(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/)?.[0] ?? '';
    expect(delBlock).toContain('<w:delText');
    expect(delBlock).not.toMatch(/<w:t[\s>]/);
  });

  it('emits footnotes/endnotes parts when opaque settings declare footnotePr/endnotePr', () => {
    const settings =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>` +
      `<w:endnotePr><w:endnote w:id="-1"/><w:endnote w:id="0"/></w:endnotePr>` +
      `</w:settings>`;
    const doc: DocumentModel = {
      ...documentFromPlainText('Hello'),
      footnotes: [],
      endnotes: [],
      opaqueParts: [
        {
          path: 'word/settings.xml',
          dataBase64: encodeBase64(new TextEncoder().encode(settings)),
        },
      ],
    };
    const { bytes } = writeDocument(doc);
    const names = Object.keys(unzipSync(bytes));
    expect(names).toContain('word/footnotes.xml');
    expect(names).toContain('word/endnotes.xml');
    const rels = unzipText(bytes, 'word/_rels/document.xml.rels');
    expect(rels).toContain('footnotes');
    expect(rels).toContain('endnotes');
    const ct = unzipText(bytes, '[Content_Types].xml');
    expect(ct).toContain('footnotes+xml');
    expect(ct).toContain('endnotes+xml');
    // Round-trip still readable
    expect(readDocument(bytes).document.body.length).toBeGreaterThan(0);
  });
});
