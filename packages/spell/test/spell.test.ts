import { describe, expect, it } from 'vitest';

import { documentFromPlainText } from '@pageforge/model';

import {
  checkDocument,
  checkText,
  loadHunspellWords,
  normalizeLocale,
  suggest,
  synonyms,
} from '../src/index.js';

describe('Hunspell-compatible spell / grammar / thesaurus', () => {
  it('flags unknown words, accepts proper nouns, and suggests FR neighbours', () => {
    const result = checkText('bonjour Paris xzzz document', 'fr');
    expect(result.spelling.some((s) => s.word === 'bonjour')).toBe(false);
    expect(result.spelling.some((s) => s.word === 'Paris')).toBe(false);
    expect(result.spelling.some((s) => s.word === 'document')).toBe(false);
    expect(result.spelling.some((s) => s.word === 'xzzz')).toBe(true);
    expect(suggest('documentt', 'fr').length).toBeGreaterThan(0);
  });

  it('checks EN and DE locales including capitalized German nouns', () => {
    const en = checkText('hello qqzz', 'en');
    expect(en.spelling.some((s) => s.word === 'hello')).toBe(false);
    expect(en.spelling.some((s) => s.word === 'qqzz')).toBe(true);
    const de = checkText('hallo Haus Dokument qqzz', 'de');
    expect(de.spelling.some((s) => s.word === 'hallo')).toBe(false);
    expect(de.spelling.some((s) => s.word === 'Haus')).toBe(false);
    expect(de.spelling.some((s) => s.word === 'Dokument')).toBe(false);
    expect(de.spelling.some((s) => s.word === 'qqzz')).toBe(true);
  });

  it('normalizes BCP-47 language tags safely', () => {
    expect(normalizeLocale('fr-FR')).toBe('fr');
    expect(normalizeLocale('de_DE')).toBe('de');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('es-ES')).toBe('fr');
    expect(normalizeLocale(undefined)).toBe('fr');
  });

  it('detects all grammar occurrences per rule in a text', () => {
    const fr = checkText('je suis aller ici et je suis aller là', 'fr');
    expect(fr.grammar.length).toBeGreaterThanOrEqual(2);
    const en = checkText('your welcome friend, your welcome again', 'en');
    expect(en.grammar.length).toBeGreaterThanOrEqual(2);
  });

  it('returns clean deduplicated synonyms and loads hunspell lines', () => {
    const frBonj = synonyms('bonjour', 'fr');
    expect(frBonj).toContain('salut');
    expect(frBonj.every((s) => s === s.trim())).toBe(true);
    expect(new Set(frBonj).size).toBe(frBonj.length);

    expect(synonyms('contrat', 'fr')).toContain('accord');
    expect(synonyms('hello', 'en').length).toBeGreaterThan(0);
    loadHunspellWords('fr', '2\nnouveau\npageforge\n');
    expect(checkText('pageforge', 'fr').spelling).toHaveLength(0);
  });

  it('checks a document model using its BCP-47 meta.language when locale is omitted', () => {
    const doc = documentFromPlainText('bonjour qqzz');
    doc.meta.language = 'fr-FR';
    const result = checkDocument(doc);
    expect(result.spelling.some((s) => s.word === 'qqzz')).toBe(true);

    const esDoc = documentFromPlainText('bonjour qqzz');
    esDoc.meta.language = 'es-ES';
    // Unknown BCP-47 tag must fall back cleanly instead of throwing.
    expect(() => checkDocument(esDoc)).not.toThrow();
  });
});
