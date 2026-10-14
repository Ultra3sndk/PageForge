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
