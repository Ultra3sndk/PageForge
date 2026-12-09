/**
 * Mail merge, form fields, equations and charts — model helpers.
 */

import { insertBlock } from './document.js';
import { linearToOmml } from './omml.js';
import type {
  Block,
  ChartBlock,
  DocumentModel,
  EquationBlock,
  FormFieldBlock,
  HeaderFooter,
  MailMerge,
  Paragraph,
  Run,
  Table,
} from './types.js';

/** Attaches a mail-merge data source. */
export function setMailMerge(doc: DocumentModel, merge: MailMerge): DocumentModel {
  return { ...doc, mailMerge: merge };
}

/** Inserts a MERGEFIELD run into a paragraph. */
export function insertMergeField(
  doc: DocumentModel,
  paragraphIndex: number,
  fieldName: string,
): DocumentModel {
  const block = doc.body[paragraphIndex];
  if (block === undefined || block.type !== 'paragraph') return doc;
  const safeName = fieldName.replace(/"/g, '');
  const formattedName = /\s/.test(safeName) ? `"${safeName}"` : safeName;
  const run: Run = {
    text: `«${fieldName}»`,
    field: { instruction: `MERGEFIELD ${formattedName}`, result: `«${fieldName}»`, dirty: true },
  };
  const next = [...doc.body];
  next[paragraphIndex] = {
    ...block,
    runs: [...block.runs, run],
    bodyXml: undefined,
    rawRels: undefined,
  };
  return { ...doc, body: next };
}

/** Extracts the target field name from a MERGEFIELD instruction (handles quotes and switches). */
function parseMergeFieldName(instruction: string): string | undefined {
  const m = /^\s*MERGEFIELD\s+(?:"([^"]+)"|([^\s\\]+))/i.exec(instruction);
  return m?.[1] ?? m?.[2];
}

function mapBlocksDeep(blocks: Block[], fn: (p: Paragraph) => Paragraph): Block[] {
  return blocks.map((block): Block => {
    if (block.type === 'paragraph') return fn(block);
    if (block.type === 'table') {
      return {
        ...block,
        rows: block.rows.map((row) => ({
          ...row,
          cells: row.cells.map((cell) => ({
            ...cell,
            blocks: mapBlocksDeep(cell.blocks, fn),
          })),
        })),
      };
    }
    if (block.type === 'textBox') {
      return { ...block, blocks: mapBlocksDeep(block.blocks, fn) };
    }
    return block;
  });
}

function mapHeaderFooter(
  hf: HeaderFooter | undefined,
  fn: (p: Paragraph) => Paragraph,
): HeaderFooter | undefined {
  if (hf === undefined) return undefined;
  return { blocks: mapBlocksDeep(hf.blocks, fn) };
}

/** Merges the active record into a copy of the document (body, tables, textBoxes, headers/footers). */
export function mergeActiveRecord(doc: DocumentModel): DocumentModel {
  const merge = doc.mailMerge;
  if (merge === undefined) return doc;
  const record = merge.records[merge.activeRecord ?? 0];
  if (record === undefined) return doc;

  const mergeParagraph = (block: Paragraph): Paragraph => {
    let changed = false;
    const runs = block.runs.map((run) => {
      if (run.field === undefined) return run;
      const name = parseMergeFieldName(run.field.instruction);
      if (name === undefined) return run;
      changed = true;
      const value = record[name] ?? '';
      return {
        ...run,
        text: value,
        field: { ...run.field, result: value, dirty: false },
      };
    });
    if (!changed) return block;
    return { ...block, runs, bodyXml: undefined, rawRels: undefined };
  };

  const body = mapBlocksDeep(doc.body, mergeParagraph);
  const sections = doc.sections.map((section) => ({
    ...section,
    header: mapHeaderFooter(section.header, mergeParagraph),
    footer: mapHeaderFooter(section.footer, mergeParagraph),
    headerFirst: mapHeaderFooter(section.headerFirst, mergeParagraph),
    footerFirst: mapHeaderFooter(section.footerFirst, mergeParagraph),
    headerEven: mapHeaderFooter(section.headerEven, mergeParagraph),
    footerEven: mapHeaderFooter(section.footerEven, mergeParagraph),
  }));
  return { ...doc, body, sections };
}

