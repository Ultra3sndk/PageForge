/**
 * Structural OOXML validation for PageForge outputs via real DOM parsing.
 * Enforces ECMA-376 CT_SectPr child order and package invariants that Word
 * otherwise rejects or freezes on.
 */

import { unzipSync, strFromU8 } from 'fflate';

import { childElements, descendants, first, localName, parseXml } from './xml.js';

/** ECMA-376 CT_SectPr element order (local names). */
export const SECTPR_CHILD_ORDER: readonly string[] = [
  'headerReference',
  'footerReference',
  'footnotePr',
  'endnotePr',
  'type',
  'pgSz',
  'pgMar',
  'paperSrc',
  'pgBorders',
  'lnNumType',
  'pgNumType',
  'cols',
  'formProt',
  'vAlign',
  'noEndnote',
  'titlePg',
  'textDirection',
  'bidi',
  'rtlGutter',
  'docGrid',
  'printerSettings',
  'sectPrChange',
] as const;

const ORDER_INDEX = new Map(SECTPR_CHILD_ORDER.map((n, i) => [n, i]));

export interface SectPrValidationIssue {
  sectPrIndex: number;
  message: string;
  children: string[];
}

export interface DocxSchemaValidation {
  ok: boolean;
  issues: SectPrValidationIssue[];
  sectPrCount: number;
}

/** Local-name sequence of direct children inside every `<w:sectPr>` via DOM (handles nested sectPrChange). */
export function extractSectPrChildSequences(documentXml: string): string[][] {
  const dom = parseXml(documentXml);
  const sequences: string[][] = [];
  for (const sectPr of descendants(dom, 'sectPr')) {
    const kids = childElements(sectPr).map((el) => localName(el));
    sequences.push(kids);
  }
  return sequences;
}

/** True when `children` respects SECTPR_CHILD_ORDER (non-decreasing indices). */
export function isSectPrOrderValid(children: string[]): boolean {
  let last = -1;
  for (const name of children) {
    const idx = ORDER_INDEX.get(name);
    if (idx === undefined) continue; // unknown extension — ignore
    // headerReference / footerReference may repeat; same index is OK.
    if (idx < last) return false;
    last = idx;
  }
  return true;
}

/** Validate all sectPr blocks in a document.xml string. */
export function validateDocumentSectPr(documentXml: string): DocxSchemaValidation {
  let sequences: string[][];
  try {
    sequences = extractSectPrChildSequences(documentXml);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      issues: [{ sectPrIndex: -1, message: `document.xml parse failure: ${msg}`, children: [] }],
      sectPrCount: 0,
    };
  }
  const issues: SectPrValidationIssue[] = [];
  sequences.forEach((children, i) => {
    if (!isSectPrOrderValid(children)) {
      issues.push({
        sectPrIndex: i,
        message: `w:sectPr[${String(i)}] child order violates CT_SectPr: ${children.join(',')}`,
        children,
      });
    }
  });
  return { ok: issues.length === 0, issues, sectPrCount: sequences.length };
}

function validateEntriesPackageParts(
  entries: Record<string, Uint8Array>,
): SectPrValidationIssue[] {
  const issues: SectPrValidationIssue[] = [];
  const settingsBytes = entries['word/settings.xml'];
  if (settingsBytes !== undefined) {
    try {
      const settingsDom = parseXml(strFromU8(settingsBytes));
      if (first(settingsDom, 'footnotePr') !== undefined && entries['word/footnotes.xml'] === undefined) {
        issues.push({
          sectPrIndex: -1,
          message: 'settings.xml has footnotePr but word/footnotes.xml is missing (Word may freeze)',
          children: [],
        });
      }
      if (first(settingsDom, 'endnotePr') !== undefined && entries['word/endnotes.xml'] === undefined) {
        issues.push({
          sectPrIndex: -1,
          message: 'settings.xml has endnotePr but word/endnotes.xml is missing (Word may freeze)',
          children: [],
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      issues.push({
        sectPrIndex: -1,
        message: `word/settings.xml parse failure: ${msg}`,
        children: [],
      });
    }
  }
  const docBytes = entries['word/document.xml'];
  if (docBytes !== undefined) {
    try {
      const docDom = parseXml(strFromU8(docBytes));
      for (const delEl of descendants(docDom, 'del')) {
        if (first(delEl, 't') !== undefined) {
          issues.push({
            sectPrIndex: -1,
            message: 'w:del contains w:t (must use w:delText) — Word may freeze',
            children: [],
          });
          break;
        }
      }
    } catch {
      // Reported by validateDocumentSectPr.
    }
  }
  return issues;
}

/**
 * Package-level checks that prevent Word freezes:
 * - settings footnotePr/endnotePr without footnotes.xml/endnotes.xml
 * - w:t inside w:del (must be w:delText)
 */
export function validateDocxPackageParts(bytes: Uint8Array): SectPrValidationIssue[] {
  return validateEntriesPackageParts(unzipSync(bytes));
}

/** Unzip a docx once and validate document.xml sectPr order (+ required parts). */
export function validateDocxSchema(bytes: Uint8Array): DocxSchemaValidation {
  const entries = unzipSync(bytes);
  const issues: SectPrValidationIssue[] = [];
  const docBytes = entries['word/document.xml'];
  if (docBytes === undefined) {
    return {
      ok: false,
      issues: [{ sectPrIndex: -1, message: 'missing word/document.xml', children: [] }],
      sectPrCount: 0,
    };
  }
  const xml = strFromU8(docBytes);
  const result = validateDocumentSectPr(xml);
  if (entries['[Content_Types].xml'] === undefined) {
    issues.push({
      sectPrIndex: -1,
      message: 'missing [Content_Types].xml',
      children: [],
    });
  }
  if (entries['_rels/.rels'] === undefined) {
    issues.push({
      sectPrIndex: -1,
      message: 'missing _rels/.rels',
      children: [],
    });
  }
  issues.push(...validateEntriesPackageParts(entries));
  return {
    ok: result.ok && issues.length === 0,
    issues: [...result.issues, ...issues],
    sectPrCount: result.sectPrCount,
  };
}
