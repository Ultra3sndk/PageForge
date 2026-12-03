/**
 * Crash recovery journal.
 *
 * Bytes first, then the manifest — never the reverse — so a crash cannot leave
 * a manifest pointing at a missing file. Old journal snapshots are pruned on
 * every write and on clear so disk usage stays bounded.
 */

import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { writeFileAtomic } from './files.js';

export const RECOVERY_SCHEMA_VERSION = 1;

export interface RecoveryEntry {
  schemaVersion?: number;
  file: string;
  documentPath?: string;
  name: string;
  savedAt: string;
}

export interface RecoveredDocument {
  entry: RecoveryEntry;
  bytes: Uint8Array;
}

const MANIFEST = 'recovery.json';
let journalSeq = 0;

export function isRecoveryFileName(file: string): boolean {
  if (file === '' || file === '.' || file === '..') return false;
  if (file.includes('\0')) return false;
  return path.basename(file) === file;
}

export function confinedRecoveryPath(directory: string, file: string): string | undefined {
  if (!isRecoveryFileName(file)) return undefined;
  const root = path.resolve(directory);
  const resolved = path.resolve(root, path.basename(file));
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(prefix)) return undefined;
  return resolved;
}

function asEntry(value: unknown): RecoveryEntry | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== undefined) {
    if (
      typeof candidate.schemaVersion !== 'number' ||
      !Number.isInteger(candidate.schemaVersion) ||
      candidate.schemaVersion < 1 ||
      candidate.schemaVersion > RECOVERY_SCHEMA_VERSION
    ) {
      return undefined;
    }
  }
  if (typeof candidate.file !== 'string' || !isRecoveryFileName(candidate.file)) return undefined;
  if (typeof candidate.name !== 'string' || typeof candidate.savedAt !== 'string') return undefined;
  const entry: RecoveryEntry = {
    schemaVersion:
      typeof candidate.schemaVersion === 'number'
        ? candidate.schemaVersion
        : RECOVERY_SCHEMA_VERSION,
    file: candidate.file,
    name: candidate.name,
    savedAt: candidate.savedAt,
  };
  if (typeof candidate.documentPath === 'string') entry.documentPath = candidate.documentPath;
  return entry;
}

async function pruneOldJournals(directory: string, keepFile?: string): Promise<void> {
  try {
    const entries = await readdir(directory);
    for (const name of entries) {
      if (name === keepFile || !name.startsWith('journal-') || !name.endsWith('.bin')) continue;
      const target = confinedRecoveryPath(directory, name);
      if (target !== undefined) {
        await rm(target, { force: true }).catch(() => {});
      }
    }
  } catch {
    // Directory may not exist yet.
  }
}

/** Writes a recovery copy and prunes older journal files. */
export async function writeRecovery(
  directory: string,
  request: { name: string; documentPath?: string; bytes: Uint8Array },
): Promise<void> {
  await mkdir(directory, { recursive: true });
  journalSeq += 1;
  const file = `journal-${Date.now().toString(36)}-${journalSeq.toString(36)}.bin`;
  const target = confinedRecoveryPath(directory, file);
  if (target === undefined) throw new Error('invalid recovery file name');
  await writeFileAtomic(target, request.bytes);
  const entry: RecoveryEntry = {
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    file,
    name: request.name,
    savedAt: new Date().toISOString(),
  };
  if (request.documentPath !== undefined) entry.documentPath = request.documentPath;
  await writeFileAtomic(
    path.join(directory, MANIFEST),
    new TextEncoder().encode(JSON.stringify(entry)),
  );
  await pruneOldJournals(directory, file);
}

/** Reads the newest recovery journal, if any. */
export async function readRecovery(directory: string): Promise<RecoveredDocument | null> {
  try {
    const raw = await readFile(path.join(directory, MANIFEST), 'utf8');
    const entry = asEntry(JSON.parse(raw) as unknown);
    if (entry === undefined) return null;
    const filePath = confinedRecoveryPath(directory, entry.file);
    if (filePath === undefined) return null;
    const buffer = await readFile(filePath);
    return {
      entry,
      bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
    };
  } catch {
    return null;
  }
}

/** Clears the recovery manifest and all journal `.bin` files. */
export async function clearRecovery(directory: string): Promise<void> {
  const recovered = await readRecovery(directory);
  await rm(path.join(directory, MANIFEST), { force: true });
  if (recovered !== null) {
    const filePath = confinedRecoveryPath(directory, recovered.entry.file);
    if (filePath !== undefined) await rm(filePath, { force: true });
  }
  await pruneOldJournals(directory);
}
