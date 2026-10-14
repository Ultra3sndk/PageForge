/**
 * Tiny XML helpers for WordprocessingML (no external DOM dependency).
 *
 * Enough to build and peel simple `w:document` trees. Escaping is strict;
 * attribute order is stable so golden tests stay readable.
 */

/** Escapes text for XML element / attribute content. */
export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** Optional XML prefix (`w:`, `dc:`, …) before a local name. */
const PREFIX = '(?:[A-Za-z_][\\w.-]*:)?';

/** Collects elements named `local` (any namespace prefix). */
export function childElements(xml: string, local: string): string[] {
  const re = new RegExp(
    `<${PREFIX}${local}\\b[^>]*\\/>|<${PREFIX}${local}\\b[^>]*>([\\s\\S]*?)<\\/${PREFIX}${local}>`,
    'g',
  );
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    out.push(match[0]);
  }
  return out;
}

/** Inner XML of the first element with the given local name, or undefined. */
export function firstChildInner(xml: string, local: string): string | undefined {
  const re = new RegExp(`<${PREFIX}${local}\\b[^>]*>([\\s\\S]*?)<\\/${PREFIX}${local}>`);
  const match = re.exec(xml);
  return match?.[1];
}

/** Attribute value on the opening tag of `elementXml`. */
export function attr(elementXml: string, name: string): string | undefined {
  const re = new RegExp(`${PREFIX}${name}="([^"]*)"`);
  return re.exec(elementXml)?.[1];
}

/** Concatenates all `w:t` text nodes inside a fragment. */
export function collectText(xml: string): string {
  const re = new RegExp(`<${PREFIX}t\\b[^>]*>([\\s\\S]*?)<\\/${PREFIX}t>`, 'g');
  let out = '';
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    out += decodeXml(match[1] ?? '');
  }
  return out;
}

function decodeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}
