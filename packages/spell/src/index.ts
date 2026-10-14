export type { GrammarIssue, SpellCheckResult, SpellIssue, SpellLocale } from './checker.js';
export {
  checkDocument,
  checkText,
  loadHunspellWords,
  suggest,
  synonyms,
} from './checker.js';
export { DICTIONARIES, GRAMMAR_RULES, SYNONYMS } from './dictionaries.js';
