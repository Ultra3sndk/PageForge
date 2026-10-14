export type { GrammarIssue, SpellCheckResult, SpellIssue, SpellLocale } from './checker.js';
export {
  checkDocument,
  checkText,
  loadHunspellWords,
  suggest,
  synonyms,
} from './checker.js';
export { DICTIONARIES, GRAMMAR_RULES } from './dictionaries.js';
export { SYNONYMS } from './thesaurus.js';
