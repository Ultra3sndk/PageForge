/**
 * ProseMirror schema tailored for PageForge's DocumentModel.
 *
 * Supports multi-paragraph rich editing, nested multi-level lists, tables with
 * colSpan/rowSpan/shading (via prosemirror-tables), inline marks, tracked
 * changes (revisionIns / revisionDel), word-span comment anchors, and lossless
 * preservation of complex OOXML atom blocks and structural runs.
 */

import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

const SAFE_LINK_RE = /^(?:https?:\/\/|mailto:|#)/i;

/** Sanitizes an untrusted hyperlink URL (rejects javascript:, vbscript:, data:). */
export function sanitizeLinkHref(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed === '' || !SAFE_LINK_RE.test(trimmed)) return null;
  return trimmed;
}

/** Normalizes CSS color (`#rrggbb`, `#rgb`, `rgb(r,g,b)`) to 6-char hex without `#`. */
export function cssColorToHex(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const s = raw.trim();
  if (s === '') return null;
  const hexMatch = /^#?([0-9a-fA-F]{6})$/.exec(s);
  if (hexMatch?.[1] !== undefined) return hexMatch[1].toUpperCase();
  const shortMatch = /^#?([0-9a-fA-F]{3})$/.exec(s);
  if (shortMatch?.[1] !== undefined) {
    const h = shortMatch[1].toUpperCase();
    return `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(s);
  if (rgbMatch !== null) {
    const r = Math.min(255, Number.parseInt(rgbMatch[1] ?? '0', 10));
    const g = Math.min(255, Number.parseInt(rgbMatch[2] ?? '0', 10));
    const b = Math.min(255, Number.parseInt(rgbMatch[3] ?? '0', 10));
    return [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  return null;
}

function parseFontSizePt(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const ptMatch = /^(\d+(?:\.\d+)?)\s*pt$/i.exec(raw.trim());
  if (ptMatch?.[1] !== undefined) {
    const v = Number.parseFloat(ptMatch[1]);
    return Number.isFinite(v) && v >= 6 && v <= 144 ? Math.round(v * 2) / 2 : null;
  }
  const pxMatch = /^(\d+(?:\.\d+)?)\s*px$/i.exec(raw.trim());
  if (pxMatch?.[1] !== undefined) {
    const v = (Number.parseFloat(pxMatch[1]) * 72) / 96;
    return Number.isFinite(v) && v >= 6 && v <= 144 ? Math.round(v * 2) / 2 : null;
  }
  return null;
}

function listLevelDepth(el: HTMLElement): { listType: 'bullet' | 'number'; listLevel: number } {
  let depth = -1;
  let type: 'bullet' | 'number' = 'bullet';
  let cur: HTMLElement | null = el.parentElement;
  while (cur !== null) {
    const tag = cur.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      if (depth === -1) type = tag === 'ol' ? 'number' : 'bullet';
      depth += 1;
    }
    cur = cur.parentElement;
  }
  return { listType: type, listLevel: Math.max(0, Math.min(5, depth)) };
}

function parseAlign(raw: string | null | undefined): 'left' | 'center' | 'right' | 'justify' | null {
  if (raw === 'left' || raw === 'center' || raw === 'right' || raw === 'justify') return raw;
  return null;
}

const BULLET_STYLES = ['disc', 'circle', 'square'] as const;
const NUMBER_STYLES = ['decimal', 'lower-alpha', 'lower-roman'] as const;

const baseTableNodes = tableNodes({
  tableGroup: 'block',
  cellContent: 'block+',
  cellAttributes: {
    shading: {
      default: null,
      getFromDOM(dom) {
        const attr = dom.getAttribute('data-shading');
        if (attr !== null && /^[0-9A-Fa-f]{6}$/.test(attr)) return attr.toUpperCase();
        return cssColorToHex(dom.style.backgroundColor);
      },
      setDOMAttr(value, attrs) {
        if (typeof value === 'string' && /^[0-9A-Fa-f]{6}$/.test(value)) {
          const hex = value.toUpperCase();
          attrs['data-shading'] = hex;
          attrs.style = `${typeof attrs.style === 'string' ? attrs.style : ''}background-color:#${hex};`;
        }
      },
    },
  },
});

