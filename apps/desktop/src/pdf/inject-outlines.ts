/**
 * Chromium's generateDocumentOutline is a no-op on Electron 44 here.
 * After printToPDF we attach hierarchical /Outlines with pdf-lib.
 *
 * Titles use PDFHexString (UTF-16BE + BOM) so accents stay intact — never a
 * raw PDFString that corrupts non-Latin-1 or prefixes "/".
 */

import { PDFDocument, PDFHexString, PDFName, type PDFRef } from 'pdf-lib';

export interface OutlineEntry {
  title: string;
  level?: number;
  /** 0-based page index inside the PDF. */
  pageIndex?: number;
}

function sanitizeTitle(raw: string): string {
  let out = raw.replace(/^\s*\/+/, '');
  // Strip C0 controls without a control-character character class (eslint).
  out = [...out].filter((ch) => {
    const c = ch.codePointAt(0) ?? 0;
    return c === 9 || c === 10 || c === 13 || c >= 32;
  }).join('');
  return out.trim();
}

/** Attach hierarchical outline bookmarks with real page destinations. */
export async function injectPdfOutlines(
  pdfBytes: Uint8Array,
  entries: OutlineEntry[],
): Promise<Uint8Array> {
  const cleaned = entries
    .map((e) => ({
      title: sanitizeTitle(e.title),
      level: Math.max(0, Math.min(8, (e.level ?? 1) - 1)),
      pageIndex: e.pageIndex,
    }))
    .filter((e) => e.title.length > 0);
  if (cleaned.length === 0) return pdfBytes;

  const pdf = await PDFDocument.load(pdfBytes);
  const pages = pdf.getPages();
  if (pages.length === 0) return pdfBytes;

  // Prefer explicit pageIndex; otherwise search page text streams (best-effort).
  const latin = new TextDecoder('latin1').decode(pdfBytes);
  const pageOffsets: number[] = [];
  const pageRe = /\/Type\s*\/Page[^s]/g;
  let m: RegExpExecArray | null;
  while ((m = pageRe.exec(latin)) !== null) {
    pageOffsets.push(m.index);
  }

  const resolvePage = (title: string, index: number, hint?: number): number => {
    if (hint !== undefined && hint >= 0 && hint < pages.length) return hint;
    const needle = title.slice(0, Math.min(32, title.length));
    if (needle.length >= 2 && pageOffsets.length > 0) {
      // Prefer later matches so TOC entries don't steal body destinations.
      let at = -1;
      let from = 0;
      for (;;) {
        const next = latin.indexOf(needle, from);
        if (next < 0) break;
        at = next;
        from = next + 1;
      }
      if (at >= 0) {
        let page = 0;
        for (let i = 0; i < pageOffsets.length; i++) {
          if (pageOffsets[i]! <= at) page = i;
          else break;
        }
        return Math.min(page, pages.length - 1);
      }
    }
    return Math.min(index, pages.length - 1);
  };

  type Node = {
    title: string;
    level: number;
    pageIndex: number;
    ref: PDFRef;
    children: Node[];
    parent?: Node;
  };

  const roots: Node[] = [];
  const stack: Node[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const e = cleaned[i]!;
    const node: Node = {
      title: e.title,
      level: e.level,
      pageIndex: resolvePage(e.title, i, e.pageIndex),
      ref: pdf.context.register(pdf.context.obj({})),
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1]!.level >= node.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      const parent = stack[stack.length - 1]!;
      node.parent = parent;
      parent.children.push(node);
    }
    stack.push(node);
  }

  const outlinesRef = pdf.context.register(pdf.context.obj({}));

  const countDescendants = (n: Node): number => {
    let c = n.children.length;
    for (const ch of n.children) c += countDescendants(ch);
    return c;
  };

  const assignNode = (node: Node, parentRef: PDFRef, prev?: PDFRef, next?: PDFRef): void => {
    const page = pages[Math.min(node.pageIndex, pages.length - 1)]!;
    const height = page.getHeight();
    const kids = node.children;
    const dict = {
      Title: PDFHexString.fromText(node.title),
      Parent: parentRef,
      Dest: [page.ref, 'XYZ', null, height - 36, null] as const,
      Count: kids.length > 0 ? countDescendants(node) : 0,
      ...(prev !== undefined ? { Prev: prev } : {}),
      ...(next !== undefined ? { Next: next } : {}),
      ...(kids.length > 0
        ? { First: kids[0]!.ref, Last: kids[kids.length - 1]!.ref }
        : {}),
    };
    pdf.context.assign(node.ref, pdf.context.obj(dict));
    for (let i = 0; i < kids.length; i++) {
      assignNode(
        kids[i]!,
        node.ref,
        i > 0 ? kids[i - 1]!.ref : undefined,
        i < kids.length - 1 ? kids[i + 1]!.ref : undefined,
      );
    }
  };

  for (let i = 0; i < roots.length; i++) {
    assignNode(
      roots[i]!,
      outlinesRef,
      i > 0 ? roots[i - 1]!.ref : undefined,
      i < roots.length - 1 ? roots[i + 1]!.ref : undefined,
    );
  }

  const totalCount = roots.reduce((acc, r) => acc + 1 + countDescendants(r), 0);
  pdf.context.assign(
    outlinesRef,
    pdf.context.obj({
      Type: 'Outlines',
      First: roots[0]!.ref,
      Last: roots[roots.length - 1]!.ref,
      Count: totalCount,
    }),
  );

  pdf.catalog.set(PDFName.of('Outlines'), outlinesRef);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  return pdf.save({ useObjectStreams: false });
}
