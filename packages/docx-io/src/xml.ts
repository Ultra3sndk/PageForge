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

/** Standard OOXML namespace declarations shared across document/header/footer/notes parts and fragment parsing. */
export const OOXML_NAMESPACES =
  `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
  `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
  `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
  `xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" ` +
  `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
  `xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" ` +
  `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ` +
  `xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ` +
  `xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" ` +
  `xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" ` +
  `xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" ` +
  `xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ` +
  `xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ` +
  `xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ` +
  `xmlns:v="urn:schemas-microsoft-com:vml" ` +
  `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
  `xmlns:w10="urn:schemas-microsoft-com:office:word" ` +
  `xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ` +
  `xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" ` +
  `xmlns:w16="http://schemas.microsoft.com/office/word/2018/wordml" ` +
  `xmlns:w16cex="http://schemas.microsoft.com/office/word/2018/wordml/cex" ` +
  `xmlns:w16cid="http://schemas.microsoft.com/office/word/2016/wordml/cid" ` +
  `xmlns:w16sdtdh="http://schemas.microsoft.com/office/word/2020/wordml/sdtdatahash" ` +
  `xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex" ` +
  `xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml" ` +
  `xmlns:cx="http://schemas.microsoft.com/office/drawing/2014/chartex" ` +
  `xmlns:cx1="http://schemas.microsoft.com/office/drawing/2015/9/8/chartex" ` +
  `xmlns:aink="http://schemas.microsoft.com/office/drawing/2016/ink" ` +
  `xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d"`;

/** Parses an XML string into a Document, throwing on fatal or structural errors. */
export function parseXml(xml: string): XmlDocument {
  let parseFailure: string | undefined;
  const parser = new DOMParser({
    onError(level, message) {
      if (level === 'fatalError' || level === 'error') {
        if (parseFailure === undefined) parseFailure = message;
        if (level === 'fatalError') throw new Error(`XML parse error: ${message}`);
      }
    },
  });
  // Preserve U+2028 (Line Separator) as numeric entity so @xmldom/xmldom does not fold it to LF.
  const safeXml = xml.includes('\u2028') ? xml.replaceAll('\u2028', '&#x2028;') : xml;
  const doc = parser.parseFromString(safeXml, 'text/xml');
  if (parseFailure !== undefined) {
    throw new Error(`XML parse error: ${parseFailure}`);
  }
  if (doc.documentElement === null) {
    throw new Error('XML parse error: missing document element');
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
function isElement(node: XmlNode | null | undefined, name: string): boolean {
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
  if (parent === null || parent === undefined) return undefined;
  const list = parent.childNodes;
  for (let i = 0; i < list.length; i += 1) {
    const n = list.item(i);
    if (n !== null && isElement(n, name)) return n as XmlElement;
  }
  return undefined;
}

/** All descendant elements (including `root` if matching) with the given local name in document order. */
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
  walk(root);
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
    .replaceAll("'", '&apos;')
    .replaceAll('\u2028', '&#x2028;');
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

/** Finds first element with local name under root (early-exit DFS). */
export function first(
  root: XmlElement | XmlDocument | null | undefined,
  name: string,
): XmlElement | undefined {
  if (root === null || root === undefined) return undefined;
  const search = (node: XmlNode): XmlElement | undefined => {
    if (node.nodeType === 1 && localName(node) === name) return node as XmlElement;
    const kids = node.childNodes;
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids.item(i);
      if (k !== null) {
        const found = search(k);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  return search(root);
}
