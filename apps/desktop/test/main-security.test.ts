import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checkText } from '@pageforge/spell/node';
import { describe, expect, it } from 'vitest';

import {
  classifyNavigationUrl,
  PathAllowlist,
  sanitizeSpellCheckRequest,
  validateUserDictWord,
} from '../src/main/security.js';
import { addUserDictionaryWord, loadUserDictionary, userDictionaryPath } from '../src/main/user-dict.js';

describe('main-process security guards & personal dictionary', () => {
  it('enforces PathAllowlist strictly and allows renderer-appended .docx/.pdf extensions', () => {
    const allow = new PathAllowlist();
    expect(() => allow.assertWritable('/tmp/unapproved.docx')).toThrow(/non autorisé/i);
    expect(() => allow.assertWritable('')).toThrow(/invalide/i);
    expect(() => allow.assertWritable('/tmp/bad\0name.docx')).toThrow(/invalide/i);

    const picked = allow.authorize('/tmp/pageforge-test-doc');
    expect(allow.has(picked)).toBe(true);
    expect(allow.assertWritable('/tmp/pageforge-test-doc')).toBe(picked);
    expect(allow.assertWritable('/tmp/pageforge-test-doc.docx')).toBe(`${picked}.docx`);
    expect(allow.assertWritable('/tmp/pageforge-test-doc.pdf')).toBe(`${picked}.pdf`);
    expect(() => allow.assertWritable('/tmp/pageforge-test-doc.exe')).toThrow(/non autorisé/i);
  });

  it('classifies navigation URLs cleanly (allow local, external http(s), deny dangerous schemes)', () => {
    expect(classifyNavigationUrl('file:///app/index.html', 'file://')).toBe('allow');
    expect(classifyNavigationUrl('http://localhost:5173/index.html', 'http://localhost:5173')).toBe(
      'allow',
    );
    expect(classifyNavigationUrl('https://www.libreoffice.org/download/', 'file://')).toBe(
      'external',
    );
    expect(classifyNavigationUrl('http://example.org', 'http://localhost:5173')).toBe('external');
    expect(classifyNavigationUrl('javascript:alert(1)', 'file://')).toBe('deny');
    expect(classifyNavigationUrl('data:text/html,<script>alert(1)</script>', 'file://')).toBe(
      'deny',
    );
    expect(classifyNavigationUrl('file:///etc/passwd', 'http://localhost:5173')).toBe('deny');
    expect(classifyNavigationUrl('', 'file://')).toBe('deny');
  });

  it('validates and sanitizes spellCheck IPC payloads and user dictionary words', () => {
    expect(sanitizeSpellCheckRequest(null)).toEqual({ text: '', locale: 'fr' });
    expect(sanitizeSpellCheckRequest({ text: 123, locale: 'de-DE' })).toEqual({
      text: '',
      locale: 'de',
    });
    expect(sanitizeSpellCheckRequest({ text: 'Hello', locale: 'en-US' })).toEqual({
      text: 'Hello',
      locale: 'en',
    });

    expect(validateUserDictWord('  PageForge  ')).toBe('PageForge');
    expect(validateUserDictWord("d'aujourd'hui")).toBe("d'aujourd'hui");
    expect(validateUserDictWord('')).toBeUndefined();
    expect(validateUserDictWord('two words')).toBeUndefined();
    expect(validateUserDictWord('../etc/passwd')).toBeUndefined();
    expect(validateUserDictWord('a'.repeat(85))).toBeUndefined();
  });

  it('persists personal dictionary words atomically and injects them into Hunspell', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pageforge-dict-'));
    try {
      const token = 'ZygomorphixTest';
      expect(checkText(token, 'fr').spelling.some((s) => s.word === token)).toBe(true);

      const added = await addUserDictionaryWord(dir, token, 'fr');
      expect(added).toEqual({ ok: true, word: token });
      expect(readFileSync(userDictionaryPath(dir), 'utf8')).toContain(token);

      const loaded = await loadUserDictionary(dir);
      expect(loaded).toEqual([token]);
      expect(checkText(token, 'fr').spelling.some((s) => s.word === token)).toBe(false);

      await expect(addUserDictionaryWord(dir, 'invalid word!', 'fr')).rejects.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
