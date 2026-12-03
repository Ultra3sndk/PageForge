/**
 * Undo / redo stack of document snapshots.
 *
 * Binary media / opaqueParts payloads are immutable base64 strings, so
 * snapshots clone all structural document data while sharing base64 string
 * buffers — avoiding multi-hundred-MB JSON re-serialization on every edit.
 */

import { clone } from './clone.js';
import type { DocumentModel } from './types.js';

export interface HistoryState {
  past: DocumentModel[];
  present: DocumentModel;
  future: DocumentModel[];
  /** Cap on past entries to bound memory. */
  limit: number;
}

/** Lightweight deep snapshot that avoids re-serializing large base64 strings. */
function snapshotDocument(doc: DocumentModel): DocumentModel {
  const { media, opaqueParts, ...structural } = doc;
  const cloned = clone(structural);
  return {
    ...cloned,
    media: media.map((m) => ({ ...m })),
    opaqueParts: opaqueParts !== undefined ? opaqueParts.map((p) => ({ ...p })) : undefined,
  };
}

/** Creates a history with the given document as present. */
export function createHistory(doc: DocumentModel, limit = 100): HistoryState {
  return { past: [], present: snapshotDocument(doc), future: [], limit };
}

/**
 * Records a new present state after a user edit.
 *
 * @param state Current history.
 * @param next Document after the edit.
 * @returns Updated history with cleared redo stack.
 */
export function pushHistory(state: HistoryState, next: DocumentModel): HistoryState {
  const past = [...state.past, state.present];
  const cap = Math.max(0, state.limit);
  while (past.length > cap) past.shift();
  return {
    past,
    present: snapshotDocument(next),
    future: [],
    limit: state.limit,
  };
}

/** Steps back one edit when possible. */
export function undo(state: HistoryState): HistoryState {
  const previous = state.past[state.past.length - 1];
  if (previous === undefined) return state;
  return {
    past: state.past.slice(0, -1),
    present: snapshotDocument(previous),
    future: [state.present, ...state.future],
    limit: state.limit,
  };
}

/** Steps forward one undone edit when possible. */
export function redo(state: HistoryState): HistoryState {
  const next = state.future[0];
  if (next === undefined) return state;
  const past = [...state.past, state.present];
  const cap = Math.max(0, state.limit);
  while (past.length > cap) past.shift();
  return {
    past,
    present: snapshotDocument(next),
    future: state.future.slice(1),
    limit: state.limit,
  };
}

export function canUndo(state: HistoryState): boolean {
  return state.past.length > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.future.length > 0;
}
