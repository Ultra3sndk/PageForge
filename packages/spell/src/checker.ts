/**
 * Hunspell checker façade (nspell + grammar + thesaurus).
 */

import { documentPlainText, type DocumentModel } from '@pageforge/model';

import { DICTIONARIES, GRAMMAR_RULES, loadHunspellWords, type SpellLocale } from './dictionaries.js';
import { lookupSynonyms } from './thesaurus.js';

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

/** Suggests corrections via Hunspell. */
export function suggest(word: string, locale: SpellLocale, limit = 5): string[] {
  const speller = DICTIONARIES[locale];
  const lower = word.toLowerCase();
  if (speller.correct(lower)) return [];
  const raw = speller.suggest(lower);
  return raw.slice(0, limit);
}

/** Checks a plain string. */
export function checkText(text: string, locale: SpellLocale = 'fr'): SpellCheckResult {
  const spelling: SpellIssue[] = [];
  const grammar: GrammarIssue[] = [];
  const speller = DICTIONARIES[locale];
  const re = /[\p{L}'’-]{2,}/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const word = match[0];
    const lower = word.toLowerCase();
    if (/^\d/.test(lower)) continue;
    if (!speller.correct(lower)) {
      spelling.push({
        word,
        offset: match.index,
        length: word.length,
        suggestions: suggest(word, locale),
        locale,
      });
    }
  }
  for (const rule of GRAMMAR_RULES[locale]) {
    const m = rule.pattern.exec(text);
    if (m !== null) {
      grammar.push({
        message: rule.message,
        offset: m.index,
        length: m[0]?.length ?? 0,
        locale,
      });
    }
  }
  return { spelling, grammar };
}

/** Checks a document body. */
export function checkDocument(
  doc: DocumentModel,
  locale: SpellLocale = (doc.meta.language as SpellLocale | undefined) ?? 'fr',
): SpellCheckResult {
  return checkText(documentPlainText(doc), locale);
}

/** Thesaurus lookup. */
export function synonyms(word: string, locale: SpellLocale = 'fr'): string[] {
  return lookupSynonyms(word, locale);
}

export { loadHunspellWords };
export type { SpellLocale };
