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

import { GRAMMAR_RULES, type SpellLocale } from './grammar.js';

export type { SpellLocale };
export { GRAMMAR_RULES };

type NSpell = ReturnType<typeof nspell>;

const LOCALE_PACKAGES: Record<SpellLocale, string> = {
  fr: 'dictionary-fr',
  en: 'dictionary-en',
  de: 'dictionary-de',
};

let requireFn: NodeRequire | undefined;
let cache: Partial<Record<SpellLocale, NSpell>> | undefined;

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

/** Ensures dictionaries are loaded (idempotent). Call from Node only. */
export function ensureDictionaries(): Record<SpellLocale, NSpell> {
  if (cache === undefined) {
    cache = {
      fr: loadHunspellFromPackage(LOCALE_PACKAGES.fr),
      en: loadHunspellFromPackage(LOCALE_PACKAGES.en),
      de: loadHunspellFromPackage(LOCALE_PACKAGES.de),
    };
  }
  return cache as Record<SpellLocale, NSpell>;
}

/** Live Hunspell instances — lazy so importing this module does not touch disk until used. */
export const DICTIONARIES: Record<SpellLocale, NSpell> = new Proxy({} as Record<SpellLocale, NSpell>, {
  get(_target, prop: string | symbol) {
    if (prop === 'fr' || prop === 'en' || prop === 'de') {
      return ensureDictionaries()[prop];
    }
    return undefined;
  },
});

/** Merges extra Hunspell-like word lines (`word/flags`) into a locale dictionary. */
export function loadHunspellWords(locale: SpellLocale, dicBody: string): void {
  DICTIONARIES[locale].personal(dicBody);
}
