/**
 * Mail merge, form fields, equations and charts — model helpers.
 */

import { insertBlock } from './document.js';
import { linearToOmml } from './omml.js';
import type {
  ChartBlock,
  DocumentModel,
  EquationBlock,
  FormFieldBlock,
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
  const run: Run = {
    text: `«${fieldName}»`,
    field: { instruction: `MERGEFIELD ${fieldName}`, result: `«${fieldName}»`, dirty: true },
  };
  const next = [...doc.body];
  next[paragraphIndex] = { ...block, runs: [...block.runs, run] };
  return { ...doc, body: next };
}

/** Merges the active record into a copy of the document (result fields filled). */
export function mergeActiveRecord(doc: DocumentModel): DocumentModel {
  const merge = doc.mailMerge;
  if (merge === undefined) return doc;
  const record = merge.records[merge.activeRecord ?? 0];
  if (record === undefined) return doc;
  const body = doc.body.map((block) => {
    if (block.type !== 'paragraph') return block;
    const runs = block.runs.map((run) => {
      if (run.field?.instruction.startsWith('MERGEFIELD ') !== true) return run;
      const name = run.field.instruction.slice('MERGEFIELD '.length).trim();
      const value = record[name] ?? '';
      return {
        ...run,
        text: value,
        field: { ...run.field, result: value, dirty: false },
      };
    });
    return { ...block, runs };
  });
  return { ...doc, body };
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

/** Evaluates PAGE / NUMPAGES / DATE field results for display. */
export function evaluateSimpleField(
  instruction: string,
  ctx: { page: number; pages: number; nowIso?: string },
): string {
  const upper = instruction.trim().toUpperCase();
  if (upper === 'PAGE') return String(ctx.page);
  if (upper === 'NUMPAGES') return String(ctx.pages);
  if (upper.startsWith('DATE')) return (ctx.nowIso ?? new Date().toISOString()).slice(0, 10);
  if (upper.startsWith('TIME')) return (ctx.nowIso ?? new Date().toISOString()).slice(11, 19);
  if (upper.startsWith('TITLE')) return '';
  return instruction;
}

/** Refreshes PAGE/NUMPAGES in header/footer paragraphs. */
export function refreshPageFields(doc: DocumentModel, page = 1, pages = 1): DocumentModel {
  const patchHf = (blocks: DocumentModel['body']): DocumentModel['body'] =>
    blocks.map((block) => {
      if (block.type !== 'paragraph') return block;
      const runs = block.runs.map((run) => {
        if (run.field === undefined) return run;
        const result = evaluateSimpleField(run.field.instruction, { page, pages });
        if (result === run.field.instruction && run.field.result !== undefined) return run;
        return { ...run, text: result || run.text, field: { ...run.field, result, dirty: false } };
      });
      return { ...block, runs } satisfies Paragraph;
    });

  const sections = doc.sections.map((section) => ({
    ...section,
    header: section.header !== undefined ? { blocks: patchHf(section.header.blocks) } : undefined,
    footer: section.footer !== undefined ? { blocks: patchHf(section.footer.blocks) } : undefined,
    headerFirst:
      section.headerFirst !== undefined
        ? { blocks: patchHf(section.headerFirst.blocks) }
        : undefined,
    footerFirst:
      section.footerFirst !== undefined
        ? { blocks: patchHf(section.footerFirst.blocks) }
        : undefined,
    headerEven:
      section.headerEven !== undefined ? { blocks: patchHf(section.headerEven.blocks) } : undefined,
    footerEven:
      section.footerEven !== undefined ? { blocks: patchHf(section.footerEven.blocks) } : undefined,
  }));
  return { ...doc, sections };
}
