/**
 * Minimal ZIP helpers over fflate for OOXML packages.
 */

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type ZipEntries = Record<string, Uint8Array>;

/** Inflates a .docx (or any ZIP) into a path → bytes map. */
export function unzip(bytes: Uint8Array): ZipEntries {
  const raw = unzipSync(bytes);
  const out: ZipEntries = {};
  for (const [name, data] of Object.entries(raw)) {
    if (data !== undefined) out[name] = data;
  }
  return out;
}

/** Deflates a path → bytes map into a ZIP archive. */
export function zip(entries: ZipEntries): Uint8Array {
  return zipSync(entries, { level: 6 });
}

/** Reads a package part as UTF-8 text, or `undefined` when missing. */
export function readText(entries: ZipEntries, path: string): string | undefined {
  const data = entries[path];
  if (data === undefined) return undefined;
  return strFromU8(data);
}

/** Writes a UTF-8 text part. */
export function writeText(entries: ZipEntries, path: string, text: string): void {
  entries[path] = strToU8(text);
}
