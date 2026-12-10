import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readDocument, writeDocument } from '@pageforge/docx-io';
import {
  acceptAllRevisions,
  documentFromPlainText,
  documentPlainText,
  rejectAllRevisions,
  type Paragraph,
} from '@pageforge/model';
import { describe, expect, it } from 'vitest';

import {
  documentToPm,
  extractCommentExcerpt,
  pageforgeSchema,
  pmToDocument,
  sanitizeLinkHref,
  sanitizePastedHtml,
} from '../src/index.js';

const ROOT_DIR = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));

describe('ProseMirror <-> DocumentModel lossless bridge (Palier 2)', () => {
  it('preserves untouched corpus paragraphs, bodyXml, opaqueParts, notes, and revisions verbatim', () => {
    const samples = [
      '05-notes-commentaires.docx',
      '15-facture-graphique.docx',
      '17-formulaire-sdt.docx',
      '19-multi-sections-hf.docx',
      '23-avenant-revisions.docx',
    ];

    for (const file of samples) {
      const bytes = new Uint8Array(readFileSync(path.join(ROOT_DIR, 'fixtures', 'corpus', file)));
      const { document: imported } = readDocument(bytes);
      const { pmDoc, ctx } = documentToPm(imported);
      const roundTripped = pmToDocument(pmDoc, ctx);

      // Every untouched block must keep identical text and opaque metadata.
      expect(roundTripped.body.length).toBe(imported.body.length);
      expect(documentPlainText(roundTripped)).toBe(documentPlainText(imported));
      expect(roundTripped.opaqueParts?.length ?? 0).toBe(imported.opaqueParts?.length ?? 0);
      expect(roundTripped.footnotes.length).toBe(imported.footnotes.length);
      expect(roundTripped.comments.length).toBe(imported.comments.length);

      // Untouched paragraphs must keep exact original reference (including bodyXml / pPrRawXml).
      imported.body.forEach((origBlock, idx) => {
        if (origBlock.type === 'paragraph') {
          expect(roundTripped.body[idx]).toBe(origBlock);
        }
      });

      // Serializing back to .docx must succeed cleanly.
      const written = writeDocument(roundTripped);
      expect(written.bytes.byteLength).toBeGreaterThan(1000);
    }
  });

  it('updates only an edited paragraph while keeping all neighboring paragraphs verbatim', () => {
    const base = documentFromPlainText('Ligne un\nLigne deux\nLigne trois');
    const p1 = base.body[1] as Paragraph;
    const withRaw: Paragraph = {
      ...p1,
      bodyXml: '<w:r><w:t>Ligne deux</w:t></w:r>',
      pPrRawXml: '<w:pPr><w:jc w:val="center"/></w:pPr>',
    };
    const doc = { ...base, body: [base.body[0]!, withRaw, base.body[2]!] };
    const { pmDoc, ctx } = documentToPm(doc);

    // Edit only paragraph 0 by appending " modifié" with bold mark.
    const editedChildren = [
      pageforgeSchema.nodes.paragraph!.create(
        pmDoc.child(0).attrs,
        [
          pageforgeSchema.text('Ligne un '),
          pageforgeSchema.text('modifié', [pageforgeSchema.marks.bold!.create()]),
        ],
      ),
      pmDoc.child(1),
      pmDoc.child(2),
    ];
    const editedPm = pageforgeSchema.nodes.doc!.create(null, editedChildren);
    const out = pmToDocument(editedPm, ctx);

    const out0 = out.body[0] as Paragraph;
    expect(out0.runs.map((r) => r.text).join('')).toBe('Ligne un modifié');
    expect(out0.runs.some((r) => r.text === 'modifié' && r.bold === true)).toBe(true);
    // Paragraph 1 was NOT edited so its original object and bodyXml survive intact!
    expect(out.body[1]).toBe(withRaw);
    expect((out.body[1] as Paragraph).bodyXml).toBe('<w:r><w:t>Ligne deux</w:t></w:r>');
  });

  it('round-trips multi-level nested lists, tracked changes marks, and word-span comments', () => {
    const base = documentFromPlainText('Introduction');
    const nestedListDoc = {
      ...base,
      body: [
        {
          type: 'paragraph' as const,
          styleId: 'Normal',
          list: { type: 'bullet' as const, level: 2 },
          runs: [{ text: 'Sous-élément niveau 3' }],
        },
        {
          type: 'paragraph' as const,
          styleId: 'Normal',
          runs: [
            { text: 'Mot ' },
            { text: '', commentRef: { id: 'c1', edge: 'start' as const } },
            { text: 'commenté', bold: true },
            { text: '', commentRef: { id: 'c1', edge: 'end' as const } },
            { text: '', commentRef: { id: 'c1', edge: 'ref' as const } },
            { text: ' et ' },
            { text: 'ajout', revisionId: 'ins1' },
            { text: 'retrait', revisionId: 'del1' },
          ],
        },
      ],
      comments: [
        {
          id: 'c1',
          author: 'Ada',
          dateIso: '2026-12-09T10:00:00.000Z',
          blocks: [{ type: 'paragraph' as const, runs: [{ text: 'À relire' }] }],
          startBlock: 1,
          endBlock: 1,
        },
      ],
      revisions: [
        {
          id: 'ins1',
          kind: 'insert' as const,
          author: 'Ada',
          dateIso: '2026-12-09T10:00:00.000Z',
          blockIndex: 1,
          text: 'ajout',
          status: 'pending' as const,
        },
        {
          id: 'del1',
          kind: 'delete' as const,
          author: 'Ada',
          dateIso: '2026-12-09T10:00:00.000Z',
          blockIndex: 1,
          text: 'retrait',
          status: 'pending' as const,
        },
      ],
    };

    const { pmDoc, ctx } = documentToPm(nestedListDoc);
    expect(pmDoc.child(0).attrs.listType).toBe('bullet');
    expect(pmDoc.child(0).attrs.listLevel).toBe(2);

    // Force serialization of paragraph 1 by clearing its signature cache to verify mark reconstruction.
    ctx.paragraphsByUid.clear();
    const rebuilt = pmToDocument(pmDoc, ctx);
    const p0 = rebuilt.body[0] as Paragraph;
    const p1 = rebuilt.body[1] as Paragraph;
    expect(p0.list).toMatchObject({ type: 'bullet', level: 2 });
    expect(extractCommentExcerpt(rebuilt, 'c1')).toBe('commenté');
    expect(p1.runs.some((r) => r.revisionId === 'ins1' && r.text === 'ajout')).toBe(true);
    expect(p1.runs.some((r) => r.revisionId === 'del1' && r.text === 'retrait')).toBe(true);

    // Accepting all revisions keeps 'ajout' and drops 'retrait'; rejecting does the inverse.
    const accepted = acceptAllRevisions(rebuilt);
    expect(documentPlainText(accepted)).toContain('ajout');
    expect(documentPlainText(accepted)).not.toContain('retrait');

    const rejected = rejectAllRevisions(rebuilt);
    expect(documentPlainText(rejected)).not.toContain('ajout');
    expect(documentPlainText(rejected)).toContain('retrait');
  });

  it('sanitizes pasted HTML against XSS and dangerous link schemes while keeping rich structure', () => {
    const dirty =
      '<!--[if gte mso 9]><xml>Word</xml><![endif]-->' +
      '<style>body{color:red}</style>' +
      '<script>alert(1)</script>' +
      '<h1 onclick="evil()">Titre</h1>' +
      '<p><strong>Gras</strong> et <a href="javascript:alert(2)">piège</a> et <a href="https://pageforge.local/doc">valide</a></p>' +
      '<iframe src="https://evil.example"></iframe>';

    const clean = sanitizePastedHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<style');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('<!--[if');
    expect(clean).toContain('<h1>Titre</h1>');
    expect(clean).toContain('<strong>Gras</strong>');
    expect(clean).toContain('https://pageforge.local/doc');

    expect(sanitizeLinkHref('https://example.org')).toBe('https://example.org');
    expect(sanitizeLinkHref('mailto:a@b.fr')).toBe('mailto:a@b.fr');
    expect(sanitizeLinkHref('#section1')).toBe('#section1');
    expect(sanitizeLinkHref('javascript:alert(1)')).toBeNull();
    expect(sanitizeLinkHref('data:text/html,<script>1</script>')).toBeNull();
  });

  it('round-trips Palier 4 vertical merges (vMerge <-> rowspan), table row flags, borders, and paragraph layout attrs', () => {
    const base = documentFromPlainText('Titre');
    const doc = {
      ...base,
      body: [
        {
          type: 'paragraph' as const,
          styleId: 'Heading1',
          keepNext: true,
          keepLines: true,
          border: 'box' as const,
          shading: 'F1F5F9',
          spacing: { before: 240, after: 120 },
          runs: [{ text: 'Encadré' }],
        },
        {
          type: 'table' as const,
          borderStyle: 'horizontal' as const,
          borderColor: '1D4ED8',
          borderKind: 'double' as const,
          borderSizePt: 1,
          rows: [
            {
              isHeader: true,
              cantSplit: true,
              cells: [
                { blocks: [{ type: 'paragraph' as const, runs: [{ text: 'Groupe' }] }] },
                { blocks: [{ type: 'paragraph' as const, runs: [{ text: 'Valeur' }] }] },
              ],
            },
            {
              cells: [
                { blocks: [{ type: 'paragraph' as const, runs: [{ text: 'Fusionné' }] }], vMerge: 'restart' as const },
                { blocks: [{ type: 'paragraph' as const, runs: [{ text: '1' }] }] },
              ],
            },
            {
              cells: [
                { blocks: [{ type: 'paragraph' as const, runs: [{ text: '' }] }], vMerge: 'continue' as const },
                { blocks: [{ type: 'paragraph' as const, runs: [{ text: '2' }] }] },
              ],
            },
          ],
        },
      ],
    };

    const { pmDoc, ctx } = documentToPm(doc);
    // In ProseMirror, row 1 cell 0 must have rowspan=2 and row 2 must omit the covered cell.
    const pmTable = pmDoc.child(1);
    expect(pmTable.child(0).attrs.isHeader).toBe(true);
    expect(pmTable.child(0).attrs.cantSplit).toBe(true);
    expect(pmTable.child(1).child(0).attrs.rowspan).toBe(2);
    expect(pmTable.child(2).childCount).toBe(1);

    // Force full reconstruction (simulating a user edit inside the table & paragraph).
    ctx.paragraphsByUid.clear();
    ctx.tablesByUid.clear();
    const rebuilt = pmToDocument(pmDoc, ctx);
    const p0 = rebuilt.body[0] as Paragraph;
    expect(p0.keepNext).toBe(true);
    expect(p0.keepLines).toBe(true);
    expect(p0.border).toBe('box');
    expect(p0.shading).toBe('F1F5F9');

    const tbl = rebuilt.body[1];
    expect(tbl?.type).toBe('table');
    if (tbl?.type === 'table') {
      expect(tbl.borderStyle).toBe('horizontal');
      expect(tbl.borderColor).toBe('1D4ED8');
      expect(tbl.borderKind).toBe('double');
      expect(tbl.rows[0]?.isHeader).toBe(true);
      expect(tbl.rows[0]?.cantSplit).toBe(true);
      expect(tbl.rows[1]?.cells[0]?.vMerge).toBe('restart');
      expect(tbl.rows[1]?.cells[0]?.rowSpan).toBe(2);
      expect(tbl.rows[2]?.cells[0]?.vMerge).toBe('continue');
      expect(tbl.rows[2]?.cells).toHaveLength(2);
    }
  });
});