const rawTableSpec = baseTableNodes.table as NodeSpec;
const VALID_BORDER_STYLES = new Set(['grid', 'outer', 'horizontal', 'header', 'none']);
const VALID_BORDER_KINDS = new Set(['single', 'double', 'dashed', 'dotted']);
const tableSpecWithUid: NodeSpec = {
  ...rawTableSpec,
  attrs: {
    ...(rawTableSpec.attrs ?? {}),
    blockUid: { default: null },
    borderStyle: { default: null },
    borderColor: { default: null },
    borderSizePt: { default: null },
    borderKind: { default: null },
  },
  toDOM(node) {
    const bs =
      typeof node.attrs.borderStyle === 'string' && VALID_BORDER_STYLES.has(node.attrs.borderStyle)
        ? node.attrs.borderStyle
        : null;
    const bc =
      typeof node.attrs.borderColor === 'string' && /^[0-9A-Fa-f]{6}$/.test(node.attrs.borderColor)
        ? node.attrs.borderColor.toUpperCase()
        : null;
    const bk =
      typeof node.attrs.borderKind === 'string' && VALID_BORDER_KINDS.has(node.attrs.borderKind)
        ? node.attrs.borderKind
        : null;
    const bsz =
      typeof node.attrs.borderSizePt === 'number' && node.attrs.borderSizePt > 0
        ? node.attrs.borderSizePt
        : null;
    const styleBits: string[] = [];
    if (bc !== null) styleBits.push(`--pf-tbl-border-color:#${bc}`);
    if (bk !== null) styleBits.push(`--pf-tbl-border-style:${bk === 'single' ? 'solid' : bk}`);
    if (bsz !== null) styleBits.push(`--pf-tbl-border-width:${String(bsz)}pt`);
    return [
      'table',
      {
        class: `pf-pm-table${bs !== null ? ` pf-table-border-${bs}` : ''}`,
        'data-kind': 'table',
        ...(bs !== null ? { 'data-border-style': bs } : {}),
        ...(bc !== null ? { 'data-border-color': bc } : {}),
        ...(bk !== null ? { 'data-border-kind': bk } : {}),
        ...(styleBits.length > 0 ? { style: styleBits.join(';') } : {}),
        ...(typeof node.attrs.blockUid === 'string' ? { 'data-uid': node.attrs.blockUid } : {}),
      },
      ['tbody', 0],
    ];
  },
};

