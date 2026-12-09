/**
 * Persistent recent-files list (`<userData>/recent-files.json`), atomic write,
 * capped at 10 entries and pruned against disk existence.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { writeFileAtomic } from './files.js';

const MAX_RECENT_FILES = 10;
const SUPPORTED_OPEN_EXTS = new Set(['.docx', '.odt', '.rtf', '.txt', '.md', '.html', '.htm']);

export function recentFilesPath(userDataDir: string): string {
  return path.join(userDataDir, 'recent-files.json');
}

/** Returns true when `filePath` is a supported document file path on disk. */
export function isSupportedDocumentPath(filePath: string): boolean {
  if (typeof filePath !== 'string' || filePath.trim() === '' || filePath.includes('\0')) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  return SUPPORTED_OPEN_EXTS.has(ext);
}

/** Reads persisted recent file paths, keeping only existing supported files. */
export async function readRecentFiles(userDataDir: string): Promise<string[]> {
  try {
    const raw = await readFile(recentFilesPath(userDataDir), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string' || entry.trim() === '' || entry.includes('\0')) continue;
      const resolved = path.resolve(entry);
      if (seen.has(resolved) || !isSupportedDocumentPath(resolved)) continue;
      if (!existsSync(resolved)) continue;
      seen.add(resolved);
      out.push(resolved);
      if (out.length >= MAX_RECENT_FILES) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Moves `filePath` to the top of the recent files list and persists it atomically. */
export async function recordRecentFile(
  userDataDir: string,
  filePath: string,
): Promise<string[]> {
  const existing = await readRecentFiles(userDataDir);
  if (!isSupportedDocumentPath(filePath)) return existing;
  const resolved = path.resolve(filePath);
  const next = [resolved, ...existing.filter((p) => p !== resolved)].slice(0, MAX_RECENT_FILES);
  const payload = new TextEncoder().encode(`${JSON.stringify(next, null, 2)}\n`);
  await writeFileAtomic(recentFilesPath(userDataDir), payload);
  return next;
}

/** Clears the persisted recent files list atomically. */
export async function clearRecentFiles(userDataDir: string): Promise<void> {
  const payload = new TextEncoder().encode('[]\n');
  await writeFileAtomic(recentFilesPath(userDataDir), payload);
}
