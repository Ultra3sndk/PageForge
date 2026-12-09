import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checkText } from '@pageforge/spell/node';
import { describe, expect, it } from 'vitest';

import {
  clearRecentFiles,
  isSupportedDocumentPath,
  readRecentFiles,
  recordRecentFile,
} from '../src/main/recent-files.js';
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

    // Batch mail-merge directory allowlist & filename confinement
    expect(() => allow.assertDirectoryWritable('/tmp/unapproved-dir')).toThrow(/non autorisé/i);
    const dir = allow.authorizeDirectory('/tmp/pageforge-batch-dir');
    expect(allow.confineBatchFilePath(dir, 'publipostage-001.docx')).toBe(
      path.resolve(dir, 'publipostage-001.docx'),
    );
    expect(allow.confineBatchFilePath(dir, 'publipostage-002.pdf')).toBe(
      path.resolve(dir, 'publipostage-002.pdf'),
    );
    expect(() => allow.confineBatchFilePath(dir, '../escape.docx')).toThrow(/invalide/i);
    expect(() => allow.confineBatchFilePath(dir, 'sub/file.docx')).toThrow(/invalide/i);
    expect(() => allow.confineBatchFilePath(dir, 'bad.exe')).toThrow(/invalide/i);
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

  it('persists, deduplicates, prunes, and clears recent files safely', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pageforge-recents-'));
    try {
      expect(isSupportedDocumentPath('/tmp/demo.docx')).toBe(true);
      expect(isSupportedDocumentPath('/tmp/demo.odt')).toBe(true);
      expect(isSupportedDocumentPath('/tmp/demo.exe')).toBe(false);
      expect(isSupportedDocumentPath('/tmp/bad\0.docx')).toBe(false);

      const f1 = path.join(dir, 'one.docx');
      const f2 = path.join(dir, 'two.md');
      const f3 = path.join(dir, 'missing.docx');
      writeFileSync(f1, 'a');
      writeFileSync(f2, 'b');

      await recordRecentFile(dir, f1);
      await recordRecentFile(dir, f2);
      await recordRecentFile(dir, f1); // moves f1 back to top without duplicating
      await recordRecentFile(dir, path.join(dir, 'ignored.exe'));

      const list = await readRecentFiles(dir);
      expect(list).toEqual([path.resolve(f1), path.resolve(f2)]);

      // Missing files on disk are automatically pruned on read.
      writeFileSync(f3, 'c');
      await recordRecentFile(dir, f3);
      rmSync(f3);
      expect(await readRecentFiles(dir)).toEqual([path.resolve(f1), path.resolve(f2)]);

      await clearRecentFiles(dir);
      expect(await readRecentFiles(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
