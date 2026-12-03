/**
 * Linear equation text ↔ OMML (Office Math Markup Language) and OMML → MathML.
 * Supports: superscripts (`a^2`, `mc^2`), subscripts (`x_i`), fractions
 * (`a/b`, `(a+b)/(c+d)`, `E = a/b`), roots (`sqrt(x)`), n-ary (Σ/∫), matrices,
 * and nested OMML constructs via a stack-based XML parser (no fragile regexes).
 */

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function unescapeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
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

/** Find closing `)` matching opening `(` at `openIdx`; returns end index and whether closed. */
function findMatchingParen(s: string, openIdx: number): { innerEnd: number; next: number } {
  let depth = 1;
  let j = openIdx + 1;
  while (j < s.length && depth > 0) {
    if (s[j] === '(') depth += 1;
    else if (s[j] === ')') depth -= 1;
    j += 1;
  }
  if (depth === 0) {
    return { innerEnd: j - 1, next: j };
  }
  // Unclosed parenthesis: do not truncate the last character.
  return { innerEnd: s.length, next: s.length };
}

/** Parse a single atom: number, identifier, parenthesized group, or sqrt(...). */
function parseAtom(input: string, from: number): { xml: string; next: number } | undefined {
  const s = input;
  let i = from;
  while (i < s.length && s[i] === ' ') i += 1;
  if (i >= s.length) return undefined;

  if (s.startsWith('sqrt(', i)) {
    const { innerEnd, next } = findMatchingParen(s, i + 4);
    const inner = s.slice(i + 5, innerEnd);
    return {
      xml: `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${parseExpr(inner)}</m:e></m:rad>`,
      next,
    };
  }

  if (s[i] === '(') {
    const { innerEnd, next } = findMatchingParen(s, i);
    const inner = s.slice(i + 1, innerEnd);
    const body = parseExpr(inner);
    return { xml: innerEnd < s.length ? body : `${runT('(')}${body}`, next };
  }

  const m = /^[A-Za-zΑ-ωА-яёЁ0-9.]+/.exec(s.slice(i));
  if (m) {
    return { xml: runT(m[0]!), next: i + m[0]!.length };
  }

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

/**
 * Splits `s` on top-level additive/relational operators (`=`, `+`, `-`) so
 * fractions bind tighter than `=` / `+` / `-` (`E = a/b` → `E = \frac{a}{b}`).
 */
function splitTopLevelAdditive(s: string): Array<{ kind: 'term' | 'op'; value: string }> {
  const tokens: Array<{ kind: 'term' | 'op'; value: string }> = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]!;
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    else if (depth === 0 && (ch === '=' || ch === '+' || ch === '-')) {
      const left = s.slice(start, i).trim();
      if (left.length > 0) tokens.push({ kind: 'term', value: left });
      // Preserve spacing around binary operators when present in input.
      const leadSpace = i > 0 && s[i - 1] === ' ' ? ' ' : '';
      const trailSpace = i + 1 < s.length && s[i + 1] === ' ' ? ' ' : '';
      tokens.push({ kind: 'op', value: `${leadSpace}${ch}${trailSpace}` });
      start = i + 1;
    }
  }
  const tail = s.slice(start).trim();
  if (tail.length > 0) tokens.push({ kind: 'term', value: tail });
  return tokens;
}

function parseTerm(term: string): string {
  const s = term.trim();
  if (s.length === 0) return runT('');

  // Top-level fraction inside a multiplicative term (`a/b`, `(a+b)/(c+d)`).
  let depth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]!;
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    else if (ch === '/' && depth === 0) {
      const num = s.slice(0, i).trim();
      const den = s.slice(i + 1).trim();
      if (num.length > 0 && den.length > 0) {
        return `<m:f><m:num>${parseTerm(num)}</m:num><m:den>${parseTerm(den)}</m:den></m:f>`;
      }
    }
  }

  const parts: string[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === ' ') {
      parts.push(runT(' '));
      i += 1;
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

function parseExpr(input: string): string {
  const s = input.trim();
  if (s.length === 0) return runT('');
  const tokens = splitTopLevelAdditive(s);
  if (tokens.length <= 1) return parseTerm(s);
  return tokens
    .map((tok) => (tok.kind === 'op' ? runT(tok.value) : parseTerm(tok.value)))
    .join('');
}

/** Convert linear math (e.g. `E = mc^2`, `a/b`, `E = a/b`, `sqrt(x)`) to OMML. */
export function linearToOmml(linear: string): string {
  try {
    return wrapMath(parseExpr(linear));
  } catch {
    return wrapMath(runT(linear));
  }
}

/* ---------- Stack-based OMML XML tree parser (nested-safe, zero DOM dep) ---------- */

interface OmmlNode {
  local: string;
  attrs: Record<string, string>;
  children: OmmlNode[];
  text: string;
}

function stripNs(name: string): string {
  const i = name.indexOf(':');
  return i >= 0 ? name.slice(i + 1) : name;
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    const key = stripNs(m[1] ?? '');
    const val = unescapeXml(m[2] ?? m[3] ?? '');
    attrs[key] = val;
  }
  return attrs;
}

