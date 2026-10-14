/**
 * Compact built-in word lists (Hunspell .dic subset) for FR / EN / DE.
 *
 * Production builds can replace these with full Hunspell dictionaries loaded
 * from `resources/dicts/*.aff` + `*.dic`. The checker API stays identical.
 */

export type SpellLocale = 'fr' | 'en' | 'de';

const FR = `
le la les un une des et ou mais donc car je tu il elle nous vous ils elles
être avoir faire dire aller voir savoir pouvoir vouloir venir devoir falloir
bonjour merci salut oui non peut-être aujourd'hui demain hier document page
paragraphe titre style police taille couleur alignement tableau image forme
zone texte en-tête pied page note bas commentaire révision orthographe
grammaire synonymes français anglais allemand correcteur dictionnaire
`.trim();

const EN = `
the a an and or but if then else when while for of to in on at by with from
is are was were be been being have has had do does did will would can could
hello thanks yes no maybe today tomorrow yesterday document page paragraph
heading title style font size color alignment table image shape text box
header footer footnote endnote comment revision spelling grammar thesaurus
english french german checker dictionary microsoft word compatible
`.trim();

const DE = `
der die das ein eine und oder aber wenn dann sonst für von zu in an mit aus
ist sind war waren sein haben hat hatte machen gehen kommen sehen können
hallo danke ja nein vielleicht heute morgen gestern dokument seite absatz
überschrift stil schrift größe farbe ausrichtung tabelle bild form text
kopfzeile fußzeile fußnote endnote kommentar überarbeitung rechtschreibung
grammatik synonym deutsch französisch englisch prüfer wörterbuch
`.trim();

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
];

const SYNONYMS: Record<SpellLocale, Record<string, string[]>> = {
  fr: {
    bonjour: ['salut', 'bonjour', 'allô'],
    document: ['fichier', 'texte', 'écrit'],
    rapide: ['vite', 'prompt', 'expéditif'],
    beau: ['joli', 'magnifique', 'élégant'],
  },
  en: {
    hello: ['hi', 'hey', 'greetings'],
    document: ['file', 'paper', 'text'],
    quick: ['fast', 'rapid', 'swift'],
    beautiful: ['pretty', 'lovely', 'gorgeous'],
  },
  de: {
    hallo: ['hi', 'guten tag', 'grüß dich'],
    dokument: ['datei', 'schriftstück', 'text'],
    schnell: ['rasch', 'zügig', 'flink'],
    schön: ['hübsch', 'reizend', 'prachtvoll'],
  },
};

function tokenizeDict(raw: string): Set<string> {
  const set = new Set<string>();
  for (const token of raw.split(/\s+/)) {
    const w = token.toLowerCase().replace(/\|.*/, '');
    if (w.length > 0) set.add(w);
  }
  return set;
}

export const DICTIONARIES: Record<SpellLocale, Set<string>> = {
  fr: tokenizeDict(FR),
  en: tokenizeDict(EN),
  de: tokenizeDict(DE),
};

export const GRAMMAR_RULES: Record<SpellLocale, Array<{ pattern: RegExp; message: string }>> = {
  fr: GRAMMAR_FR,
  en: GRAMMAR_EN,
  de: GRAMMAR_DE,
};

export { SYNONYMS };

/** Merges extra Hunspell-like word lines (`word/flags`) into a locale dict. */
export function loadHunspellWords(locale: SpellLocale, dicBody: string): void {
  for (const line of dicBody.split(/\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || /^\d+$/.test(trimmed)) continue;
    const word = trimmed.split('/')[0]?.toLowerCase();
    if (word !== undefined && word.length > 0) DICTIONARIES[locale].add(word);
  }
}
