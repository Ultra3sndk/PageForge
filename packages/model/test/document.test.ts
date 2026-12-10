import { describe, expect, it } from 'vitest';

import {
  addComment,
  addFootnote,
  addIndexMark,
  addRevision,
  addSection,
  addTableColumn,
  addTableRow,
  applyDocumentTheme,
  applyTablePreset,
  collectHeadings,
  computeHeadingNumbers,
  createDocumentFromTemplate,
  createEmptyDocument,
  createHistory,
  deleteComment,
  deleteStyle,
  DOCUMENT_SCHEMA_VERSION,
  DOCUMENT_TEMPLATES,
  DOCUMENT_THEMES,
  documentFromPlainText,
  documentPlainText,
  documentStats,
  ensureHeaderFooter,
  evaluateIfField,
  evaluateStyleRef,
  evaluateTableFormula,
  findInDocument,
  formatParagraphRange,
  formatParagraphRuns,
  insertBlock,
  insertChart,
  insertHeaderFooterField,
  mergeTableCellsRight,
  paginateDocument,
  pushHistory,
  redo,
  removeBlock,
  removeTableColumn,
  removeTableRow,
  replaceAllInDocument,
  replaceMatchInDocument,
  resolveStyleChain,
  setHeaderFooterModes,
  setParagraphAlign,
  setParagraphStyle,
  setTableCellShading,
  sortTableByColumn,
  splitTableCell,
  toggleTableRowFlag,
  transformTextCase,
  undo,
  updateAllFields,
  updateChart,
  updateFootnoteText,
  upsertStyle,
  updateHeaderFooterText,
  updateParagraphTextPreservingRuns,
  updateTableCellText,
  type Paragraph,
  type Table,
} from '../src/index.js';