/** Produces one document per mail-merge record. */
export function mergeAllRecords(doc: DocumentModel): DocumentModel[] {
  const merge = doc.mailMerge;
  if (merge === undefined) return [doc];
  return merge.records.map((_, index) =>
    mergeActiveRecord({ ...doc, mailMerge: { ...merge, activeRecord: index } }),
  );
}

/** Inserts a form field block. */
export function insertFormField(
  doc: DocumentModel,
  at: number,
  field: Omit<FormFieldBlock, 'type'>,
): DocumentModel {
  return insertBlock(doc, at, { type: 'formField', enabled: true, ...field });
}

/** Sets a form field value by name. */
export function setFormFieldValue(
  doc: DocumentModel,
  name: string,
  value: string | boolean,
): DocumentModel {
  const body = doc.body.map((block) => {
    if (block.type !== 'formField' || block.name !== name) return block;
    return { ...block, value };
  });
  return { ...doc, body };
}

/** Inserts an equation. */
export function insertEquation(doc: DocumentModel, at: number, linear: string): DocumentModel {
  const block: EquationBlock = { type: 'equation', linear, omml: linearToOmml(linear) };
  return insertBlock(doc, at, block);
}

/** Inserts a chart. */
export function insertChart(
  doc: DocumentModel,
  at: number,
  chart: Omit<ChartBlock, 'type'>,
): DocumentModel {
  return insertBlock(doc, at, { type: 'chart', ...chart });
}

/** Updates an existing chart block in place (title, kind, categories, series). */
export function updateChart(
  doc: DocumentModel,
  blockIndex: number,
  patch: Partial<Omit<ChartBlock, 'type'>>,
): DocumentModel {
  const block = doc.body[blockIndex];
  if (block === undefined || block.type !== 'chart') return doc;
  const nextBody = doc.body.map((b, i) =>
    i === blockIndex ? ({ ...block, ...patch } as ChartBlock) : b,
  );
  return { ...doc, body: nextBody };
}

function tokenizeFieldArgs(input: string): string[] {
  const tokens: string[] = [];
  const re = /"([^"]*)"|([^\s]+)/g;
  let m: RegExpExecArray | null = re.exec(input);
  while (m !== null) {
    tokens.push(m[1] !== undefined ? m[1] : (m[2] ?? ''));
    m = re.exec(input);
  }
  return tokens;
}

/**
 * Evaluates a Word `IF` field: `IF left op right "then" ["else"]`.
 * Supports `=`, `==`, `<>`, `!=`, `<`, `>`, `<=`, `>=` for numbers and strings.
 */
export function evaluateIfField(instruction: string): string | undefined {
  const trimmed = instruction.trim();
  if (!/^IF\s+/i.test(trimmed)) return undefined;
  const tokens = tokenizeFieldArgs(trimmed.replace(/^IF\s+/i, ''));
  if (tokens.length < 4) return undefined;
  const [leftRaw, op, rightRaw, thenVal, elseVal = ''] = tokens;
  if (leftRaw === undefined || op === undefined || rightRaw === undefined || thenVal === undefined) {
    return undefined;
  }
  const leftNum = Number(leftRaw.replace(',', '.'));
  const rightNum = Number(rightRaw.replace(',', '.'));
  const bothNum =
    leftRaw.trim() !== '' &&
    rightRaw.trim() !== '' &&
    Number.isFinite(leftNum) &&
    Number.isFinite(rightNum);

  let ok: boolean;
  if (op === '=' || op === '==') ok = bothNum ? leftNum === rightNum : leftRaw === rightRaw;
  else if (op === '<>' || op === '!=') ok = bothNum ? leftNum !== rightNum : leftRaw !== rightRaw;
  else if (op === '<') ok = bothNum ? leftNum < rightNum : leftRaw < rightRaw;
  else if (op === '>') ok = bothNum ? leftNum > rightNum : leftRaw > rightRaw;
  else if (op === '<=') ok = bothNum ? leftNum <= rightNum : leftRaw <= rightRaw;
  else if (op === '>=') ok = bothNum ? leftNum >= rightNum : leftRaw >= rightRaw;
  else return undefined;

  return ok ? thenVal : elseVal;
}

