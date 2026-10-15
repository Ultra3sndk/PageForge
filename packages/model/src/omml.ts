/**
 * Linear equation text → OMML (Office Math Markup Language).
 * Supports: superscripts (`a^2`, `mc^2`), subscripts (`x_i`),
 * fractions (`a/b`, `(a+b)/(c+d)`), roots (`sqrt(x)`), and plain runs.
 */

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function runT(text: string): string {
  const space = text.startsWith(' ') || text.endsWith(' ') ? ' xml:space="preserve"' : '';
  return `<m:r><m:t${space}>${escapeXml(text)}</m:t></m:r>`;
}

function wrapMath(inner: string): string {
  return (
    `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">` +
    `${inner}</m:oMath>`
  );
}

/** Parse a single atom: number, identifier, parenthesized group, or sqrt(...). */
function parseAtom(input: string, from: number): { xml: string; next: number } | undefined {
  const s = input;
  let i = from;
  while (i < s.length && s[i] === ' ') i++;
  if (i >= s.length) return undefined;

  if (s.startsWith('sqrt(', i)) {
    let depth = 1;
    let j = i + 5;
    while (j < s.length && depth > 0) {
      if (s[j] === '(') depth++;
      else if (s[j] === ')') depth--;
      j++;
    }
    const inner = s.slice(i + 5, j - 1);
    return {
      xml: `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${parseExpr(inner)}</m:e></m:rad>`,
      next: j,
    };
  }

  if (s[i] === '(') {
    let depth = 1;
    let j = i + 1;
    while (j < s.length && depth > 0) {
      if (s[j] === '(') depth++;
      else if (s[j] === ')') depth--;
      j++;
    }
    const inner = s.slice(i + 1, j - 1);
    return { xml: parseExpr(inner), next: j };
  }

  const m = /^[A-Za-zΑ-ωА-яёЁ0-9.]+/.exec(s.slice(i));
  if (m) {
    return { xml: runT(m[0]!), next: i + m[0]!.length };
  }

  // Single operator / symbol as text
  return { xml: runT(s[i]!), next: i + 1 };
}

function applyScripts(
  baseXml: string,
  input: string,
  from: number,
): { xml: string; next: number } {
  let i = from;
  let xml = baseXml;
  while (i < input.length) {
    if (input[i] === '^') {
      const atom = parseAtom(input, i + 1);
      if (atom === undefined) break;
      xml = `<m:sSup><m:e>${xml}</m:e><m:sup>${atom.xml}</m:sup></m:sSup>`;
      i = atom.next;
      continue;
    }
    if (input[i] === '_') {
      const atom = parseAtom(input, i + 1);
      if (atom === undefined) break;
      xml = `<m:sSub><m:e>${xml}</m:e><m:sub>${atom.xml}</m:sub></m:sSub>`;
      i = atom.next;
      continue;
    }
    break;
  }
  return { xml, next: i };
}

function parseExpr(input: string): string {
  const s = input.trim();
  if (s.length === 0) return runT('');

  // Top-level fraction a/b (split on / not inside parens)
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '/' && depth === 0) {
      const num = s.slice(0, i).trim();
      const den = s.slice(i + 1).trim();
      if (num.length > 0 && den.length > 0) {
        return (
          `<m:f><m:num>${parseExpr(num)}</m:num><m:den>${parseExpr(den)}</m:den></m:f>`
        );
      }
    }
  }

  const parts: string[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === ' ') {
      parts.push(runT(' '));
      i++;
      continue;
    }
    if ('=+-*/'.includes(s[i]!) && s[i] !== '/') {
      // Keep * and bare ops as text runs
      let j = i;
      while (j < s.length && '=+-*/ '.includes(s[j]!) && s[j] !== '/') j++;
      // Don't consume / here — handled as fraction above
      const chunk = s.slice(i, j).replace(/\//g, '');
      if (chunk.length > 0) parts.push(runT(chunk));
      i = j;
      // If we stopped at /, let next iteration handle via atom? Actually / at top handled.
      continue;
    }
    const atom = parseAtom(s, i);
    if (atom === undefined) break;
    const scripted = applyScripts(atom.xml, s, atom.next);
    parts.push(scripted.xml);
    i = scripted.next;
  }
  return parts.join('') || runT(s);
}

