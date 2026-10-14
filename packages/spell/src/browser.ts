/**
 * Browser-safe spell façade: grammar rules + thesaurus only.
 * Hunspell lives in the main process (`@pageforge/spell/node` + IPC).
 */

export type { GrammarIssue, SpellCheckResult, SpellIssue, SpellLocale } from './checker-types.js';
export { GRAMMAR_RULES } from './grammar.js';
export { SYNONYMS, lookupSynonyms } from './thesaurus.js';
export type { SpellLocale as Locale } from './grammar.js';
