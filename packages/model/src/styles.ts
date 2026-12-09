/**
 * Style inheritance resolution, CRUD management, and built-in document themes.
 */

import type { DocumentModel, StyleDefinition } from './types.js';

export type DocumentThemeId = 'forge' | 'classic' | 'editorial' | 'slate';

export interface DocumentTheme {
  id: DocumentThemeId;
  label: string;
  description: string;
  headingFont: string;
  bodyFont: string;
  accentColor: string;
  textColor: string;
  mutedColor: string;
}

export const DOCUMENT_THEMES: readonly DocumentTheme[] = [
  {
    id: 'forge',
    label: 'Forge Émeraude',
    description: 'Carlito / Calibri moderne avec titres vert forêt',
    headingFont: 'Calibri',
    bodyFont: 'Calibri',
    accentColor: '0B6E4F',
    textColor: '181D22',
    mutedColor: '5A636D',
  },
  {
    id: 'classic',
    label: 'Classique Word',
    description: 'Cambria & Calibri aux accents bleu bureau',
    headingFont: 'Cambria',
    bodyFont: 'Calibri',
    accentColor: '1F4E79',
    textColor: '1A1F24',
    mutedColor: '595959',
  },
  {
    id: 'editorial',
    label: 'Éditorial',
    description: 'Georgia sérif élégant pour rapports et ouvrages',
    headingFont: 'Georgia',
    bodyFont: 'Georgia',
    accentColor: '7A2E2E',
    textColor: '1F1A17',
    mutedColor: '665D56',
  },
  {
    id: 'slate',
    label: 'Ardoise sobre',
    description: 'Arial épuré à fort contraste typographique',
    headingFont: 'Arial',
    bodyFont: 'Arial',
    accentColor: '2B4162',
    textColor: '111827',
    mutedColor: '4B5563',
  },
];

const PROTECTED_STYLE_IDS = new Set(['Normal', 'Heading1', 'Heading2', 'Heading3', 'Caption']);

/** Resolves a style by walking its `basedOn` inheritance chain safely (cycle-protected). */
export function resolveStyleChain(
  doc: DocumentModel,
  styleId: string,
): StyleDefinition {
  const byId = new Map(doc.styles.map((s) => [s.id, s]));
  const chain: StyleDefinition[] = [];
  const visited = new Set<string>();
  let cur = byId.get(styleId);
  while (cur !== undefined && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.unshift(cur);
    cur = cur.basedOn !== undefined ? byId.get(cur.basedOn) : undefined;
  }

  let resolved: StyleDefinition = {
    id: styleId,
    name: styleId,
    kind: 'paragraph',
    run: { ...(doc.docDefaults?.run ?? {}) },
    align: doc.docDefaults?.align,
    spacing: doc.docDefaults?.spacing !== undefined ? { ...doc.docDefaults.spacing } : undefined,
    indent: doc.docDefaults?.indent !== undefined ? { ...doc.docDefaults.indent } : undefined,
    outlineLevel: 0,
  };

  for (const step of chain) {
    resolved = {
      ...resolved,
      ...step,
      run: { ...(resolved.run ?? {}), ...(step.run ?? {}) },
      spacing:
        step.spacing !== undefined
          ? { ...(resolved.spacing ?? {}), ...step.spacing }
          : resolved.spacing,
      indent:
        step.indent !== undefined
          ? { ...(resolved.indent ?? {}), ...step.indent }
          : resolved.indent,
    };
  }
  return resolved;
}

function stripOpaqueStylesPart(doc: DocumentModel): DocumentModel['opaqueParts'] {
  if (doc.opaqueParts === undefined) return undefined;
  return doc.opaqueParts.filter((p) => p.path !== 'word/styles.xml');
}

/** Creates or updates a style definition in `doc.styles` and invalidates opaque `styles.xml`. */
export function upsertStyle(doc: DocumentModel, style: StyleDefinition): DocumentModel {
  const cleanId = style.id.trim();
  if (cleanId === '') return doc;
  const normalized: StyleDefinition = { ...style, id: cleanId, name: style.name.trim() || cleanId };
  const idx = doc.styles.findIndex((s) => s.id === cleanId);
  const nextStyles =
    idx >= 0
      ? doc.styles.map((s, i) => (i === idx ? normalized : s))
      : [...doc.styles, normalized];
  return {
    ...doc,
    styles: nextStyles,
    opaqueParts: stripOpaqueStylesPart(doc),
  };
}

/** Removes a custom style (built-in styles are protected) and resets referencing paragraphs to Normal. */
export function deleteStyle(doc: DocumentModel, styleId: string): DocumentModel {
  if (PROTECTED_STYLE_IDS.has(styleId)) return doc;
  if (!doc.styles.some((s) => s.id === styleId)) return doc;
  const nextStyles = doc.styles.filter((s) => s.id !== styleId);
  const nextBody = doc.body.map((b) =>
    b.type === 'paragraph' && b.styleId === styleId
      ? { ...b, styleId: 'Normal', pPrRawXml: undefined }
      : b,
  );
  return {
    ...doc,
    styles: nextStyles,
    body: nextBody,
    opaqueParts: stripOpaqueStylesPart(doc),
  };
}

/** Applies a named visual theme (fonts & colors) across `docDefaults` and built-in heading styles. */
export function applyDocumentTheme(doc: DocumentModel, themeId: DocumentThemeId): DocumentModel {
  const theme = DOCUMENT_THEMES.find((t) => t.id === themeId);
  if (theme === undefined) return doc;

  const nextStyles = doc.styles.map((s): StyleDefinition => {
    if (s.id === 'Normal') {
      return {
        ...s,
        run: {
          ...(s.run ?? {}),
          font: theme.bodyFont,
          color: theme.textColor,
        },
      };
    }
    if (s.id === 'Heading1' || s.id === 'Heading2' || s.id === 'Heading3') {
      return {
        ...s,
        run: {
          ...(s.run ?? {}),
          font: theme.headingFont,
          color: s.id === 'Heading3' ? theme.textColor : theme.accentColor,
          bold: true,
        },
      };
    }
    if (s.id === 'Caption') {
      return {
        ...s,
        run: {
          ...(s.run ?? {}),
          font: theme.bodyFont,
          color: theme.mutedColor,
          italic: true,
        },
      };
    }
    return s;
  });

  return {
    ...doc,
    docDefaults: {
      ...(doc.docDefaults ?? {}),
      run: {
        ...(doc.docDefaults?.run ?? {}),
        font: theme.bodyFont,
        color: theme.textColor,
      },
    },
    styles: nextStyles,
    opaqueParts: stripOpaqueStylesPart(doc),
  };
}