const rawRowSpec = baseTableNodes.table_row as NodeSpec;
const tableRowSpecWithFlags: NodeSpec = {
  ...rawRowSpec,
  attrs: {
    ...(rawRowSpec.attrs ?? {}),
    isHeader: { default: false },
    cantSplit: { default: false },
  },
  toDOM(node) {
    const attrs: Record<string, string> = {};
    if (node.attrs.isHeader === true) attrs['data-header-row'] = 'true';
    if (node.attrs.cantSplit === true) attrs['data-cant-split'] = 'true';
    return ['tr', attrs, 0];
  },
};

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'block+',
  },

  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: {
      blockUid: { default: null },
      styleId: { default: 'Normal' },
      align: { default: null },
      indentLeft: { default: null },
      indentRight: { default: null },
      indentFirstLine: { default: null },
      tabsJson: { default: null },
      spacingBefore: { default: null },
      spacingAfter: { default: null },
      spacingLine: { default: null },
      spacingLineRule: { default: null },
      keepNext: { default: false },
      keepLines: { default: false },
      border: { default: null },
      shading: { default: null },
      listType: { default: null },
      listLevel: { default: 0 },
      listNumId: { default: null },
    },
    parseDOM: [
      {
        tag: 'h1',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return { styleId: 'Heading1', align: parseAlign(el.style.textAlign) };
        },
      },
      {
        tag: 'h2',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return { styleId: 'Heading2', align: parseAlign(el.style.textAlign) };
        },
      },
      {
        tag: 'h3',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return { styleId: 'Heading3', align: parseAlign(el.style.textAlign) };
        },
      },
      {
        tag: 'h4',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return { styleId: 'Heading3', align: parseAlign(el.style.textAlign) };
        },
      },
      {
        tag: 'li',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          const { listType, listLevel } = listLevelDepth(el);
          return {
            styleId: 'Normal',
            align: parseAlign(el.style.textAlign),
            listType,
            listLevel,
          };
        },
      },
      {
        tag: 'p',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          const ds = el.getAttribute('data-style');
          const lt = el.getAttribute('data-list-type');
          const ll = Number.parseInt(el.getAttribute('data-list-level') ?? '0', 10);
          return {
            styleId: ds !== null && ds !== '' ? ds : 'Normal',
            align: parseAlign(el.style.textAlign),
            listType: lt === 'bullet' || lt === 'number' ? lt : null,
            listLevel: Number.isFinite(ll) && ll >= 0 ? Math.min(5, ll) : 0,
          };
        },
      },
    ],
    toDOM(node) {
      const styleId = typeof node.attrs.styleId === 'string' ? node.attrs.styleId : 'Normal';
      const tag =
        styleId === 'Heading1'
          ? 'h1'
          : styleId === 'Heading2'
            ? 'h2'
            : styleId === 'Heading3'
              ? 'h3'
              : 'p';

      const css: string[] = [];
      if (typeof node.attrs.align === 'string' && node.attrs.align !== '') {
        css.push(`text-align:${node.attrs.align}`);
      }
      const listType =
        node.attrs.listType === 'bullet' || node.attrs.listType === 'number'
          ? node.attrs.listType
          : null;
      const listLevel = typeof node.attrs.listLevel === 'number' ? node.attrs.listLevel : 0;

      if (listType !== null) {
        const marker =
          listType === 'bullet'
            ? BULLET_STYLES[listLevel % BULLET_STYLES.length]
            : NUMBER_STYLES[listLevel % NUMBER_STYLES.length];
        css.push('display:list-item');
        css.push(`list-style-type:${String(marker)}`);
        css.push(`margin-inline-start:${String(1.5 + listLevel * 1.4)}em`);
      } else if (typeof node.attrs.indentLeft === 'number' && node.attrs.indentLeft > 0) {
        css.push(`margin-left:${String(node.attrs.indentLeft / 20)}pt`);
      }
      if (
        typeof node.attrs.indentFirstLine === 'number' &&
        node.attrs.indentFirstLine !== 0 &&
        listType === null
      ) {
        css.push(`text-indent:${String(node.attrs.indentFirstLine / 20)}pt`);
      }
      if (typeof node.attrs.spacingBefore === 'number' && node.attrs.spacingBefore > 0) {
        css.push(`margin-top:${String(node.attrs.spacingBefore / 20)}pt`);
      }
      if (typeof node.attrs.spacingAfter === 'number' && node.attrs.spacingAfter >= 0) {
        css.push(`margin-bottom:${String(node.attrs.spacingAfter / 20)}pt`);
      }
      if (
        typeof node.attrs.spacingLine === 'number' &&
        node.attrs.spacingLineRule === 'auto' &&
        node.attrs.spacingLine > 0
      ) {
        css.push(`line-height:${String(node.attrs.spacingLine / 240)}`);
      }
      if (node.attrs.border === 'bottom') {
        css.push('border-bottom:1.5px solid #94A3B8;padding-bottom:4px');
      } else if (node.attrs.border === 'box') {
        css.push('border:1.5px solid #94A3B8;padding:6px 10px;border-radius:4px');
      } else if (node.attrs.border === 'left-accent') {
        css.push('border-left:3.5px solid #1D4ED8;padding-left:10px');
      }
      if (typeof node.attrs.shading === 'string' && /^[0-9A-Fa-f]{6}$/.test(node.attrs.shading)) {
        css.push(`background-color:#${node.attrs.shading.toUpperCase()};padding:4px 8px;border-radius:3px`);
      }

      const attrs: Record<string, string> = {
        'data-block': 'true',
        'data-kind': 'paragraph',
        'data-style': styleId,
      };
      if (listType !== null) {
        attrs['data-list-type'] = listType;
        attrs['data-list-level'] = String(listLevel);
      }
      if (node.attrs.keepNext === true) attrs['data-keep-next'] = 'true';
      if (node.attrs.keepLines === true) attrs['data-keep-lines'] = 'true';
      if (css.length > 0) attrs.style = css.join(';');
      return [tag, attrs, 0];
    },
  },

  table: tableSpecWithUid,
  table_row: tableRowSpecWithFlags,
  table_cell: baseTableNodes.table_cell as NodeSpec,
  table_header: baseTableNodes.table_header as NodeSpec,

  page_break: {
    group: 'block',
    atom: true,
    selectable: true,
    parseDOM: [{ tag: 'hr.pf-pagebreak' }],
    toDOM() {
      return ['hr', { class: 'pf-pagebreak', 'data-block': 'true', 'data-kind': 'pageBreak' }];
    },
  },

  section_break: {
    group: 'block',
    atom: true,
    selectable: true,
    attrs: {
      sectionIndex: { default: 0 },
      blockUid: { default: null },
    },
    toDOM(node) {
      const idx = typeof node.attrs.sectionIndex === 'number' ? node.attrs.sectionIndex : 0;
      return [
        'div',
        { class: 'pf-section-break', 'data-block': 'true', 'data-kind': 'sectionBreak' },
        `Saut de section ${String(idx + 1)}`,
      ];
    },
  },

  rich_atom_block: {
    group: 'block',
    atom: true,
    selectable: true,
    attrs: {
      blockUid: { default: '' },
      kind: { default: 'image' },
      payloadJson: { default: '' },
    },
    toDOM(node) {
      return [
        'div',
        {
          class: 'pf-pm-rich-atom',
          'data-block': 'true',
          'data-kind': String(node.attrs.kind ?? 'atom'),
          'data-uid': String(node.attrs.blockUid ?? ''),
        },
      ];
    },
  },

  text: {
    group: 'inline',
  },

  hard_break: {
    group: 'inline',
    inline: true,
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM() {
      return ['br'];
    },
  },

  tab_atom: {
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,
    toDOM() {
      return ['span', { class: 'pf-tab' }, '\t'];
    },
  },

  note_ref: {
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,
    attrs: {
      kind: { default: 'footnote' },
      id: { default: '' },
    },
    toDOM(node) {
      return [
        'sup',
        { class: 'pf-note-ref', 'data-note-kind': String(node.attrs.kind ?? 'footnote') },
        `[${String(node.attrs.id ?? '')}]`,
      ];
    },
  },

  inline_run_atom: {
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,
    attrs: {
      runUid: { default: '' },
      label: { default: '' },
      mediaId: { default: null },
      widthPx: { default: null },
      heightPx: { default: null },
    },
    toDOM(node) {
      return [
        'span',
        {
          class: 'pf-inline-atom',
          'data-run-uid': String(node.attrs.runUid ?? ''),
        },
        String(node.attrs.label ?? ''),
      ];
    },
  },
};

