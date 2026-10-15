/**
 * Structural OOXML validation for PageForge outputs.
 * Full ECMA-376 XSD is not shipped; we enforce the CT_SectPr sequence and
 * basic package shape that Word otherwise rejects with a repair dialog.
 */

import { unzipSync, strFromU8 } from 'fflate';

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

/** Local-name sequence of direct children inside every `<w:sectPr>…</w:sectPr>`. */
export function extractSectPrChildSequences(documentXml: string): string[][] {
  const sequences: string[][] = [];
  const re = /<w:sectPr\b[^>]*>([\s\S]*?)<\/w:sectPr>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(documentXml)) !== null) {
    const inner = m[1] ?? '';
    const kids: string[] = [];
    const childRe = /<w:([A-Za-z0-9]+)\b/g;
    let c: RegExpExecArray | null;
    while ((c = childRe.exec(inner)) !== null) {
      const name = c[1]!;
      // Skip nested descendants that are not direct sectPr children by only
      // collecting top-level tags: track depth via open/close is heavy; for
      // sectPr the children we emit are empty or shallow (pgBorders/cols).
      // Ignore known grandchildren under pgBorders / cols.
      if (name === 'top' || name === 'left' || name === 'bottom' || name === 'right') continue;
      if (name === 'col' || name === 'sep') continue;
      kids.push(name);
    }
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
  const sequences = extractSectPrChildSequences(documentXml);
  const issues: SectPrValidationIssue[] = [];
  sequences.forEach((children, i) => {
    if (!isSectPrOrderValid(children)) {
      issues.push({
        sectPrIndex: i,
        message: `w:sectPr[${String(i)}] child order violates CT_SectPr: ${children.join(',')}`,
        children,
      });
    }
    // pgSz should appear before pgMar when both present
    const pgSz = children.indexOf('pgSz');
    const pgMar = children.indexOf('pgMar');
    if (pgSz >= 0 && pgMar >= 0 && pgMar < pgSz) {
      issues.push({
        sectPrIndex: i,
        message: `w:sectPr[${String(i)}]: pgMar before pgSz`,
        children,
      });
    }
    // titlePg / docGrid / cols must not precede pgSz
    if (pgSz >= 0) {
      for (const late of ['cols', 'titlePg', 'docGrid'] as const) {
        const at = children.indexOf(late);
        if (at >= 0 && at < pgSz) {
          issues.push({
            sectPrIndex: i,
            message: `w:sectPr[${String(i)}]: ${late} before pgSz`,
            children,
          });
        }
      }
    }
  });
  return { ok: issues.length === 0, issues, sectPrCount: sequences.length };
}

/** Unzip a docx and validate document.xml sectPr order (+ required parts). */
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
  if (!entries['[Content_Types].xml']) {
    issues.push({
      sectPrIndex: -1,
      message: 'missing [Content_Types].xml',
      children: [],
    });
  }
  if (!entries['_rels/.rels']) {
    issues.push({
      sectPrIndex: -1,
      message: 'missing _rels/.rels',
      children: [],
    });
  }
  return {
    ok: result.ok && issues.length === 0,
    issues: [...result.issues, ...issues],
    sectPrCount: result.sectPrCount,
  };
}