function parseOmmlTree(xml: string): OmmlNode[] {
  const roots: OmmlNode[] = [];
  const stack: OmmlNode[] = [];
  const tokenRe = /<(\/?)([\w.:-]+)([^>]*)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml)) !== null) {
    if (m[4] !== undefined) {
      const top = stack[stack.length - 1];
      if (top !== undefined) top.text += unescapeXml(m[4]);
      continue;
    }
    const closing = m[1] === '/';
    const local = stripNs(m[2] ?? '');
    const attrStr = m[3] ?? '';
    const selfClosing = attrStr.trimEnd().endsWith('/');
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]?.local === local) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const node: OmmlNode = {
      local,
      attrs: parseAttrs(attrStr),
      children: [],
      text: '',
    };
    const parent = stack[stack.length - 1];
    if (parent !== undefined) parent.children.push(node);
    else roots.push(node);
    if (!selfClosing) stack.push(node);
  }
  return roots;
}

function childOf(node: OmmlNode, local: string): OmmlNode | undefined {
  return node.children.find((c) => c.local === local);
}

function childrenOf(node: OmmlNode, local: string): OmmlNode[] {
  return node.children.filter((c) => c.local === local);
}

function collectPlainText(node: OmmlNode): string {
  if (node.local === 't') return node.text;
  let out = node.text;
  for (const c of node.children) out += collectPlainText(c);
  return out;
}

const SKIP_PR_TAGS = new Set([
  'ctrlPr',
  'rPr',
  'fPr',
  'sSupPr',
  'sSubPr',
  'sSubSupPr',
  'radPr',
  'naryPr',
  'mPr',
  'dPr',
  'oMathParaPr',
]);

function renderNodes(nodes: OmmlNode[]): string {
  return nodes.map(renderNode).join('');
}

