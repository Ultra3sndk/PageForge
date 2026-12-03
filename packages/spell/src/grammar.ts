/**
 * Lightweight grammar heuristics (no Node APIs — safe for the renderer).
 */

export type SpellLocale = 'fr' | 'en' | 'de';

/** Normalizes BCP-47 tags (`fr-FR`, `en-US`, `de-DE`) or unknown values to a supported SpellLocale. */
export function normalizeLocale(raw: string | undefined): SpellLocale {
  if (raw === undefined) return 'fr';
  const base = raw.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'en') return 'en';
  if (base === 'de') return 'de';
  return 'fr';
}

const GRAMMAR_FR: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /\bje\s+suis\s+aller\b/i, message: 'Accord infinitif : « je suis allé(e) »' },
  { pattern: /\bmalgré\s+que\b/i, message: 'Préférer « bien que » à « malgré que »' },
  { pattern: /\bau\s+jour\s+d['’]aujourd['’]hui\b/i, message: 'Redondance : « aujourd’hui » suffit' },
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