/**
 * Evaluates a Word `STYLEREF` field (`STYLEREF "Heading1"` or `STYLEREF 1`),
 * returning the text of the nearest preceding (or first) paragraph matching the style.
 */
export function evaluateStyleRef(
  doc: DocumentModel,
  instruction: string,
  upToBlockIndex: number,
): string | undefined {
  const m = /^\s*STYLEREF\s+(?:"([^"]+)"|([^\s\\]+))/i.exec(instruction);
  const rawTarget = m?.[1] ?? m?.[2];
  if (rawTarget === undefined || rawTarget.trim() === '') return undefined;

  const targetNorm = rawTarget.trim().toLowerCase();
  const numericLevel = /^[1-9]$/.test(targetNorm) ? Number.parseInt(targetNorm, 10) : null;
  const matchesStyle = (p: Paragraph): boolean => {
    const sid = (p.styleId ?? 'Normal').toLowerCase();
    if (numericLevel !== null) {
      return sid === `heading${String(numericLevel)}` || sid === `titre${String(numericLevel)}`;
    }
    if (sid === targetNorm) return true;
    const style = doc.styles.find((s) => s.id.toLowerCase() === sid);
    return style?.name.toLowerCase() === targetNorm;
  };

  const paraText = (p: Paragraph): string => p.runs.map((r) => r.text).join('').trim();
  const limit = Math.min(upToBlockIndex, doc.body.length - 1);
  for (let i = limit; i >= 0; i -= 1) {
    const b = doc.body[i];
    if (b?.type === 'paragraph' && matchesStyle(b)) return paraText(b);
  }
  for (let i = Math.max(0, limit + 1); i < doc.body.length; i += 1) {
    const b = doc.body[i];
    if (b?.type === 'paragraph' && matchesStyle(b)) return paraText(b);
  }
  return '';
}

function extractCellNumber(cell: Table['rows'][number]['cells'][number]): number | null {
  const txt = cell.blocks
    .filter((b): b is Paragraph => b.type === 'paragraph')
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join(' ')
    .trim()
    .replace(/\s+/g, '')
    .replace(/,/g, '.');
  if (txt === '') return null;
  const m = /^-?\d+(?:\.\d+)?/.exec(txt);
  if (m === null) return null;
  const num = Number.parseFloat(m[0]);
  return Number.isFinite(num) ? num : null;
}

/**
 * Evaluates a Word table formula (`=SUM(ABOVE)`, `=AVERAGE(LEFT)`, `=COUNT(ABOVE)`,
 * `=MIN(ABOVE)`, `=MAX(LEFT)`).
 */
export function evaluateTableFormula(
  table: Table,
  rowIndex: number,
  colIndex: number,
  instruction: string,
): string | undefined {
  const m = /^\s*=\s*(SUM|AVERAGE|COUNT|MIN|MAX)\s*\(\s*(ABOVE|LEFT)\s*\)/i.exec(instruction);
  if (m?.[1] === undefined || m[2] === undefined) return undefined;
  const fn = m[1].toUpperCase();
  const dir = m[2].toUpperCase();

  const values: number[] = [];
  if (dir === 'ABOVE') {
    for (let r = 0; r < rowIndex; r += 1) {
      const cell = table.rows[r]?.cells[colIndex];
      if (cell !== undefined) {
        const n = extractCellNumber(cell);
        if (n !== null) values.push(n);
      }
    }
  } else {
    const row = table.rows[rowIndex];
    if (row !== undefined) {
      for (let c = 0; c < colIndex; c += 1) {
        const cell = row.cells[c];
        if (cell !== undefined) {
          const n = extractCellNumber(cell);
          if (n !== null) values.push(n);
        }
      }
    }
  }

  let out = 0;
  if (fn === 'SUM') out = values.reduce((a, b) => a + b, 0);
  else if (fn === 'COUNT') out = values.length;
  else if (fn === 'AVERAGE') out = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  else if (fn === 'MIN') out = values.length > 0 ? Math.min(...values) : 0;
  else if (fn === 'MAX') out = values.length > 0 ? Math.max(...values) : 0;

  return Number.isInteger(out) ? String(out) : String(Math.round(out * 100) / 100);
}