/** Convert linear math (e.g. `E = mc^2`, `a/b`, `sqrt(x)`) to OMML. */
export function linearToOmml(linear: string): string {
  try {
    return wrapMath(parseExpr(linear));
  } catch {
    return wrapMath(runT(linear));
  }
}

function stripNs(tag: string): string {
  const i = tag.indexOf(':');
  return i >= 0 ? tag.slice(i + 1) : tag;
}

function textOf(xml: string): string {
  return xml
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"');
}

/** Extract direct child element bodies for a local name (non-greedy, nested-aware enough for OMML). */
function childBodies(xml: string, local: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<(?:[\\w.]+:)?${local}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.]+:)?${local}>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1] ?? '');
  }
  return out;
}

function rootLocalName(xml: string): string | undefined {
  const m = /^<(?:[\w.]+:)?([\w.]+)\b/.exec(xml.trim());
  return m?.[1];
}

/** True when `xml` is exactly one element (no sibling markup after it). */
function isSingleElement(xml: string): boolean {
  const trimmed = xml.trim();
  const open = /^<(?:[\w.]+:)?([\w.]+)\b[^>]*>/.exec(trimmed);
  if (open === null) return false;
  const name = open[1]!;
  if (/\/>$/.test(open[0]!)) return open[0]!.length === trimmed.length;
  const closeRe = new RegExp(`<\\/(?:[\\w.]+:)?${name}\\s*>\\s*$`);
  if (!closeRe.test(trimmed)) return false;
  // Ensure the matching close is the first top-level close of this name
  // by checking no second top-level tag follows — covered by $ anchor.
  const afterOpen = trimmed.slice(open[0]!.length);
  let depth = 1;
  const tagRe = /<(\/?)(?:[\w.]+:)?([\w.]+)[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(afterOpen)) !== null) {
    if (m[1] === '/') depth--;
    else if (!/\/>$/.test(m[0]!)) depth++;
    if (depth === 0) {
      return m.index + m[0]!.length === afterOpen.replace(/\s+$/, '').length;
    }
  }
  return false;
}

