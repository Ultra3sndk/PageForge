/**
 * Hunspell dictionaries (FR / EN / DE) — Node-only loader.
 *
 * Must never be imported from the Electron renderer: `createRequire` / `node:fs`
 * break the browser bundle. Main process and tests load via `@pageforge/spell/node`.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import nspell from 'nspell';

import { GRAMMAR_RULES, normalizeLocale, type SpellLocale } from './grammar.js';

export type { SpellLocale };
export { GRAMMAR_RULES, normalizeLocale };

type NSpell = ReturnType<typeof nspell>;

const LOCALE_PACKAGES: Record<SpellLocale, string> = {
  fr: 'dictionary-fr',
  en: 'dictionary-en',
  de: 'dictionary-de',
};

let requireFn: NodeRequire | undefined;
const cache: Partial<Record<SpellLocale, NSpell>> = {};
const personalWords: Record<SpellLocale, Set<string>> = {
  fr: new Set(),
  en: new Set(),
  de: new Set(),
};

function nodeRequire(): NodeRequire {
  if (requireFn === undefined) {
    requireFn = createRequire(import.meta.url);
  }
  return requireFn;
}

function loadHunspellFromPackage(packageName: string): NSpell {
  const packageDir = dirname(nodeRequire().resolve(packageName));
  const aff = readFileSync(join(packageDir, 'index.aff'));
  const dic = readFileSync(join(packageDir, 'index.dic'));
  return nspell(aff, dic);
}

/** Lazily loads a single locale's Hunspell dictionary on demand (avoids blocking main on unused locales). */
export function getDictionary(locale: SpellLocale): NSpell {
  const safe = normalizeLocale(locale);
  let loaded = cache[safe];
  if (loaded === undefined) {
    loaded = loadHunspellFromPackage(LOCALE_PACKAGES[safe]);
    if (personalWords[safe].size > 0) {
      loaded.personal(Array.from(personalWords[safe]).join('\n'));
    }
    cache[safe] = loaded;
  }
  return loaded;
}

/** Registers extra personal words without forcing eager disk loads of unused dictionaries. */
export function registerPersonalWords(
  locale: SpellLocale | 'all',
  words: readonly string[],
): void {
  const targets: SpellLocale[] = locale === 'all' ? ['fr', 'en', 'de'] : [normalizeLocale(locale)];
  const cleaned = words.map((w) => w.trim()).filter((w) => w.length > 0);
  if (cleaned.length === 0) return;
  for (const loc of targets) {
    for (const w of cleaned) personalWords[loc].add(w);
    const loaded = cache[loc];
    if (loaded !== undefined) {
      loaded.personal(cleaned.join('\n'));
    }
  }
}

/** Ensures all dictionaries are loaded (idempotent). Call from Node only. */
export function ensureDictionaries(): Record<SpellLocale, NSpell> {
  return {
    fr: getDictionary('fr'),
    en: getDictionary('en'),
    de: getDictionary('de'),
  };
}

/** Live Hunspell instances — lazy per-locale so only the requested dictionary touches disk. */
export const DICTIONARIES: Record<SpellLocale, NSpell> = new Proxy({} as Record<SpellLocale, NSpell>, {
  get(_target, prop: string | symbol) {
    if (prop === 'fr' || prop === 'en' || prop === 'de') {
      return getDictionary(prop);
    }
    return undefined;
  },
});

/** Merges extra Hunspell-like word lines (`word/flags`) into a locale dictionary. */
export function loadHunspellWords(locale: SpellLocale, dicBody: string): void {
  getDictionary(locale).personal(dicBody);
}
