import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDocument, writeDocument, validateDocxSchema } from '@pageforge/docx-io';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpus = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'word-corpus-open');
const script = path.join(root, 'tools/word/open-check.applescript');
const files = readdirSync(corpus).filter(f => f.endsWith('.docx')).sort();
const wordApp = '/Applications/Microsoft Word.app';
const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';

describe('word open all 23', () => {
  it('opens every PF round-trip', { timeout: 900_000 }, () => {
    if (!runWord || !existsSync(wordApp)) {
      expect(runWord ? existsSync(wordApp) : true).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const failures: string[] = [];
    for (const file of files) {
      const { document } = readDocument(new Uint8Array(readFileSync(path.join(corpus, file))));
      const { bytes } = writeDocument(document);
      const schema = validateDocxSchema(bytes);
      if (!schema.ok) {
        failures.push(`${file}: schema ${schema.issues.map(i=>i.message).join('; ')}`);
        continue;
      }
      const out = path.join(cache, file);
      writeFileSync(out, bytes);
      const check = spawnSync('osascript', [script, out], { encoding: 'utf8', timeout: 40_000 });
      if (check.error && (check.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
        spawnSync('pkill', ['-9', '-x', 'Microsoft Word']);
        failures.push(`${file}: TIMEOUT`);
        continue;
      }
      const outText = (check.stdout || '').trim();
      console.log(file, outText || check.stderr);
      if (!outText.startsWith('ok|')) {
        failures.push(`${file}: ${outText || 'fail'}`);
        spawnSync('osascript', ['-e', `tell application "Microsoft Word" to try\nclose (every document whose name is ${JSON.stringify(file)}) saving no\nend try`]);
      }
    }
    spawnSync('pkill', ['-9', '-x', 'Microsoft Word']);
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
