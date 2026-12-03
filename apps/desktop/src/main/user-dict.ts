/**
 * Persistent personal dictionary stored in `<userData>/user-dict.txt`.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { registerPersonalWords, type SpellLocale } from '@pageforge/spell/node';

import { writeFileAtomic } from './files.js';
import { validateUserDictWord } from './security.js';

const USER_DICT_FILE = 'user-dict.txt';

export function userDictionaryPath(userDataDir: string): string {
  return path.join(userDataDir, USER_DICT_FILE);
}

/** Reads persisted personal words from disk and registers them lazily in Hunspell. */
export async function loadUserDictionary(userDataDir: string): Promise<string[]> {
  try {
    const raw = await readFile(userDictionaryPath(userDataDir), 'utf8');
    const words: string[] = [];
    const seen = new Set<string>();
    for (const line of raw.split(/\r?\n/)) {
      const valid = validateUserDictWord(line);
      if (valid !== undefined && !seen.has(valid)) {
        seen.add(valid);
        words.push(valid);
      }
    }
    if (words.length > 0) {
      registerPersonalWords('all', words);
    }
    return words;
  } catch {
    return [];
  }
}

/** Validates, persists atomically, and registers a word in the live Hunspell dictionary. */
export async function addUserDictionaryWord(
  userDataDir: string,
  rawWord: unknown,
  locale: SpellLocale,
): Promise<{ ok: true; word: string }> {
  const word = validateUserDictWord(rawWord);
  if (word === undefined) {
    throw new Error('Mot invalide pour le dictionnaire personnel.');
  }
  const existing = await loadUserDictionary(userDataDir);
  if (!existing.includes(word)) {
    const next = [...existing, word].sort((a, b) => a.localeCompare(b));
    await mkdir(userDataDir, { recursive: true });
    await writeFileAtomic(
      userDictionaryPath(userDataDir),
      new TextEncoder().encode(`${next.join('\n')}\n`),
    );
  }
  registerPersonalWords(locale, [word]);
  registerPersonalWords('all', [word]);
  return { ok: true, word };
}
