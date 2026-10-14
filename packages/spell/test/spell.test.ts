import { describe, expect, it } from 'vitest';

import { documentFromPlainText } from '@pageforge/model';

import {
  checkDocument,
  checkText,
  loadHunspellWords,
  suggest,
  synonyms,
} from '../src/index.js';

describe('Hunspell-compatible spell / grammar / thesaurus', () => {
  it('flags unknown words and suggests FR neighbours', () => {
    const result = checkText('bonjour xzzz document', 'fr');
    expect(result.spelling.some((s) => s.word === 'bonjour')).toBe(false);
    expect(result.spelling.some((s) => s.word === 'document')).toBe(false);
    expect(result.spelling.some((s) => s.word === 'xzzz')).toBe(true);
    expect(suggest('documentt', 'fr').length).toBeGreaterThan(0);
  });

  it('checks EN and DE locales', () => {
    const en = checkText('hello qqzz', 'en');
    expect(en.spelling.some((s) => s.word === 'hello')).toBe(false);
    expect(en.spelling.some((s) => s.word === 'qqzz')).toBe(true);
    const de = checkText('hallo qqzz', 'de');
    expect(de.spelling.some((s) => s.word === 'hallo')).toBe(false);
    expect(de.spelling.some((s) => s.word === 'qqzz')).toBe(true);
  });

  it('detects simple grammar issues', () => {
    const fr = checkText('je suis aller au marché', 'fr');
    expect(fr.grammar.length).toBeGreaterThan(0);
    const en = checkText('your welcome friend', 'en');
    expect(en.grammar.length).toBeGreaterThan(0);
  });

  it('returns synonyms and loads hunspell lines', () => {
    expect(synonyms('bonjour', 'fr')).toContain('salut');
    expect(synonyms('contrat', 'fr')).toContain('accord');
    expect(synonyms('hello', 'en').length).toBeGreaterThan(0);
    loadHunspellWords('fr', '2\nnouveau\npageforge\n');
    expect(checkText('pageforge', 'fr').spelling).toHaveLength(0);
  });

  it('checks a document model', () => {
    const doc = documentFromPlainText('bonjour qqzz');
    const result = checkDocument(doc, 'fr');
    expect(result.spelling.some((s) => s.word === 'qqzz')).toBe(true);
  });
});
