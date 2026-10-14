import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDocument, writeDocument } from '../src/index.js';
import { unzip, readText } from '../src/zip.js';

const corpus = path.join(fileURLToPath(new URL('../../..', import.meta.url)), 'fixtures/corpus');
const load = (n: string) => readDocument(new Uint8Array(readFileSync(path.join(corpus, n))));

describe('corpus fidelity asserts', () => {
  it('03 keeps inline image text and text box content', () => {
    const { document } = load('03-images.docx');
    const plain = document.body
      .map((b) => {
        if (b.type === 'paragraph') {
          return b.runs.map((r) => (r.drawing ? `[${r.drawing.type}]` : r.text)).join('');
        }
        if (b.type === 'textBox') {
          return 'TB:' + b.blocks.map((x) => (x.type === 'paragraph' ? x.runs.map((r) => r.text).join('') : '')).join('');
        }
        if (b.type === 'image') return '[image]';
        return b.type;
      })
      .join('\n');
    expect(plain).toMatch(/Image en ligne/);
    expect(plain).toMatch(/suite du texte/);
    const hasBox = document.body.some(
      (b) =>
        b.type === 'textBox' ||
        (b.type === 'paragraph' &&
          b.runs.some(
            (r) =>
              r.drawing?.type === 'textBox' &&
              JSON.stringify(r.drawing.blocks).includes('Zone de texte'),
          )),
    );
    expect(hasBox).toBe(true);
    const { bytes } = writeDocument(document);
    const xml = readText(unzip(bytes), 'word/document.xml') ?? '';
    expect(xml).not.toContain('cNvCnPr');
    expect(xml).toContain('cNvSpPr');
  });

  it('05 keeps footnote and comment references in body', () => {
    const { document } = load('05-notes-commentaires.docx');
    const noteRefs = document.body.flatMap((b) =>
      b.type === 'paragraph' ? b.runs.filter((r) => r.noteRef) : [],
    );
    const commentRefs = document.body.flatMap((b) =>
      b.type === 'paragraph' ? b.runs.filter((r) => r.commentRef) : [],
    );
    expect(noteRefs.length).toBeGreaterThanOrEqual(2);
    expect(commentRefs.length).toBeGreaterThanOrEqual(2);
    expect(document.footnotes.length).toBe(2);
    expect(document.comments.length).toBe(2);
    const { bytes } = writeDocument(document);
    const xml = readText(unzip(bytes), 'word/document.xml') ?? '';
    expect(xml).toContain('footnoteReference');
    expect(xml).toContain('commentReference');
  });

  it('06 keeps ins and del revisions', () => {
    const { document } = load('06-revisions.docx');
    expect(document.revisions.some((r) => r.kind === 'insert')).toBe(true);
    expect(document.revisions.some((r) => r.kind === 'delete')).toBe(true);
    expect(document.revisions.find((r) => r.kind === 'delete')?.text.length).toBeGreaterThan(0);
  });

  it('02 keeps nested tables and merges', () => {
    const { document } = load('02-tableaux.docx');
    const table = document.body.find((b) => b.type === 'table');
    expect(table?.type).toBe('table');
    if (table?.type !== 'table') return;
    const hasMerge = table.rows.some((r) => r.cells.some((c) => c.colSpan || c.vMerge));
    expect(hasMerge).toBe(true);
    const nested = table.rows.some((r) =>
      r.cells.some((c) => c.blocks.some((b) => b.type === 'table')),
    );
    expect(nested).toBe(true);
  });

  it('08 imports three sections with landscape and columns', () => {
    const { document } = load('08-sections-colonnes.docx');
    expect(document.sections.length).toBe(3);
    expect(document.sections.some((s) => s.pageSetup.orientation === 'landscape')).toBe(true);
    expect(document.sections.some((s) => (s.pageSetup.columns?.count ?? 1) >= 2)).toBe(true);
  });

  it('python-docx can read PageForge output styles', () => {
    const { document } = load('01-styles.docx');
    const { bytes } = writeDocument(document);
    const out = path.join(fileURLToPath(new URL('../../..', import.meta.url)), '.cache/corpus-01.docx');
    require('fs').writeFileSync(out, bytes);
    const { spawnSync } = require('child_process');
    const py = path.join(fileURLToPath(new URL('../../..', import.meta.url)), '.cache/venv/bin/python');
    const r = spawnSync(py, ['-c', `
from docx import Document
d=Document(${JSON.stringify(out)})
styles_ok=True
texts=[]
for p in d.paragraphs:
  try:
    _=p.style.name if p.style else None
  except Exception as e:
    styles_ok=False
  texts.append(p.text)
print('OK' if styles_ok else 'STYLE_FAIL')
print('\\n'.join(texts[:5]))
`], { encoding: 'utf8' });
    expect(r.stdout).toContain('OK');
    expect(r.stdout).toMatch(/Rapport|Introduction|gras/i);
  });
});
