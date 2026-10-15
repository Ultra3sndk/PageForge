import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';

import { readDocument, writeDocument } from '../src/index.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');

/** Corpus docs whose body XML has a REF field with surrounding paragraph text. */
function corpusWithMixedRef(): string[] {
  const out: string[] = [];
  for (const name of readdirSync(corpusDir).filter((n) => n.endsWith('.docx'))) {
    const bytes = new Uint8Array(readFileSync(path.join(corpusDir, name)));
    let xml: string;
    try {
      const entries = unzipSync(bytes);
      xml = strFromU8(entries['word/document.xml'] ?? new Uint8Array());
    } catch {
      continue;
    }
    if (!/\bREF\s+_/.test(xml)) continue;
    // Mixed: text run immediately before fldChar begin and after fldChar end.
    if (
      /<w:t[^>]*>[^<]+<\/w:t><\/w:r><w:r[^>]*>\s*<w:fldChar[^>]*w:fldCharType="begin"/.test(xml) &&
      /w:fldCharType="end"\/>\s*<\/w:r><w:r[^>]*>\s*<w:t/.test(xml)
    ) {
      out.push(name);
    }
  }
  return out;
}

describe('Mixed REF fields (text + renvoi + text)', () => {
  it('does not collapse mixed REF paragraphs into crossRef with full sentence as result', () => {
    const files = corpusWithMixedRef();
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const bytes = new Uint8Array(readFileSync(path.join(corpusDir, name)));
      const { document } = readDocument(bytes);
      const bad = document.body.filter(
        (b) =>
          b.type === 'crossRef' &&
          typeof b.result === 'string' &&
          /Voir le|pour détails/i.test(b.result),
      );
      expect(bad, name).toEqual([]);

      const para = document.body.find(
        (b) =>
          b.type === 'paragraph' &&
          b.runs.some((r) => /^REF\b/i.test(r.field?.instruction ?? '')),
      );
      expect(para?.type, name).toBe('paragraph');
      if (para?.type !== 'paragraph') continue;
      const refRun = para.runs.find((r) => /^REF\b/i.test(r.field?.instruction ?? ''));
      expect(refRun?.field?.instruction, name).toMatch(/^REF\b/i);
      expect(refRun?.text, name).not.toMatch(/Voir le|pour détails/i);
      expect(refRun?.fieldResult, name).toBe(true);
      expect(
        para.runs.some((r) => /Voir le/i.test(r.text) && r.field === undefined),
        name,
      ).toBe(true);
      expect(
        para.runs.some((r) => /pour détails/i.test(r.text) && r.fieldResult !== true),
        name,
      ).toBe(true);
    }
  });

  it('round-trips mixed REF without putting surrounding text inside the field result', () => {
    const files = corpusWithMixedRef();
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const bytes = new Uint8Array(readFileSync(path.join(corpusDir, name)));
      const { document } = readDocument(bytes);
      const { bytes: out } = writeDocument(document);
      const xml = strFromU8(unzipSync(out)['word/document.xml']!);

      // Result between separate and end must be the bookmark text only, not the sentence.
      const re =
        /w:fldCharType="separate"\/>\s*<\/w:r>([\s\S]*?)<w:r[^>]*>\s*<w:fldChar[^>]*w:fldCharType="end"/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(xml)) !== null) {
        const between = m[1] ?? '';
        if (!/REF\s+_Chap/i.test(xml.slice(Math.max(0, m.index - 200), m.index))) continue;
        expect(between, name).not.toMatch(/Voir le/);
        expect(between, name).not.toMatch(/pour détails/);
        expect(between, name).toMatch(/Chapitre/);
      }

      // instrText preserved
      expect(xml, name).toMatch(/<w:instrText[^>]*>\s*REF\s+_Chap\d+/);

      // Target bookmarks must close with matching ids (LibreOffice REF resolution).
      for (const bm of xml.matchAll(/<w:bookmarkStart w:id="(\d+)" w:name="(_Chap\d+)"\/>/g)) {
        const id = bm[1]!;
        expect(xml, `${name} end for ${bm[2]}`).toContain(`<w:bookmarkEnd w:id="${id}"/>`);
      }
    }
  });
});
