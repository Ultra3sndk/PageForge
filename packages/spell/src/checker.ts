/**
 * Hunspell-compatible checker façade (pure TypeScript dictionaries).
 */

import { documentPlainText, type DocumentModel } from '@pageforge/model';

import {
  DICTIONARIES,
  GRAMMAR_RULES,
  SYNONYMS,
  loadHunspellWords,
  type SpellLocale,
} from './dictionaries.js';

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

/** Levenshtein distance for suggestions. */
function distance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i]![0] = i;
  for (let j = 0; j <= n; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        (dp[i - 1]?.[j] ?? 0) + 1,
        (dp[i]?.[j - 1] ?? 0) + 1,
        (dp[i - 1]?.[j - 1] ?? 0) + cost,
      );
    }
  }
  return dp[m]?.[n] ?? 99;
}

/** Suggests close dictionary words. */
export function suggest(word: string, locale: SpellLocale, limit = 5): string[] {
  const dict = DICTIONARIES[locale];
  const lower = word.toLowerCase();
  if (dict.has(lower)) return [];
  const scored: Array<{ w: string; d: number }> = [];
  for (const candidate of dict) {
    if (Math.abs(candidate.length - lower.length) > 2) continue;
    const d = distance(lower, candidate);
    if (d <= 2) scored.push({ w: candidate, d });
  }
  scored.sort((a, b) => a.d - b.d || a.w.localeCompare(b.w));
  return scored.slice(0, limit).map((s) => s.w);
}

/** Checks a plain string. */
export function checkText(text: string, locale: SpellLocale = 'fr'): SpellCheckResult {
  const spelling: SpellIssue[] = [];
  const grammar: GrammarIssue[] = [];
  const dict = DICTIONARIES[locale];
  const re = /[\p{L}'’-]{2,}/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const word = match[0];
    const lower = word.toLowerCase();
    if (/^\d/.test(lower)) continue;
    if (!dict.has(lower)) {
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
  return SYNONYMS[locale][word.toLowerCase()] ?? [];
}

export { loadHunspellWords };
export type { SpellLocale };