const marks: Record<string, MarkSpec> = {
  bold: {
    parseDOM: [
      { tag: 'strong' },
      {
        tag: 'b',
        getAttrs(dom) {
          return (dom as HTMLElement).style.fontWeight !== 'normal' ? null : false;
        },
      },
      {
        style: 'font-weight',
        getAttrs(value) {
          return typeof value === 'string' && /^(bold(er)?|[6-9]\d{2})$/.test(value) ? null : false;
        },
      },
    ],
    toDOM() {
      return ['span', { style: 'font-weight:700' }, 0];
    },
  },

  italic: {
    parseDOM: [
      { tag: 'em' },
      { tag: 'i' },
      { style: 'font-style=italic' },
    ],
    toDOM() {
      return ['span', { style: 'font-style:italic' }, 0];
    },
  },

  underline: {
    parseDOM: [
      { tag: 'u' },
      {
        style: 'text-decoration',
        getAttrs(value) {
          return typeof value === 'string' && value.includes('underline') ? null : false;
        },
      },
    ],
    toDOM() {
      return ['span', { style: 'text-decoration:underline' }, 0];
    },
  },

  strike: {
    parseDOM: [
      { tag: 's' },
      { tag: 'strike' },
      {
        style: 'text-decoration',
        getAttrs(value) {
          return typeof value === 'string' && value.includes('line-through') ? null : false;
        },
      },
    ],
    toDOM() {
      return ['span', { style: 'text-decoration:line-through' }, 0];
    },
  },

  doubleStrike: {
    toDOM() {
      return ['span', { style: 'text-decoration:line-through double' }, 0];
    },
  },

  caps: {
    toDOM() {
      return ['span', { style: 'text-transform:uppercase' }, 0];
    },
  },

  smallCaps: {
    toDOM() {
      return ['span', { style: 'font-variant:small-caps' }, 0];
    },
  },

  vertAlign: {
    attrs: {
      value: { default: 'superscript' },
    },
    parseDOM: [
      { tag: 'sup', getAttrs: () => ({ value: 'superscript' }) },
      { tag: 'sub', getAttrs: () => ({ value: 'subscript' }) },
    ],
    toDOM(mark) {
      return mark.attrs.value === 'subscript' ? ['sub', 0] : ['sup', 0];
    },
  },

  textStyle: {
    attrs: {
      font: { default: null },
      sizePt: { default: null },
      color: { default: null },
      highlight: { default: null },
      shading: { default: null },
    },
    parseDOM: [
      {
        tag: 'span[style]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          const font = el.style.fontFamily
            ? el.style.fontFamily.replace(/['"]/g, '').split(',')[0]?.trim() || null
            : null;
          const sizePt = parseFontSizePt(el.style.fontSize);
          const color = cssColorToHex(el.style.color);
          const shading = cssColorToHex(el.style.backgroundColor);
          if (font === null && sizePt === null && color === null && shading === null) return false;
          return { font, sizePt, color, highlight: null, shading };
        },
      },
    ],
    toDOM(mark) {
      const css: string[] = [];
      if (typeof mark.attrs.font === 'string' && mark.attrs.font !== '') {
        css.push(`font-family:${mark.attrs.font}`);
      }
      if (typeof mark.attrs.sizePt === 'number' && mark.attrs.sizePt > 0) {
        css.push(`font-size:${String(mark.attrs.sizePt)}pt`);
      }
      if (typeof mark.attrs.color === 'string' && /^[0-9A-Fa-f]{6}$/.test(mark.attrs.color)) {
        css.push(`color:#${mark.attrs.color}`);
      }
      const attrs: Record<string, string> = {};
      if (typeof mark.attrs.shading === 'string' && /^[0-9A-Fa-f]{6}$/.test(mark.attrs.shading)) {
        css.push(`background-color:#${mark.attrs.shading}`);
      } else if (typeof mark.attrs.highlight === 'string' && mark.attrs.highlight !== '') {
        css.push(`background-color:${mark.attrs.highlight}`);
        attrs['data-highlight'] = mark.attrs.highlight;
      }
      if (css.length > 0) attrs.style = css.join(';');
      return ['span', attrs, 0];
    },
  },

  link: {
    attrs: {
      href: { default: '' },
    },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs(dom) {
          const href = sanitizeLinkHref((dom as HTMLElement).getAttribute('href'));
          return href !== null ? { href } : false;
        },
      },
    ],
    toDOM(mark) {
      const safe = sanitizeLinkHref(typeof mark.attrs.href === 'string' ? mark.attrs.href : null) ?? '#';
      return ['a', { href: safe, rel: 'noopener noreferrer' }, 0];
    },
  },

  revisionIns: {
    attrs: {
      id: { default: '' },
      author: { default: '' },
      dateIso: { default: '' },
    },
    excludes: 'revisionIns revisionDel',
    toDOM(mark) {
      return [
        'ins',
        {
          class: 'pf-rev-ins',
          'data-rev-id': String(mark.attrs.id ?? ''),
          title:
            typeof mark.attrs.author === 'string' && mark.attrs.author !== ''
              ? `Ajouté par ${mark.attrs.author}`
              : 'Insertion suivie',
        },
        0,
      ];
    },
  },

  revisionDel: {
    attrs: {
      id: { default: '' },
      author: { default: '' },
      dateIso: { default: '' },
    },
    excludes: 'revisionIns revisionDel',
    toDOM(mark) {
      return [
        'del',
        {
          class: 'pf-rev-del',
          'data-rev-id': String(mark.attrs.id ?? ''),
          title:
            typeof mark.attrs.author === 'string' && mark.attrs.author !== ''
              ? `Supprimé par ${mark.attrs.author}`
              : 'Suppression suivie',
        },
        0,
      ];
    },
  },

  commentAnchor: {
    attrs: {
      id: { default: '' },
    },
    excludes: '',
    inclusive: false,
    toDOM(mark) {
      return [
        'span',
        {
          class: 'pf-comment-highlight',
          'data-comment-id': String(mark.attrs.id ?? ''),
        },
        0,
      ];
    },
  },
};

export const pageforgeSchema = new Schema({ nodes, marks });