/** Evaluates dynamic `IF`, `STYLEREF` and table formula (`=SUM/AVERAGE/COUNT/MIN/MAX`) fields across the document. */
export function evaluateDynamicFields(doc: DocumentModel): DocumentModel {
  const evalParagraph = (
    p: Paragraph,
    blockIndex: number,
    tableCtx?: { table: Table; rowIndex: number; colIndex: number },
  ): Paragraph => {
    let changed = false;
    const runs = p.runs.map((run) => {
      if (run.field === undefined) return run;
      const instr = run.field.instruction;
      let next: string | undefined;
      if (tableCtx !== undefined && /^\s*=/.test(instr)) {
        next = evaluateTableFormula(tableCtx.table, tableCtx.rowIndex, tableCtx.colIndex, instr);
      }
      if (next === undefined) next = evaluateIfField(instr);
      if (next === undefined) next = evaluateStyleRef(doc, instr, blockIndex);
      if (next === undefined) return run;
      changed = true;
      return { ...run, text: next, field: { ...run.field, result: next, dirty: false } };
    });
    if (!changed) return p;
    return { ...p, runs, bodyXml: undefined, rawRels: undefined };
  };

  let anyChanged = false;
  const nextBody = doc.body.map((block, blockIndex): Block => {
    if (block.type === 'paragraph') {
      const updated = evalParagraph(block, blockIndex);
      if (updated !== block) anyChanged = true;
      return updated;
    }
    if (block.type === 'table') {
      let tblChanged = false;
      const nextRows = block.rows.map((row, rowIndex) => ({
        ...row,
        cells: row.cells.map((cell, colIndex) => ({
          ...cell,
          blocks: cell.blocks.map((inner) => {
            if (inner.type !== 'paragraph') return inner;
            const updated = evalParagraph(inner, blockIndex, {
              table: block,
              rowIndex,
              colIndex,
            });
            if (updated !== inner) tblChanged = true;
            return updated;
          }),
        })),
      }));
      if (tblChanged) {
        anyChanged = true;
        return { ...block, rows: nextRows };
      }
    }
    return block;
  });

  return anyChanged ? { ...doc, body: nextBody } : doc;
}

/** Evaluates PAGE / NUMPAGES / DATE / TIME / TITLE field results for display. */
export function evaluateSimpleField(
  instruction: string,
  ctx: { page: number; pages: number; nowIso?: string; title?: string },
): string {
  const keyword = instruction.trim().split(/[\s\\]/)[0]?.toUpperCase() ?? '';
  if (keyword === 'PAGE') return String(ctx.page);
  if (keyword === 'NUMPAGES') return String(ctx.pages);
  if (keyword === 'DATE') return (ctx.nowIso ?? new Date().toISOString()).slice(0, 10);
  if (keyword === 'TIME') return (ctx.nowIso ?? new Date().toISOString()).slice(11, 19);
  if (keyword === 'TITLE') return ctx.title ?? '';
  return instruction;
}

/** Refreshes PAGE/NUMPAGES/DATE/TIME/TITLE in header/footer paragraphs (including tables). */
export function refreshPageFields(doc: DocumentModel, page = 1, pages = 1): DocumentModel {
  const patchPara = (block: Paragraph): Paragraph => {
    let changed = false;
    const runs = block.runs.map((run) => {
      if (run.field === undefined) return run;
      const result = evaluateSimpleField(run.field.instruction, {
        page,
        pages,
        title: doc.meta.title,
      });
      if (result === run.field.instruction && run.field.result !== undefined) return run;
      changed = true;
      return { ...run, text: result, field: { ...run.field, result, dirty: false } };
    });
    if (!changed) return block;
    return { ...block, runs, bodyXml: undefined, rawRels: undefined };
  };

  const sections = doc.sections.map((section) => ({
    ...section,
    header: mapHeaderFooter(section.header, patchPara),
    footer: mapHeaderFooter(section.footer, patchPara),
    headerFirst: mapHeaderFooter(section.headerFirst, patchPara),
    footerFirst: mapHeaderFooter(section.footerFirst, patchPara),
    headerEven: mapHeaderFooter(section.headerEven, patchPara),
    footerEven: mapHeaderFooter(section.footerEven, patchPara),
  }));
  return { ...doc, sections };
}
