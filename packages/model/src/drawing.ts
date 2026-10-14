/**
 * Images, shapes, text boxes and wrap helpers.
 */

import { upsertMedia } from './document.js';
import {
  defaultImageGeometry,
  pxToEmu,
  type DocumentModel,
  type DrawingGeometry,
  type ImageBlock,
  type ShapeBlock,
  type TextBoxBlock,
  type WrapMode,
} from './types.js';
import { insertBlock } from './document.js';

/** Tiny 1×1 PNG (transparent) as base64 for tests and placeholders. */
export const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Inserts an image block with media payload and optional wrap. */
export function insertImage(
  doc: DocumentModel,
  args: {
    at: number;
    mediaId?: string;
    dataBase64?: string;
    contentType?: string;
    widthPx?: number;
    heightPx?: number;
    alt?: string;
    wrap?: WrapMode;
  },
): DocumentModel {
  const mediaId = args.mediaId ?? `img${String(doc.media.length + 1)}`;
  const widthPx = args.widthPx ?? 320;
  const heightPx = args.heightPx ?? 240;
  const geometry: DrawingGeometry = {
    ...defaultImageGeometry(widthPx, heightPx),
    wrap: args.wrap ?? 'inline',
    name: args.alt ?? mediaId,
    description: args.alt,
  };
  const next = upsertMedia(doc, {
    id: mediaId,
    contentType: args.contentType ?? 'image/png',
    dataBase64: args.dataBase64 ?? TINY_PNG_BASE64,
    extension: 'png',
  });
  const block: ImageBlock = {
    type: 'image',
    mediaId,
    widthPx,
    heightPx,
    alt: args.alt,
    geometry,
  };
  return insertBlock(next, args.at, block);
}

/** Inserts a floating shape. */
export function insertShape(
  doc: DocumentModel,
  args: {
    at: number;
    shapeType?: ShapeBlock['shapeType'];
    wrap?: WrapMode;
    fill?: string;
    stroke?: string;
    widthEmu?: number;
    heightEmu?: number;
  },
): DocumentModel {
  const block: ShapeBlock = {
    type: 'shape',
    shapeType: args.shapeType ?? 'rect',
    fill: args.fill ?? '5B8DEF',
    stroke: args.stroke ?? '1A1F24',
    strokeWidthPt: 1,
    geometry: {
      widthEmu: args.widthEmu ?? pxToEmu(160),
      heightEmu: args.heightEmu ?? pxToEmu(100),
      wrap: args.wrap ?? 'square',
      name: args.shapeType ?? 'rect',
      position: { xEmu: 0, yEmu: 0, relativeFromH: 'column', relativeFromV: 'paragraph' },
    },
  };
  return insertBlock(doc, args.at, block);
}

/** Inserts a text box with optional paragraphs. */
export function insertTextBox(
  doc: DocumentModel,
  args: {
    at: number;
    text?: string;
    wrap?: WrapMode;
    widthEmu?: number;
    heightEmu?: number;
  },
): DocumentModel {
  const block: TextBoxBlock = {
    type: 'textBox',
    fill: 'FFFFFF',
    stroke: '1A1F24',
    geometry: {
      widthEmu: args.widthEmu ?? pxToEmu(200),
      heightEmu: args.heightEmu ?? pxToEmu(80),
      wrap: args.wrap ?? 'square',
      name: 'TextBox',
      position: { xEmu: pxToEmu(20), yEmu: 0, relativeFromH: 'column', relativeFromV: 'paragraph' },
    },
    blocks: [
      {
        type: 'paragraph',
        styleId: 'Normal',
        runs: [{ text: args.text ?? '' }],
      },
    ],
  };
  return insertBlock(doc, args.at, block);
}

/** Changes wrap mode on a drawing block. */
export function setDrawingWrap(
  doc: DocumentModel,
  index: number,
  wrap: WrapMode,
): DocumentModel {
  const block = doc.body[index];
  if (block === undefined) return doc;
  const next = [...doc.body];
  if (block.type === 'image') {
    next[index] = {
      ...block,
      geometry: { ...(block.geometry ?? defaultImageGeometry()), wrap },
    };
  } else if (block.type === 'shape' || block.type === 'textBox') {
    next[index] = { ...block, geometry: { ...block.geometry, wrap } };
  } else {
    return doc;
  }
  return { ...doc, body: next };
}
