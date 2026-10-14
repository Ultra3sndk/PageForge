/**
 * Node entry — Hunspell dictionaries + full checker.
 * Import this from Electron main / tests only, never from the renderer.
 */

export { ensureDictionaries, DICTIONARIES, GRAMMAR_RULES, loadHunspellWords } from './dictionaries.js';
export {
  checkDocument,
  checkText,
  suggest,
  synonyms,
  type GrammarIssue,
  type SpellCheckResult,
  type SpellIssue,
  type SpellLocale,
} from './checker.js';
export { SYNONYMS, lookupSynonyms } from './thesaurus.js';
