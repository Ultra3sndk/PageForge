/**
 * OOXML DOM helpers built on `@xmldom/xmldom` (no regex tree walking).
 */

import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
  type Node as XmlNode,
} from '@xmldom/xmldom';

export type { XmlDocument, XmlElement, XmlNode };

/** Parses an XML string into a Document. */
export function parseXml(xml: string): XmlDocument {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err !== undefined) {
    throw new Error(`XML parse error: ${err.textContent ?? 'unknown'}`);
  }
  return doc;
}

/** Serialises a node (or document element) back to XML. */
export function serializeXml(node: XmlNode): string {
  return new XMLSerializer().serializeToString(node);
}

/** Local name without namespace prefix. */
export function localName(node: XmlNode | null | undefined): string {
  if (node === null || node === undefined) return '';
  if (node.nodeType !== 1) return '';
  const el = node as XmlElement;
  return el.localName ?? el.nodeName.replace(/^.*:/, '');
}

/** True when element local name matches (any namespace). */
export function isElement(node: XmlNode | null | undefined, name: string): boolean {
  return node !== null && node !== undefined && node.nodeType === 1 && localName(node) === name;
}

/** Direct child elements with the given local name. */
export function children(
  parent: XmlElement | XmlDocument | null | undefined,
  name: string,
): XmlElement[] {
  if (parent === null || parent === undefined) return [];
  const out: XmlElement[] = [];
  const list = parent.childNodes;
  for (let i = 0; i < list.length; i += 1) {
    const n = list.item(i);
    if (n !== null && isElement(n, name)) out.push(n as XmlElement);
  }
  return out;
}

/** First direct child element with the given local name. */
export function child(
  parent: XmlElement | XmlDocument | null | undefined,
  name: string,
): XmlElement | undefined {
  return children(parent, name)[0];
}

/** All descendant elements with the given local name (document order). */
export function descendants(
  root: XmlElement | XmlDocument | null | undefined,
  name: string,
): XmlElement[] {
  if (root === null || root === undefined) return [];
  const out: XmlElement[] = [];
  const walk = (node: XmlNode): void => {
    if (node.nodeType === 1 && localName(node) === name) out.push(node as XmlElement);
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids.item(i);
      if (k !== null) walk(k);
    }
  };
  const start =
    (root as XmlDocument).documentElement !== undefined
      ? ((root as XmlDocument).documentElement ?? (root as XmlElement))
      : (root as XmlElement);
  const kids = start === root ? root.childNodes : (root as XmlElement).childNodes;
  if ((root as XmlElement).nodeType === 1 && localName(root as XmlElement) === name) {
    out.push(root as XmlElement);
  }
  for (let i = 0; i < kids.length; i += 1) {
    const k = kids.item(i);
    if (k !== null) walk(k);
  }
  return out;
}

/** Attribute value by local name (any prefix: w:val, val, r:embed…). */
export function attr(el: XmlElement | null | undefined, name: string): string | undefined {
  if (el === null || el === undefined) return undefined;
  if (el.hasAttribute(name)) return el.getAttribute(name) ?? undefined;
  const prefixed = el.getAttribute(`w:${name}`) ?? el.getAttribute(`r:${name}`);
  if (prefixed !== null) return prefixed;
  const attrs = el.attributes;
  for (let i = 0; i < attrs.length; i += 1) {
    const a = attrs.item(i);
    if (a === null) continue;
    const local = a.localName ?? a.name.replace(/^.*:/, '');
    if (local === name) return a.value;
  }
  return undefined;
}

/** Numeric attribute. */
export function numAttr(el: XmlElement | null | undefined, name: string): number | undefined {
  const raw = attr(el, name);
  if (raw === undefined) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

/** Concatenates all descendant `t` text nodes (w:t). */
export function collectText(root: XmlElement | null | undefined): string {
  if (root === null || root === undefined) return '';
  let out = '';
  const walk = (node: XmlNode): void => {
    if (node.nodeType === 1 && localName(node) === 't') {
      out += node.textContent ?? '';
      return;
    }
    if (node.nodeType === 1 && localName(node) === 'tab') {
      out += '\t';
      return;
    }
    if (node.nodeType === 1 && localName(node) === 'br') {
      out += '\n';
      return;
    }
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids.item(i);
      if (k !== null) walk(k);
    }
  };
  walk(root);
  return out;
}

/** Escapes text for XML element / attribute content. */
export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** Direct child elements in document order (any name). */
export function childElements(parent: XmlElement | null | undefined): XmlElement[] {
  if (parent === null || parent === undefined) return [];
  const out: XmlElement[] = [];
  const list = parent.childNodes;
  for (let i = 0; i < list.length; i += 1) {
    const n = list.item(i);
    if (n !== null && n.nodeType === 1) out.push(n as XmlElement);
  }
  return out;
}

/** Finds first element with local name under root. */
export function first(
  root: XmlElement | XmlDocument | null | undefined,
  name: string,
): XmlElement | undefined {
  if (root === null || root === undefined) return undefined;
  if ((root as XmlElement).nodeType === 1 && localName(root as XmlElement) === name) {
    return root as XmlElement;
  }
  return descendants(root, name)[0];
}

/** Inner XML of an element's children. */
export function innerXml(el: XmlElement | null | undefined): string {
  if (el === null || el === undefined) return '';
  let out = '';
  const kids = el.childNodes;
  for (let i = 0; i < kids.length; i += 1) {
    const k = kids.item(i);
    if (k !== null) out += serializeXml(k);
  }
  return out;
}
