/**
 * Pure main-process security guards (path allowlist, navigation classifier, IPC validation).
 *
 * Kept free of Electron runtime imports so every boundary rule is directly unit-tested.
 */

import path from 'node:path';

import { normalizeLocale, type SpellLocale } from '@pageforge/spell/node';

const MAX_SPELLCHECK_TEXT_CHARS = 2_000_000;
const USER_WORD_RE = /^[\p{L}\p{N}][\p{L}\p{N}'’-]{0,79}$/u;
const SAFE_BATCH_FILENAME_RE = /^[\p{L}\p{N}_.-]{1,120}\.(docx|pdf)$/iu;

/** Tracks file paths and directories explicitly chosen by the user via OS dialogs or crash recovery. */
export class PathAllowlist {
  private readonly paths = new Set<string>();
  private readonly directories = new Set<string>();

  authorize(filePath: string): string {
    const resolved = path.resolve(filePath);
    this.paths.add(resolved);
    return resolved;
  }

  authorizeDirectory(dirPath: string): string {
    const resolved = path.resolve(dirPath);
    this.directories.add(resolved);
    return resolved;
  }

  has(filePath: string): boolean {
    return this.paths.has(path.resolve(filePath));
  }

  assertDirectoryWritable(dirPath: string): string {
    if (typeof dirPath !== 'string' || dirPath.trim() === '' || dirPath.includes('\0')) {
      throw new Error('Dossier de sortie invalide.');
    }
    const resolved = path.resolve(dirPath);
    if (!this.directories.has(resolved)) {
      throw new Error(`Dossier de sortie non autorisé : ${dirPath}`);
    }
    return resolved;
  }

  confineBatchFilePath(dirPath: string, rawFileName: string): string {
    const baseDir = this.assertDirectoryWritable(dirPath);
    if (
      typeof rawFileName !== 'string' ||
      rawFileName.includes('/') ||
      rawFileName.includes('\\') ||
      rawFileName.includes('\0') ||
      rawFileName.includes('..') ||
      !SAFE_BATCH_FILENAME_RE.test(rawFileName)
    ) {
      throw new Error(`Nom de fichier batch invalide : ${String(rawFileName)}`);
    }
    const target = path.resolve(baseDir, rawFileName);
    const rel = path.relative(baseDir, target);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Chemin batch hors dossier autorisé : ${rawFileName}`);
    }
    return target;
  }

  assertWritable(filePath: string): string {
    if (typeof filePath !== 'string' || filePath.trim() === '' || filePath.includes('\0')) {
      throw new Error('Chemin de sauvegarde invalide.');
    }
    const resolved = path.resolve(filePath);
    if (this.paths.has(resolved)) return resolved;
    // Allow saving `<picked>.docx` or `<picked>.pdf` when the renderer appends the extension.
    const withoutExt = resolved.replace(/\.(docx|pdf)$/i, '');
    if (this.paths.has(withoutExt)) {
      this.paths.add(resolved);
      return resolved;
    }
    throw new Error(`Chemin de sauvegarde non autorisé : ${filePath}`);
  }

  clear(): void {
    this.paths.clear();
    this.directories.clear();
  }
}

export type NavigationDecision = 'allow' | 'external' | 'deny';

/**
 * Decides how `will-navigate` / `setWindowOpenHandler` should handle a target URL.
 * Only the app's own local origin is allowed inside BrowserWindow; safe `http(s)` URLs
 * are handed off to `shell.openExternal`; everything else (`javascript:`, `data:`, etc.) is denied.
 */
export function classifyNavigationUrl(url: string, allowedOrigin: string): NavigationDecision {
  if (typeof url !== 'string' || url.trim() === '') return 'deny';
  if (allowedOrigin === 'file://') {
    if (url.startsWith('file://')) return 'allow';
  } else {
    try {
      const targetOrigin = new URL(url).origin;
      if (targetOrigin === allowedOrigin) return 'allow';
    } catch {
      return 'deny';
    }
  }
  if (/^https?:\/\//i.test(url)) return 'external';
  return 'deny';
}

/** Validates and normalizes an untrusted IPC `spellCheck` payload. */
export function sanitizeSpellCheckRequest(raw: unknown): { text: string; locale: SpellLocale } {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const rawText = typeof obj.text === 'string' ? obj.text : '';
  const text =
    rawText.length > MAX_SPELLCHECK_TEXT_CHARS
      ? rawText.slice(0, MAX_SPELLCHECK_TEXT_CHARS)
      : rawText;
  const locale = normalizeLocale(typeof obj.locale === 'string' ? obj.locale : undefined);
  return { text, locale };
}

/** Validates a single personal dictionary word (1..80 Unicode letters/digits/apostrophes/hyphens). */
export function validateUserDictWord(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!USER_WORD_RE.test(trimmed)) return undefined;
  return trimmed;
}
