import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { writeFileAtomic } from '../src/main/files.js';
import {
  clearRecovery,
  confinedRecoveryPath,
  isRecoveryFileName,
  readRecovery,
  RECOVERY_SCHEMA_VERSION,
  writeRecovery,
} from '../src/main/recovery.js';

describe('recovery journal', () => {
  it('rejects path traversal in file names', () => {
    expect(isRecoveryFileName('../etc/passwd')).toBe(false);
    expect(isRecoveryFileName('journal.bin')).toBe(true);
    expect(confinedRecoveryPath('/tmp/rec', '../x')).toBeUndefined();
  });

  it('writes bytes before the manifest, prunes old journals, and clears cleanly', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'pageforge-recovery-'));
    try {
      mkdirSync(directory, { recursive: true });
      await writeRecovery(directory, {
        name: 'doc.docx',
        bytes: new TextEncoder().encode('v1'),
      });
      await writeRecovery(directory, {
        name: 'doc.docx',
        bytes: new TextEncoder().encode('v2'),
      });
      await writeRecovery(directory, {
        name: 'doc.docx',
        bytes: new TextEncoder().encode('hello-pageforge'),
      });

      const journalFiles = readdirSync(directory).filter((f) => f.endsWith('.bin'));
      expect(journalFiles).toHaveLength(1);

      const recovered = await readRecovery(directory);
      expect(recovered).not.toBeNull();
      expect(recovered?.entry.schemaVersion).toBe(RECOVERY_SCHEMA_VERSION);
      expect(recovered?.entry.name).toBe('doc.docx');
      expect(new TextDecoder().decode(recovered?.bytes)).toBe('hello-pageforge');
      expect(readFileSync(path.join(directory, 'recovery.json'), 'utf8')).toContain('doc.docx');

      await clearRecovery(directory);
      expect(await readRecovery(directory)).toBeNull();
      expect(readdirSync(directory)).toEqual([]);

      // Reject unknown future schemaVersion cleanly.
      writeFileSync(path.join(directory, 'journal-future.bin'), 'x');
      writeFileSync(
        path.join(directory, 'recovery.json'),
        JSON.stringify({
          schemaVersion: 99,
          file: 'journal-future.bin',
          name: 'future.docx',
          savedAt: new Date().toISOString(),
        }),
      );
      expect(await readRecovery(directory)).toBeNull();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('writeFileAtomic writes cleanly without leaving temporary files behind', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'pageforge-atomic-'));
    try {
      const target = path.join(directory, 'out.bin');
      await writeFileAtomic(target, new Uint8Array([1, 2, 3, 4]));
      expect(Array.from(readFileSync(target))).toEqual([1, 2, 3, 4]);
      expect(readdirSync(directory)).toEqual(['out.bin']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
