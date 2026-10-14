import type { SpellLocale } from './grammar.js';

export type { SpellLocale };

export interface SpellIssue {
  word: string;
  offset: number;
  length: number;
  suggestions: string[];
  locale: SpellLocale;
}

export interface GrammarIssue {
  message: string;
  offset: number;
  length: number;
  locale: SpellLocale;
}

export interface SpellCheckResult {
  spelling: SpellIssue[];
  grammar: GrammarIssue[];
}
