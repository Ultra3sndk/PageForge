/**
 * Atomic file writes for the main process.
 */

import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

let temporaryCounter = 0;

/** Writes bytes so the target is either the old file or the complete new one. */
export async function writeFileAtomic(target: string, bytes: Uint8Array): Promise<void> {
  const directory = path.dirname(target);
  await mkdir(directory, { recursive: true });
  temporaryCounter += 1;
  const temporary = path.join(
    directory,
    `.${path.basename(target)}.${process.pid.toString(36)}${temporaryCounter.toString(36)}${Date.now().toString(36)}.tmp`,
  );

  const handle = await open(temporary, 'w');
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }

  try {
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function readFileBytes(target: string): Promise<Uint8Array> {
  const buffer = await readFile(target);
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

export async function writeTextFile(target: string, text: string): Promise<void> {
  await writeFileAtomic(target, new TextEncoder().encode(text));
}

export async function readTextFile(target: string): Promise<string> {
  return readFile(target, 'utf8');
}

export async function ensureDir(target: string): Promise<void> {
  await mkdir(target, { recursive: true });
}

export { writeFile };
