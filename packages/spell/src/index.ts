/**
 * Default package entry for Node (tests, main process).
 * Renderer must not import this — use `@pageforge/spell/browser` + IPC.
 */

export type { GrammarIssue, SpellCheckResult, SpellIssue, SpellLocale } from './checker.js';
export {
  checkDocument,
  checkText,
  loadHunspellWords,
  suggest,
  synonyms,
} from './checker.js';
export { DICTIONARIES, ensureDictionaries, GRAMMAR_RULES } from './dictionaries.js';
export { SYNONYMS, lookupSynonyms } from './thesaurus.js';