function ommlFragmentToMathMl(fragment: string): string {
  const trimmed = fragment.trim();
  if (trimmed.length === 0) return '';
  const root = rootLocalName(trimmed);
  const single = isSingleElement(trimmed);

  // Single-element constructs (root must be the construct itself).
  if (single && root === 'f') {
    const nums = childBodies(trimmed, 'num');
    const dens = childBodies(trimmed, 'den');
    if (nums[0] !== undefined && dens[0] !== undefined) {
      return `<mfrac><mrow>${ommlFragmentToMathMl(nums[0])}</mrow><mrow>${ommlFragmentToMathMl(dens[0])}</mrow></mfrac>`;
    }
  }
  if (single && root === 'sSup') {
    const bases = childBodies(trimmed, 'e');
    const sups = childBodies(trimmed, 'sup');
    if (bases[0] !== undefined && sups[0] !== undefined) {
      return `<msup><mrow>${ommlFragmentToMathMl(bases[0])}</mrow><mrow>${ommlFragmentToMathMl(sups[0])}</mrow></msup>`;
    }
  }
  if (single && root === 'sSub') {
    const bases = childBodies(trimmed, 'e');
    const subs = childBodies(trimmed, 'sub');
    if (bases[0] !== undefined && subs[0] !== undefined) {
      return `<msub><mrow>${ommlFragmentToMathMl(bases[0])}</mrow><mrow>${ommlFragmentToMathMl(subs[0])}</mrow></msub>`;
    }
  }
  if (single && root === 'rad') {
    const es = childBodies(trimmed, 'e');
    if (es[0] !== undefined) {
      return `<msqrt><mrow>${ommlFragmentToMathMl(es[0])}</mrow></msqrt>`;
    }
  }
  if (single && root === 'nary') {
    const chrMatch =
      /<(?:[\w.]+:)?chr\b[^>]*(?:val|m:val)=["']([^"']+)["']/.exec(trimmed) ??
      /<(?:[\w.]+:)?chr\b[^>]*(?:val|m:val)=["']([^"']+)["']/.exec(
        childBodies(trimmed, 'naryPr')[0] ?? '',
      );
    const op = escapeXml(chrMatch?.[1] ?? '∑');
    const subs = childBodies(trimmed, 'sub');
    const sups = childBodies(trimmed, 'sup');
    const es = childBodies(trimmed, 'e');
    const under = subs[0] !== undefined ? ommlFragmentToMathMl(subs[0]) : '';
    const over = sups[0] !== undefined ? ommlFragmentToMathMl(sups[0]) : '';
    const body = es[0] !== undefined ? ommlFragmentToMathMl(es[0]) : '';
    if (under.length > 0 || over.length > 0) {
      return (
        `<munderover><mo>${op}</mo><mrow>${under}</mrow><mrow>${over}</mrow></munderover>` +
        `<mrow>${body}</mrow>`
      );
    }
    return `<mo>${op}</mo><mrow>${body}</mrow>`;
  }
  if (single && root === 'm') {
    const rows = childBodies(trimmed, 'mr');
    if (rows.length > 0) {
      const trs = rows
        .map((row) => {
          const cells = childBodies(row, 'e')
            .map((c) => `<mtd><mrow>${ommlFragmentToMathMl(c)}</mrow></mtd>`)
            .join('');
          return `<mtr>${cells}</mtr>`;
        })
        .join('');
      return `<mtable>${trs}</mtable>`;
    }
  }
  if (single && (root === 'r' || root === 't')) {
    const texts = childBodies(trimmed, 't');
    if (texts.length > 0) {
      return texts
        .map((t) => {
          const v = textOf(t);
          if (/^[0-9.]+$/.test(v)) return `<mn>${escapeXml(v)}</mn>`;
          if (/^[A-Za-zΑ-ωА-яёЁ]+$/.test(v)) return `<mi>${escapeXml(v)}</mi>`;
          return `<mtext>${escapeXml(v)}</mtext>`;
        })
        .join('');
    }
  }

  // Walk top-level OMML children (oMath body or mixed siblings).
  const parts: string[] = [];
  const tagRe = /<(\/?)(?:[\w.]+:)?([\w.]+)([^>]*)>/g;
  let depth = 0;
  let start = -1;
  let name = '';
  let m: RegExpExecArray | null;
  const src = trimmed;
  while ((m = tagRe.exec(src)) !== null) {
    const closing = m[1] === '/';
    const local = stripNs(m[2] ?? '');
    const selfClosing = /\/>$/.test(m[0]!) || (m[3] ?? '').trimEnd().endsWith('/');
    if (!closing && !selfClosing) {
      if (depth === 0) {
        start = m.index + m[0]!.length;
        name = local;
      }
      depth++;
    } else if (closing) {
      depth--;
      if (depth === 0 && start >= 0 && local === name) {
        const inner = src.slice(start, m.index);
        if (name === 'oMath' || name === 'oMathPara') {
          parts.push(ommlFragmentToMathMl(inner));
        } else if (
          name === 'f' ||
          name === 'sSup' ||
          name === 'sSub' ||
          name === 'rad' ||
          name === 'nary' ||
          name === 'm' ||
          name === 'r'
        ) {
          parts.push(ommlFragmentToMathMl(`<m:${name}>${inner}</m:${name}>`));
        } else if (
          name !== 'ctrlPr' &&
          name !== 'fPr' &&
          name !== 'sSupPr' &&
          name !== 'sSubPr' &&
          name !== 'radPr' &&
          name !== 'naryPr' &&
          name !== 'mPr'
        ) {
          parts.push(ommlFragmentToMathMl(inner));
        }
        start = -1;
        name = '';
      }
    }
  }

  if (parts.length > 0) return parts.join('');
  const plain = textOf(trimmed).trim();
  return plain.length > 0 ? `<mtext>${escapeXml(plain)}</mtext>` : '';
}

/**
 * Convert OMML (`m:oMath` / Office Math) XML to MathML for Chromium print/PDF.
 * Covers fractions, super/subscripts, roots, n-ary (Σ/∫), matrices and text runs.
 */
export function ommlToMathMl(omml: string, display: 'block' | 'inline' = 'block'): string {
  const inner = ommlFragmentToMathMl(omml);
  if (inner.length === 0) return '';
  return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${display}"><mrow>${inner}</mrow></math>`;
}
