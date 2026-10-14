import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentPlainText } from '@pageforge/model';

import { readDocument, writeDocument } from '../src/index.js';

const corpus = path.join(fileURLToPath(new URL('../../..', import.meta.url)), 'fixtures/corpus');

describe('corpus smoke import', () => {
  for (const f of readdirSync(corpus)
    .filter((x) => x.endsWith('.docx'))
    .sort()) {
    it(`imports ${f}`, () => {
      const bytes = new Uint8Array(readFileSync(path.join(corpus, f)));
      const { document } = readDocument(bytes);
      expect(document.body.length).toBeGreaterThan(0);
      const { bytes: out } = writeDocument(document);
      expect(out.byteLength).toBeGreaterThan(100);
      const round = readDocument(out);
      expect(round.document.body.length).toBeGreaterThan(0);
      // eslint-disable-next-line no-console
      console.log(
        f,
        'blocks',
        document.body.length,
        'sections',
        document.sections.length,
        'rev',
        document.revisions.length,
        'fn',
        document.footnotes.length,
        'comments',
        document.comments.length,
        'media',
        document.media.length,
        'text',
        documentPlainText(document).slice(0, 100).replace(/\n/g, ' | '),
      );
    });
  }
});