describe('DocumentModel', () => {
  it('starts with one empty paragraph and built-in styles', () => {
    const doc = createEmptyDocument('Demo');
    expect(doc.meta.title).toBe('Demo');
    expect(doc.body).toHaveLength(1);
    expect(doc.body[0]?.type).toBe('paragraph');
    expect(doc.styles.some((s) => s.id === 'Heading1')).toBe(true);
    expect(doc.sections[0]?.pageSetup.orientation).toBe('portrait');
  });

  it('round-trips plain text lines', () => {
    const doc = documentFromPlainText('Hello\nWorld');
    expect(documentPlainText(doc)).toBe('Hello\nWorld');
  });

  it('applies style, align and run formatting', () => {
    let doc = documentFromPlainText('Title');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = setParagraphAlign(doc, 0, 'center');
    doc = formatParagraphRuns(doc, 0, { bold: true, color: 'C41E3A' });
    const block = doc.body[0];
    expect(block?.type).toBe('paragraph');
    if (block?.type !== 'paragraph') return;
    expect(block.styleId).toBe('Heading1');
    expect(block.align).toBe('center');
    expect(block.runs[0]?.bold).toBe(true);
    expect(block.runs[0]?.color).toBe('C41E3A');
  });

  it('finds and replaces text while preserving run formatting and Unicode case-folding', () => {
    let doc = createEmptyDocument();
    doc = {
      ...doc,
      body: [
        {
          type: 'paragraph',
          runs: [
            { text: 'foo ', bold: true },
            { text: 'bar', link: 'https://example.org' },
            { text: ' foo', italic: true },
            { text: '', noteRef: { kind: 'footnote', id: 'fn-1' } },
          ],
        },
      ],
    };
    expect(findInDocument(doc, 'foo')).toHaveLength(2);
    const result = replaceAllInDocument(doc, 'foo', 'baz');
    expect(result.count).toBe(2);
    expect(documentPlainText(result.document)).toBe('baz bar baz');
    const p = result.document.body[0] as Paragraph;
    expect(p.runs.some((r) => r.bold === true && r.text.includes('baz'))).toBe(true);
    expect(p.runs.some((r) => r.link === 'https://example.org')).toBe(true);
    expect(p.runs.some((r) => r.noteRef?.id === 'fn-1')).toBe(true);

    // Unicode case-folding where toLowerCase() changes string length (İ -> i + U+0307)
    const uni = documentFromPlainText('İstanbul foo');
    const uniMatches = findInDocument(uni, 'foo');
    expect(uniMatches).toHaveLength(1);
    expect(uniMatches[0]?.start).toBe(9);
    const uniRep = replaceAllInDocument(uni, 'foo', 'bar');
    expect(documentPlainText(uniRep.document)).toBe('İstanbul bar');
  });

  it('updates paragraph text without destroying inline formatting or non-text runs', () => {
    const para: Paragraph = {
      type: 'paragraph',
      bodyXml: '<w:p/>',
      runs: [
        { text: 'Hello ', bold: true },
        { text: 'world', italic: true },
        { text: '', noteRef: { kind: 'footnote', id: 'fn-1' } },
      ],
    };
    const updated = updateParagraphTextPreservingRuns(para, 'Hello PageForge');
    expect(updated.runs.map((r) => r.text).join('')).toBe('Hello PageForge');
    expect(updated.bodyXml).toBeUndefined();
    expect(updated.runs[0]?.bold).toBe(true);
    expect(updated.runs.some((r) => r.noteRef?.id === 'fn-1')).toBe(true);
  });

  it('shifts comment/revision/index anchors on insertBlock/removeBlock and guards OOB', () => {
    let doc = documentFromPlainText('A\nB');
    const cm = addComment(doc, { author: 'Ada', text: 'Note', startBlock: 1, endBlock: 1 });
    doc = cm.document;
    doc = addRevision(doc, { kind: 'insert', author: 'Ada', blockIndex: 1, text: '!' });
    doc = addIndexMark(doc, { term: 'B', blockIndex: 1 });

    doc = insertBlock(doc, 0, { type: 'paragraph', runs: [{ text: 'Prepended' }] });
    expect(doc.comments[0]?.startBlock).toBe(2);
    expect(doc.revisions[0]?.blockIndex).toBe(2);
    expect(doc.indexMarks?.[0]?.blockIndex).toBe(2);

    doc = removeBlock(doc, 0);
    expect(doc.comments[0]?.startBlock).toBe(1);
    expect(doc.revisions[0]?.blockIndex).toBe(1);
    expect(doc.indexMarks?.[0]?.blockIndex).toBe(1);

    // Out-of-bounds removeBlock must be a safe no-op.
    const unchanged = removeBlock(doc, 99);
    expect(unchanged.body).toHaveLength(doc.body.length);
  });

  it('undoes and redoes edits via history and enforces limit', () => {
    const initial = documentFromPlainText('a');
    let history = createHistory(initial, 2);
    history = pushHistory(history, documentFromPlainText('b'));
    history = pushHistory(history, documentFromPlainText('c'));
    history = pushHistory(history, documentFromPlainText('d'));
    expect(history.past).toHaveLength(2);
    expect(documentPlainText(history.present)).toBe('d');
    history = undo(history);
    expect(documentPlainText(history.present)).toBe('c');
    history = redo(history);
    expect(documentPlainText(history.present)).toBe('d');
  });

  it('preserves sections 1..N in ensureHeaderFooter and deletes nested comment replies', () => {
    let doc = documentFromPlainText('Body');
    doc = addSection(doc, { orientation: 'landscape' });
    doc = ensureHeaderFooter(doc, 0);
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[1]?.pageSetup.orientation).toBe('landscape');
    expect(doc.sections[0]?.header).toBeDefined();
    expect(doc.sections[0]?.footer).toBeDefined();

    const fn = addFootnote(doc, 'A note', 0);
    doc = fn.document;
    expect(doc.footnotes[0]?.id).toBe(fn.id);
    expect(doc.endnotes).toEqual([]);

    const root = addComment(doc, { author: 'Ada', text: 'Root', startBlock: 0, endBlock: 0 });
    doc = root.document;
    const child = addComment(doc, {
      author: 'Bob',
      text: 'Child',
      startBlock: 0,
      endBlock: 0,
      parentId: root.id,
    });
    doc = child.document;
    const grand = addComment(doc, {
      author: 'Cara',
      text: 'Grandchild',
      startBlock: 0,
      endBlock: 0,
      parentId: child.id,
    });
    doc = grand.document;
    doc = deleteComment(doc, root.id);
    expect(doc.comments).toHaveLength(0);
    const p0 = doc.body[0] as Paragraph;
    expect(p0.runs.some((r) => r.commentRef !== undefined)).toBe(false);
  });

  it('sets schemaVersion, formats intra-paragraph ranges, edits tables & headers, and counts stats', () => {
    const empty = createEmptyDocument('Spec');
    expect(empty.schemaVersion).toBe(DOCUMENT_SCHEMA_VERSION);

    let doc = documentFromPlainText("Bonjour l'équipe PageForge");
    // Format strictly "l'équipe" (offsets 8..16) as bold without affecting neighbours.
    doc = formatParagraphRange(doc, 0, 8, 16, { bold: true });
    const p = doc.body[0] as Paragraph;
    expect(p.runs).toHaveLength(3);
    expect(p.runs[0]).toMatchObject({ text: 'Bonjour ' });
    expect(p.runs[1]).toMatchObject({ text: "l'équipe", bold: true });
    expect(p.runs[2]).toMatchObject({ text: ' PageForge' });

    const stats = documentStats(doc);
    expect(stats.words).toBe(3);
    expect(stats.characters).toBe("Bonjour l'équipe PageForge".length);
    expect(stats.paragraphs).toBe(1);

    // Table editing helpers
    doc = insertBlock(doc, 1, {
      type: 'table',
      rows: [
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: 'A1' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: 'B1' }] }] },
          ],
        },
      ],
    });
    doc = updateTableCellText(doc, 1, 0, 1, 'B1-mod');
    doc = addTableRow(doc, 1);
    doc = addTableColumn(doc, 1);
    let tbl = doc.body[1] as Table;
    expect(tbl.rows).toHaveLength(2);
    expect(tbl.rows[0]?.cells).toHaveLength(3);
    expect(documentPlainText(doc)).toContain('B1-mod');
    doc = removeTableRow(doc, 1, 1);
    doc = removeTableColumn(doc, 1, 2);
    tbl = doc.body[1] as Table;
    expect(tbl.rows).toHaveLength(1);
    expect(tbl.rows[0]?.cells).toHaveLength(2);

    // Header/footer editing helper
    doc = ensureHeaderFooter(doc, 0);
    doc = updateHeaderFooterText(doc, 0, 'header', 'Rapport Q4');
    const hdrP = doc.sections[0]?.header?.blocks[0] as Paragraph;
    expect(hdrP.runs.map((r) => r.text).join('')).toBe('Rapport Q4');
  });

  it('merges, splits, and shades table cells cleanly', () => {
    let doc = createEmptyDocument('TableOps');
    doc = insertBlock(doc, 1, {
      type: 'table',
      rows: [
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Col A' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Col B' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Col C' }] }] },
          ],
        },
      ],
    });
    doc = mergeTableCellsRight(doc, 1, 0, 0);
    let tbl = doc.body[1] as Table;
    expect(tbl.rows[0]?.cells).toHaveLength(2);
    expect(tbl.rows[0]?.cells[0]?.colSpan).toBe(2);
    expect(documentPlainText(doc)).toContain('Col A');
    expect(documentPlainText(doc)).toContain('Col B');

    doc = setTableCellShading(doc, 1, 0, 0, '#e8f1ee');
    tbl = doc.body[1] as Table;
    expect(tbl.rows[0]?.cells[0]?.shading).toBe('E8F1EE');

    doc = setTableCellShading(doc, 1, 0, 0, undefined);
    tbl = doc.body[1] as Table;
    expect(tbl.rows[0]?.cells[0]?.shading).toBeUndefined();

    doc = splitTableCell(doc, 1, 0, 0);
    tbl = doc.body[1] as Table;
    expect(tbl.rows[0]?.cells).toHaveLength(3);
    expect(tbl.rows[0]?.cells[0]?.colSpan).toBeUndefined();
  });

  it('builds rich documents from all built-in templates', () => {
    expect(DOCUMENT_TEMPLATES.map((t) => t.id)).toEqual(['blank', 'letter', 'report', 'cv']);
    for (const tpl of DOCUMENT_TEMPLATES) {
      const doc = createDocumentFromTemplate(tpl.id);
      expect(doc.schemaVersion).toBe(DOCUMENT_SCHEMA_VERSION);
      expect(doc.body.length).toBeGreaterThanOrEqual(1);
    }
    const report = createDocumentFromTemplate('report');
    expect(report.body.some((b) => b.type === 'toc')).toBe(true);
    expect(report.body.some((b) => b.type === 'table')).toBe(true);
    expect(report.sections[0]?.header).toBeDefined();
    expect(report.sections[0]?.footer).toBeDefined();
  });

  it('resolves style inheritance, manages custom styles, and applies document themes', () => {
    let doc = createEmptyDocument('Styles');
    doc = {
      ...doc,
      opaqueParts: [{ path: 'word/styles.xml', dataBase64: 'QQ==' }],
    };
    doc = upsertStyle(doc, {
      id: 'Quote',
      name: 'Citation',
      basedOn: 'Normal',
      run: { italic: true, color: '4A5568' },
      indent: { left: 720 },
    });
    // Editing styles must strip opaque word/styles.xml so edits serialize cleanly.
    expect(doc.opaqueParts?.some((p) => p.path === 'word/styles.xml')).toBe(false);

    const resolved = resolveStyleChain(doc, 'Quote');
    expect(resolved.run?.font).toBe('Calibri'); // inherited from Normal
    expect(resolved.run?.italic).toBe(true);
    expect(resolved.run?.color).toBe('4A5568');

    doc = setParagraphStyle(doc, 0, 'Quote');
    // Built-in styles cannot be deleted.
    expect(deleteStyle(doc, 'Normal').styles.some((s) => s.id === 'Normal')).toBe(true);
    // Deleting custom style resets referencing paragraphs back to Normal.
    doc = deleteStyle(doc, 'Quote');
    expect(doc.styles.some((s) => s.id === 'Quote')).toBe(false);
    expect((doc.body[0] as Paragraph).styleId).toBe('Normal');

    expect(DOCUMENT_THEMES.length).toBeGreaterThanOrEqual(4);
    const themed = applyDocumentTheme(doc, 'editorial');
    expect(themed.docDefaults?.run?.font).toBe('Georgia');
    expect(themed.styles.find((s) => s.id === 'Heading1')?.run?.color).toBe('7A2E2E');
  });

  it('paginates multi-section documents honoring breaks, titlePage, differentOddEven, PAGE/NUMPAGES, and footnotes', () => {
    let doc = documentFromPlainText('Page 1 intro');
    doc = addFootnote(doc, 'Note de page 1', 0).document;
    doc = insertBlock(doc, 1, { type: 'pageBreak' });
    doc = insertBlock(doc, 2, { type: 'paragraph', styleId: 'Normal', runs: [{ text: 'Page 2 suite' }] });
    doc = addSection(doc, { orientation: 'landscape' });
    doc = ensureHeaderFooter(doc, 0);
    doc = setHeaderFooterModes(doc, 0, { titlePage: true, differentOddEven: true });
    doc = {
      ...doc,
      sections: doc.sections.map((s, idx) =>
        idx === 0
          ? {
              ...s,
              headerFirst: { blocks: [{ type: 'paragraph', runs: [{ text: 'Couverture' }] }] },
              headerEven: { blocks: [{ type: 'paragraph', runs: [{ text: 'En-tête pair' }] }] },
              footer: {
                blocks: [
                  {
                    type: 'paragraph',
                    runs: [
                      { text: 'P.' },
                      { text: '', field: { instruction: 'PAGE', result: '1' } },
                      { text: '/' },
                      { text: '', field: { instruction: 'NUMPAGES', result: '1' } },
                    ],
                  },
                ],
              },
              footerFirst: {
                blocks: [{ type: 'paragraph', runs: [{ text: 'Pied page 1' }] }],
              },
              footerEven: {
                blocks: [
                  {
                    type: 'paragraph',
                    runs: [
                      { text: 'Pair ' },
                      { text: '', field: { instruction: 'PAGE', result: '2' } },
                      { text: '/' },
                      { text: '', field: { instruction: 'NUMPAGES', result: '3' } },
                    ],
                  },
                ],
              },
            }
          : s,
      ),
    };

    const pages = paginateDocument(doc);
    expect(pages).toHaveLength(3);
    expect(pages[0]?.pageNumber).toBe(1);
    expect(pages[0]?.totalPages).toBe(3);
    expect(pages[0]?.headerText).toBe('Couverture');
    expect(pages[0]?.footerText).toBe('Pied page 1');
    expect(pages[0]?.footnoteIds).toHaveLength(1);
    expect(pages[1]?.headerText).toBe('En-tête pair');
    expect(pages[1]?.footerText).toBe('Pair 2/3');
    expect(pages[2]?.pageSetup.orientation).toBe('landscape');
  });
});

