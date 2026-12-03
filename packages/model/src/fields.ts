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
