/**
 * Hunspell dictionaries (FR / EN / DE) loaded from `dictionary-*` npm packages.
 *
 * Runtime resolution uses `createRequire` so `.aff`/`.dic` paths work in ESM
 * without copying files into `resources/dicts/` (Electron can bundle node_modules).
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import nspell from 'nspell';

type NSpell = ReturnType<typeof nspell>;

export type SpellLocale = 'fr' | 'en' | 'de';

const LOCALE_PACKAGES: Record<SpellLocale, string> = {
  fr: 'dictionary-fr',
  en: 'dictionary-en',
  de: 'dictionary-de',
};

const require = createRequire(import.meta.url);

function loadHunspellFromPackage(packageName: string): NSpell {
  const packageDir = dirname(require.resolve(packageName));
  const aff = readFileSync(join(packageDir, 'index.aff'));
  const dic = readFileSync(join(packageDir, 'index.dic'));
  return nspell(aff, dic);
}

/** Live Hunspell instances (nspell) per locale. */
export const DICTIONARIES: Record<SpellLocale, NSpell> = {
  fr: loadHunspellFromPackage(LOCALE_PACKAGES.fr),
  en: loadHunspellFromPackage(LOCALE_PACKAGES.en),
  de: loadHunspellFromPackage(LOCALE_PACKAGES.de),
};

const GRAMMAR_FR: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /\bje\s+suis\s+aller\b/i, message: 'Accord infinitif : « je suis allé(e) »' },
  { pattern: /\bmalgré\s+que\b/i, message: 'Préférer « bien que » à « malgré que »' },
  { pattern: /\bau\s+jour\s+d['']aujourd['']hui\b/i, message: 'Redondance : « aujourd’hui » suffit' },
];

const GRAMMAR_EN: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /\byour\s+welcome\b/i, message: 'Use « you\'re welcome »' },
  { pattern: /\bits\s+a\b/i, message: 'Check « it\'s » vs « its »' },
  { pattern: /\bcould\s+of\b/i, message: 'Use « could have », not « could of »' },
];

const GRAMMAR_DE: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /\bwegen\s+dem\b/i, message: 'Genitiv : « wegen des … »' },
  { pattern: /\bdas\s+selbe\b/i, message: 'Orthographe : « dasselbe »' },
  { pattern: /\bich\s+habe\s+gemacht\b/i, message: 'Prüfen Sie « ich habe … gemacht » vs Perfektform' },
];

export const GRAMMAR_RULES: Record<SpellLocale, Array<{ pattern: RegExp; message: string }>> = {
  fr: GRAMMAR_FR,
  en: GRAMMAR_EN,
  de: GRAMMAR_DE,
};

/** Merges extra Hunspell-like word lines (`word/flags`) into a locale dictionary. */
export function loadHunspellWords(locale: SpellLocale, dicBody: string): void {
  DICTIONARIES[locale].personal(dicBody);
}