describe('Drawing helpers', () => {
  it('inserts, wraps and resizes image, shape and text box', async () => {
    const { insertImage, insertShape, insertTextBox, resizeDrawing, setDrawingWrap } = await import(
      '../src/drawing.js'
    );
    let doc = documentFromPlainText('Host');
    doc = insertImage(doc, { at: 1, alt: 'a' });
    doc = insertShape(doc, { at: 2, shapeType: 'rect' });
    doc = insertTextBox(doc, { at: 3, text: 'box' });
    doc = setDrawingWrap(doc, 1, 'square');
    doc = resizeDrawing(doc, 1, 400, 300);
    expect(doc.body.filter((b) => b.type === 'image')).toHaveLength(1);
    expect(doc.body.filter((b) => b.type === 'shape')).toHaveLength(1);
    expect(doc.body.filter((b) => b.type === 'textBox')).toHaveLength(1);
    const img = doc.body.find((b) => b.type === 'image');
    expect(img?.type === 'image' && img.geometry?.wrap).toBe('square');
    expect(img?.type === 'image' && img.widthPx).toBe(400);
    expect(img?.type === 'image' && img.heightPx).toBe(300);
  });
});

describe('Dynamic fields, single-match replace, chart edit & extended stats', () => {
  it('evaluates IF, STYLEREF and table formulas via updateAllFields and supports replaceMatchInDocument', () => {
    expect(evaluateIfField('IF 12 > 5 "Oui" "Non"')).toBe('Oui');
    expect(evaluateIfField('IF "FR" <> "FR" "Diff" "Identique"')).toBe('Identique');

    let doc = documentFromPlainText('Chapitre 1\nalpha beta alpha');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = insertBlock(doc, 2, {
      type: 'paragraph',
      styleId: 'Normal',
      runs: [
        { text: '', field: { instruction: 'STYLEREF "Heading1"', result: '' } },
        { text: ' · ' },
        { text: '', field: { instruction: 'IF 10 >= 10 "Valide" "Rejet"', result: '' } },
      ],
    });
    doc = insertBlock(doc, 3, {
      type: 'table',
      borderStyle: 'outer',
      rows: [
        { cells: [{ blocks: [{ type: 'paragraph', runs: [{ text: '10' }] }] }] },
        { cells: [{ blocks: [{ type: 'paragraph', runs: [{ text: '25' }] }] }] },
        {
          cells: [
            {
              blocks: [
                {
                  type: 'paragraph',
                  runs: [{ text: '', field: { instruction: '=SUM(ABOVE)', result: '' } }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(evaluateStyleRef(doc, 'STYLEREF 1', 2)).toBe('Chapitre 1');
    const tbl = doc.body[3];
    expect(tbl?.type).toBe('table');
    if (tbl?.type === 'table') {
      expect(evaluateTableFormula(tbl, 2, 0, '=SUM(ABOVE)')).toBe('35');
      expect(evaluateTableFormula(tbl, 2, 0, '=AVERAGE(ABOVE)')).toBe('17.5');
      expect(evaluateTableFormula(tbl, 2, 0, '=COUNT(ABOVE)')).toBe('2');
    }

    doc = updateAllFields(doc);
    const pField = doc.body[2] as Paragraph;
    expect(pField.runs[0]?.text).toBe('Chapitre 1');
    expect(pField.runs[2]?.text).toBe('Valide');
    const sumCellPara =
      doc.body[3]?.type === 'table' ? (doc.body[3].rows[2]?.cells[0]?.blocks[0] as Paragraph) : undefined;
    expect(sumCellPara?.runs[0]?.text).toBe('35');

    // Replace only the first match of "alpha"
    const matches = findInDocument(doc, 'alpha', { caseSensitive: true });
    expect(matches).toHaveLength(2);
    doc = replaceMatchInDocument(doc, matches[0]!, 'OMEGA');
    expect((doc.body[1] as Paragraph).runs.map((r) => r.text).join('')).toBe('OMEGA beta alpha');

    // Update chart inline & check extended stats
    doc = insertChart(doc, 4, {
      title: 'Init',
      chartType: 'bar',
      categories: ['A', 'B'],
      series: [{ name: 'S', values: [1, 2] }],
    });
    doc = updateChart(doc, 4, { chartType: 'line', title: 'Evolution' });
    const chart = doc.body[4];
    expect(chart?.type === 'chart' && chart.chartType).toBe('line');
    expect(chart?.type === 'chart' && chart.title).toBe('Evolution');

    const stats = documentStats(doc);
    expect(stats.tables).toBe(1);
    expect(stats.charactersNoSpaces).toBeGreaterThan(0);
    expect(stats.charactersNoSpaces).toBeLessThan(stats.characters);
    expect(stats.readingMinutes).toBeGreaterThanOrEqual(1);
  });

  it('supports Palier 4 case transform, hierarchical heading auto-numbering, keepNext pagination, pro table sorting/presets, footnotes & header/footer fields', () => {
    // 1. French-aware case transformations
    expect(transformTextCase('élégant projet word', 'upper')).toBe('ÉLÉGANT PROJET WORD');
    expect(transformTextCase('BONJOUR ÉTÉ', 'lower')).toBe('bonjour été');
    expect(transformTextCase('rapport annuel d’activité', 'title')).toBe('Rapport Annuel D’Activité');
    expect(transformTextCase('bonjour le monde. deuxième phrase !', 'sentence')).toBe(
      'Bonjour le monde. Deuxième phrase !',
    );

    // 2. Hierarchical heading auto-numbering (1., 1.1., 1.1.1., 2.) + TOC integration
    let doc = documentFromPlainText('Intro\nContexte\nDétail\nConclusion');
    doc = { ...doc, autoNumberHeadings: true };
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = setParagraphStyle(doc, 1, 'Heading2');
    doc = setParagraphStyle(doc, 2, 'Heading3');
    doc = setParagraphStyle(doc, 3, 'Heading1');
    const nums = computeHeadingNumbers(doc);
    expect(nums.get(0)).toBe('1.');
    expect(nums.get(1)).toBe('1.1.');
    expect(nums.get(2)).toBe('1.1.1.');
    expect(nums.get(3)).toBe('2.');
    const headings = collectHeadings(doc, 3);
    expect(headings.map((h) => h.text)).toEqual([
      '1. Intro',
      '1.1. Contexte',
      '1.1.1. Détail',
      '2. Conclusion',
    ]);

    // 3. Pagination honors keepNext to prevent orphan headings
    const keepDoc = {
      ...documentFromPlainText('Filler\nHeading\nFollowing'),
      body: [
        { type: 'paragraph' as const, styleId: 'Normal', runs: [{ text: 'Filler' }] },
        { type: 'paragraph' as const, styleId: 'Heading1', keepNext: true, runs: [{ text: 'Heading' }] },
        { type: 'paragraph' as const, styleId: 'Normal', runs: [{ text: 'Following' }] },
      ],
    };
    const heights = new Map<number, number>([
      [0, 820],
      [1, 40],
      [2, 120],
    ]);
    const slices = paginateDocument(keepDoc, heights);
    expect(slices).toHaveLength(2);
    expect(slices[0]?.blockIndices).toEqual([0]);
    expect(slices[1]?.blockIndices).toEqual([1, 2]);

    // 4. Pro table sorting (preserves header rows, smart numeric + French sorting), row flags & presets
    let tblDoc = createEmptyDocument('TablesPro');
    tblDoc = insertBlock(tblDoc, 1, {
      type: 'table',
      rows: [
        {
          isHeader: true,
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Produit' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Prix' }] }] },
          ],
        },
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Zèbre' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '120,50 €' }] }] },
          ],
        },
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Abricot' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '19,90 €' }] }] },
          ],
        },
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: 'Éclair' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '45 €' }] }] },
          ],
        },
      ],
    });
    // Sort by numeric column 1 ascending (header row stays at index 0)
    const sortedNum = sortTableByColumn(tblDoc, 1, 1, 'asc');
    const tNum = sortedNum.body[1] as Table;
    expect(tNum.rows.map((r) => (r.cells[0]?.blocks[0] as Paragraph).runs[0]?.text)).toEqual([
      'Produit',
      'Abricot',
      'Éclair',
      'Zèbre',
    ]);
    // Sort by text column 0 descending
    const sortedTxt = sortTableByColumn(tblDoc, 1, 0, 'desc');
    const tTxt = sortedTxt.body[1] as Table;
    expect(tTxt.rows.map((r) => (r.cells[0]?.blocks[0] as Paragraph).runs[0]?.text)).toEqual([
      'Produit',
      'Zèbre',
      'Éclair',
      'Abricot',
    ]);
    // Toggle row flags + apply Sapphire table preset
    const flagged = toggleTableRowFlag(tblDoc, 1, 1, 'cantSplit');
    expect((flagged.body[1] as Table).rows[1]?.cantSplit).toBe(true);
    const styled = applyTablePreset(flagged.body[1] as Table, 'sapphire-header');
    expect(styled.borderStyle).toBe('horizontal');
    expect(styled.borderColor).toBe('1D4ED8');
    expect(styled.rows[0]?.isHeader).toBe(true);
    expect(styled.rows[0]?.cells[0]?.shading).toBe('1E3A8A');

    // 5. Inline footnote text editing & header/footer live field insertion
    const fnAdded = addFootnote(tblDoc, 'Note initiale', 0);
    const fnUpdated = updateFootnoteText(fnAdded.document, fnAdded.id, 'Note mise à jour');
    expect((fnUpdated.footnotes[0]?.blocks[0] as Paragraph).runs[0]?.text).toBe('Note mise à jour');
    const withPageField = insertHeaderFooterField(fnUpdated, 0, 'footer', 'page');
    const footPara = withPageField.sections[0]?.footer?.blocks[0] as Paragraph;
    expect(footPara.runs.some((r) => r.field?.instruction === 'PAGE')).toBe(true);
  });
});
