/**
 * Undo / redo stack of document snapshots.
 *
 * Phase 0 stores full clones. Later phases may switch to patches; the API
 * (`push`, `undo`, `redo`, `canUndo`, `canRedo`) stays stable for the editor.
 */

import { cloneDocument } from './document.js';
import type { DocumentModel } from './types.js';

export interface HistoryState {
  past: DocumentModel[];
  present: DocumentModel;
  future: DocumentModel[];
  /** Cap on past entries to bound memory. */
  limit: number;
}

/** Creates a history with the given document as present. */
export function createHistory(doc: DocumentModel, limit = 100): HistoryState {
  return { past: [], present: cloneDocument(doc), future: [], limit };
}

/**
 * Records a new present state after a user edit.
 *
 * @param state Current history.
 * @param next Document after the edit.
 * @returns Updated history with cleared redo stack.
 */
export function pushHistory(state: HistoryState, next: DocumentModel): HistoryState {
  const past = [...state.past, cloneDocument(state.present)];
  while (past.length > state.limit) past.shift();
  return {
    past,
    present: cloneDocument(next),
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
    present: cloneDocument(previous),
    future: [cloneDocument(state.present), ...state.future],
    limit: state.limit,
  };
}

/** Steps forward one undone edit when possible. */
export function redo(state: HistoryState): HistoryState {
  const next = state.future[0];
  if (next === undefined) return state;
  return {
    past: [...state.past, cloneDocument(state.present)],
    present: cloneDocument(next),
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
