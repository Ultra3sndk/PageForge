import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  clearRecovery,
  confinedRecoveryPath,
  isRecoveryFileName,
  readRecovery,
  writeRecovery,
} from '../src/main/recovery.js';

describe('recovery journal', () => {
  it('rejects path traversal in file names', () => {
    expect(isRecoveryFileName('../etc/passwd')).toBe(false);
    expect(isRecoveryFileName('journal.bin')).toBe(true);
    expect(confinedRecoveryPath('/tmp/rec', '../x')).toBeUndefined();
  });

  it('writes bytes before the manifest and reads them back', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'pageforge-recovery-'));
    try {
      mkdirSync(directory, { recursive: true });
      const bytes = new TextEncoder().encode('hello-pageforge');
      await writeRecovery(directory, { name: 'doc.docx', bytes });
      const recovered = await readRecovery(directory);
      expect(recovered).not.toBeNull();
      expect(recovered?.entry.name).toBe('doc.docx');
      expect(new TextDecoder().decode(recovered?.bytes)).toBe('hello-pageforge');
      expect(readFileSync(path.join(directory, 'recovery.json'), 'utf8')).toContain('doc.docx');
      await clearRecovery(directory);
      expect(await readRecovery(directory)).toBeNull();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
