import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { readDocument, writeDocument } from '../src/index.js';
import {
  SECTPR_CHILD_ORDER,
  extractSectPrChildSequences,
  isSectPrOrderValid,
  validateDocxSchema,
} from '../src/schema.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const files = readdirSync(corpusDir)
  .filter((f) => f.endsWith('.docx') && !f.startsWith('~$'))
  .sort();

describe('CT_SectPr schema order', () => {
  it('exposes the ECMA-376 sequence with pgSz before cols/titlePg/docGrid', () => {
    const pgSz = SECTPR_CHILD_ORDER.indexOf('pgSz');
    const cols = SECTPR_CHILD_ORDER.indexOf('cols');
    const titlePg = SECTPR_CHILD_ORDER.indexOf('titlePg');
    const docGrid = SECTPR_CHILD_ORDER.indexOf('docGrid');
    expect(pgSz).toBeGreaterThan(-1);
    expect(cols).toBeGreaterThan(pgSz);
    expect(titlePg).toBeGreaterThan(cols);
    expect(docGrid).toBeGreaterThan(titlePg);
  });

  it('rejects titlePg/cols/docGrid before pgSz', () => {
    expect(isSectPrOrderValid(['headerReference', 'titlePg', 'cols', 'docGrid', 'pgSz', 'pgMar'])).toBe(
      false,
    );
    expect(
      isSectPrOrderValid([
        'headerReference',
        'footerReference',
        'pgSz',
        'pgMar',
        'cols',
        'titlePg',
        'docGrid',
      ]),
    ).toBe(true);
  });

  for (const file of files) {
    it(`${file}: PF output sectPr matches CT_SectPr order`, () => {
      const src = readFileSync(path.join(corpusDir, file));
      const { document } = readDocument(new Uint8Array(src));
      const { bytes } = writeDocument(document);
      const result = validateDocxSchema(bytes);
      expect(result.issues, result.issues.map((i) => i.message).join('\n')).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.sectPrCount).toBeGreaterThan(0);

      const xml = strFromU8(unzipSync(bytes)['word/document.xml']!);
      for (const seq of extractSectPrChildSequences(xml)) {
        expect(isSectPrOrderValid(seq), seq.join(',')).toBe(true);
      }
    });
  }
});