function renderNode(node: OmmlNode): string {
  const { local } = node;
  if (SKIP_PR_TAGS.has(local)) return '';

  if (local === 'oMath' || local === 'oMathPara' || local === 'e') {
    return renderNodes(node.children);
  }
  if (local === 'f') {
    const num = childOf(node, 'num');
    const den = childOf(node, 'den');
    if (num !== undefined && den !== undefined) {
      return `<mfrac><mrow>${renderNodes(num.children)}</mrow><mrow>${renderNodes(den.children)}</mrow></mfrac>`;
    }
  }
  if (local === 'sSup') {
    const base = childOf(node, 'e');
    const sup = childOf(node, 'sup');
    if (base !== undefined && sup !== undefined) {
      return `<msup><mrow>${renderNodes(base.children)}</mrow><mrow>${renderNodes(sup.children)}</mrow></msup>`;
    }
  }
  if (local === 'sSub') {
    const base = childOf(node, 'e');
    const sub = childOf(node, 'sub');
    if (base !== undefined && sub !== undefined) {
      return `<msub><mrow>${renderNodes(base.children)}</mrow><mrow>${renderNodes(sub.children)}</mrow></msub>`;
    }
  }
  if (local === 'sSubSup') {
    const base = childOf(node, 'e');
    const sub = childOf(node, 'sub');
    const sup = childOf(node, 'sup');
    if (base !== undefined && sub !== undefined && sup !== undefined) {
      return (
        `<msubsup><mrow>${renderNodes(base.children)}</mrow>` +
        `<mrow>${renderNodes(sub.children)}</mrow>` +
        `<mrow>${renderNodes(sup.children)}</mrow></msubsup>`
      );
    }
  }
  if (local === 'rad') {
    const base = childOf(node, 'e');
    const deg = childOf(node, 'deg');
    const radPr = childOf(node, 'radPr');
    const degHide = radPr !== undefined ? childOf(radPr, 'degHide')?.attrs.val : undefined;
    if (base !== undefined) {
      const degMl = deg !== undefined ? renderNodes(deg.children) : '';
      if (degHide !== '1' && degMl.length > 0) {
        return `<mroot><mrow>${renderNodes(base.children)}</mrow><mrow>${degMl}</mrow></mroot>`;
      }
      return `<msqrt><mrow>${renderNodes(base.children)}</mrow></msqrt>`;
    }
  }
  if (local === 'nary') {
    const naryPr = childOf(node, 'naryPr');
    const chrEl = (naryPr !== undefined ? childOf(naryPr, 'chr') : undefined) ?? childOf(node, 'chr');
    const op = escapeXml(chrEl?.attrs.val ?? '∑');
    const sub = childOf(node, 'sub');
    const sup = childOf(node, 'sup');
    const base = childOf(node, 'e');
    const under = sub !== undefined ? renderNodes(sub.children) : '';
    const over = sup !== undefined ? renderNodes(sup.children) : '';
    const body = base !== undefined ? renderNodes(base.children) : '';
    if (under.length > 0 || over.length > 0) {
      return `<munderover><mo>${op}</mo><mrow>${under}</mrow><mrow>${over}</mrow></munderover><mrow>${body}</mrow>`;
    }
    return `<mo>${op}</mo><mrow>${body}</mrow>`;
  }
  if (local === 'm') {
    const rows = childrenOf(node, 'mr');
    if (rows.length > 0) {
      const trs = rows
        .map((row) => {
          const cells = childrenOf(row, 'e')
            .map((cell) => `<mtd><mrow>${renderNodes(cell.children)}</mrow></mtd>`)
            .join('');
          return `<mtr>${cells}</mtr>`;
        })
        .join('');
      return `<mtable>${trs}</mtable>`;
    }
  }
  if (local === 'd') {
    const dPr = childOf(node, 'dPr');
    const beg = escapeXml(dPr !== undefined ? (childOf(dPr, 'begChr')?.attrs.val ?? '(') : '(');
    const end = escapeXml(dPr !== undefined ? (childOf(dPr, 'endChr')?.attrs.val ?? ')') : ')');
    const inner = childrenOf(node, 'e')
      .map((e) => `<mrow>${renderNodes(e.children)}</mrow>`)
      .join('<mo>,</mo>');
    return `<mrow><mo>${beg}</mo>${inner}<mo>${end}</mo></mrow>`;
  }
  if (local === 'r' || local === 't') {
    const ts = local === 't' ? [node] : childrenOf(node, 't');
    if (ts.length > 0) {
      return ts
        .map((t) => {
          const v = t.text;
          if (/^[0-9.]+$/.test(v)) return `<mn>${escapeXml(v)}</mn>`;
          if (/^[A-Za-zΑ-ωА-яёЁ]+$/.test(v)) return `<mi>${escapeXml(v)}</mi>`;
          return `<mtext>${escapeXml(v)}</mtext>`;
        })
        .join('');
    }
  }

  const nested = renderNodes(node.children);
  if (nested.length > 0) return nested;
  const plain = collectPlainText(node).trim();
  return plain.length > 0 ? `<mtext>${escapeXml(plain)}</mtext>` : '';
}

/**
 * Convert OMML (`m:oMath` / Office Math) XML to MathML.
 * Covers fractions, super/subscripts, sub-superscripts, roots (incl. nth root),
 * n-ary (Σ/∫), delimiters, matrices, nested expressions, and text runs.
 */
export function ommlToMathMl(omml: string, display: 'block' | 'inline' = 'block'): string {
  const roots = parseOmmlTree(omml);
  const inner = renderNodes(roots);
  if (inner.length === 0) {
    const fallback = unescapeXml(omml.replace(/<[^>]+>/g, '')).trim();
    if (fallback.length === 0) return '';
    return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${display}"><mrow><mtext>${escapeXml(fallback)}</mtext></mrow></math>`;
  }
  return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${display}"><mrow>${inner}</mrow></math>`;
}
