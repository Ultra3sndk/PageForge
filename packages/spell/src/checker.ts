/**
 * Hunspell checker façade (nspell + grammar + thesaurus) — Node only.
 */

import { documentPlainText, type DocumentModel } from '@pageforge/model';

import type { GrammarIssue, SpellCheckResult, SpellIssue } from './checker-types.js';
import { getDictionary, loadHunspellWords, normalizeLocale, type SpellLocale } from './dictionaries.js';
import { GRAMMAR_RULES } from './grammar.js';
import { lookupSynonyms } from './thesaurus.js';

export type { GrammarIssue, SpellCheckResult, SpellIssue, SpellLocale };

/** Suggests corrections via Hunspell (preserves word casing for German nouns & proper nouns). */
export function suggest(word: string, locale: SpellLocale, limit = 5): string[] {
  const safeLocale = normalizeLocale(locale);
  const speller = getDictionary(safeLocale);
  if (speller.correct(word)) return [];
  const raw = speller.suggest(word);
  return raw.slice(0, limit);
}

/** Checks a plain string with case-aware Hunspell and multi-match grammar scanning. */
export function checkText(text: string, locale: SpellLocale = 'fr'): SpellCheckResult {
  const safeLocale = normalizeLocale(locale);
  const spelling: SpellIssue[] = [];
  const grammar: GrammarIssue[] = [];
  const speller = getDictionary(safeLocale);
  const suggestionCache = new Map<string, string[]>();
  const re = /[\p{L}'’-]{2,}/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const raw = match[0];
    const leadTrim = /^['’-]+/.exec(raw)?.[0].length ?? 0;
    const word = raw.replace(/^['’-]+|['’-]+$/g, '');
    if (word.length < 2) continue;
    // Normalize typographic apostrophe to straight apostrophe for Hunspell lookup.
    const lookup = word.replaceAll('’', "'");
    if (!speller.correct(lookup)) {
      let suggestions = suggestionCache.get(lookup);
      if (suggestions === undefined) {
        suggestions = speller.suggest(lookup).slice(0, 5);
        suggestionCache.set(lookup, suggestions);
      }
      spelling.push({
        word,
        offset: match.index + leadTrim,
        length: word.length,
        suggestions,
        locale: safeLocale,
      });
    }
  }
  for (const rule of GRAMMAR_RULES[safeLocale]) {
    const flags = rule.pattern.flags.includes('g')
      ? rule.pattern.flags
      : `${rule.pattern.flags}g`;
    const globalRe = new RegExp(rule.pattern.source, flags);
    let m: RegExpExecArray | null;
    while ((m = globalRe.exec(text)) !== null) {
      grammar.push({
        message: rule.message,
        offset: m.index,
        length: m[0]?.length ?? 0,
        locale: safeLocale,
      });
      if (m[0]?.length === 0) globalRe.lastIndex += 1;
    }
  }
  return { spelling, grammar };
}

/** Checks a document body, normalizing BCP-47 language tags safely. */
export function checkDocument(
  doc: DocumentModel,
  locale: SpellLocale = normalizeLocale(doc.meta.language),
): SpellCheckResult {
  return checkText(documentPlainText(doc), normalizeLocale(locale));
}

/** Thesaurus lookup. */
export function synonyms(word: string, locale: SpellLocale = 'fr'): string[] {
  return lookupSynonyms(word, normalizeLocale(locale));
}

export { loadHunspellWords };
