/**
 * Non-regression against fixtures/corpus (audit corpus).
 *
 * Always: import → export → re-import + python-docx readability + secondary formats.
 * Opt-in Word: PAGEFORGE_VERIFY_WORD=1 (targeted close by exact document name only).
 * (PDF parity is verified in `corpus-equality.test.ts` via `docxBytesToPdf`.)
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentPlainText } from '@pageforge/model';
import { readDocument, writeDocument } from '@pageforge/docx-io';
import { writeMarkdown, writeOdt, writeRtf } from '@pageforge/formats';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'audit-corpus');
const wordApp = '/Applications/Microsoft Word.app';

const wordEnabled = process.env.PAGEFORGE_VERIFY_WORD === '1' && existsSync(wordApp);

const files = readdirSync(corpusDir)
  .filter((f) => f.endsWith('.docx') && !f.startsWith('~$'))
  .sort();

function pythonBin(): string {
  const candidates =
    process.platform === 'win32'
      ? [path.join(root, '.cache/venv/Scripts/python.exe'), 'python', 'python3']
      : [path.join(root, '.cache/venv/bin/python'), 'python3'];
  for (const bin of candidates) {
    const probe = spawnSync(bin, ['-c', 'import docx'], { encoding: 'utf8' });
    if (probe.status === 0) return bin;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

/** Close only documents whose names we opened — never killall / close every. */
function closeWordDocumentsByName(names: string[]): void {
  for (const name of names) {
    const script =
      `tell application "Microsoft Word"\n` +
      `  try\n` +
      `    close (every document whose name is ${JSON.stringify(name)}) saving no\n` +
      `  end try\n` +
      `end tell`;
    spawnSync('osascript', ['-e', script], { encoding: 'utf8', timeout: 30_000 });
  }
}

describe('audit corpus round-trip (always)', () => {
  mkdirSync(cache, { recursive: true });

  for (const file of files) {
    it(`${file}: import/export/reimport + python-docx + formats`, () => {
      const srcPath = path.join(corpusDir, file);
      const srcBytes = new Uint8Array(readFileSync(srcPath));
      const { document, report } = readDocument(srcBytes);
      expect(document.body.length).toBeGreaterThan(0);
      expect(report.preserved.length).toBeGreaterThan(0);

      const { bytes } = writeDocument(document);
      const outPath = path.join(cache, `pf-${file}`);
      writeFileSync(outPath, bytes);

      const round = readDocument(bytes);
      expect(round.document.body.length).toBeGreaterThan(0);
      expect(documentPlainText(round.document).length).toBeGreaterThan(5);

      const py = spawnSync(
        pythonBin(),
        [
          '-c',
          [
            'from docx import Document',
            `d=Document(${JSON.stringify(outPath)})`,
            'ok=True',
            'for p in d.paragraphs:',
            '  try:',
            '    _=p.style.name if p.style is not None else None',
            '  except Exception:',
            '    ok=False',
            "print('OK' if ok else 'FAIL')",
          ].join('\n'),
        ],
        { encoding: 'utf8' },
      );
      expect(py.status).toBe(0);
      expect(py.stdout).toContain('OK');

      if (document.body.some((b) => b.type === 'table')) {
        const md = writeMarkdown(document);
        const rtf = writeRtf(document);
        const odt = writeOdt(document);
        expect(md.length + rtf.length + odt.byteLength).toBeGreaterThan(50);
      }
    });
  }
});

describe('audit corpus Word (opt-in PAGEFORGE_VERIFY_WORD=1)', () => {
  for (const file of files) {
    it.skipIf(!wordEnabled)(`${file}: Word opens PF output without repair dialog`, () => {
      mkdirSync(cache, { recursive: true });

      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfName = `word-in-${file}`;
      const pfPath = path.join(cache, pfName);
      writeFileSync(pfPath, writeDocument(document).bytes);

      const opened = spawnSync('open', ['-a', wordApp, pfPath], { encoding: 'utf8' });
      expect(opened.status).toBe(0);
      spawnSync('sleep', ['4']);

      const nameResult = spawnSync(
        'osascript',
        ['-e', 'tell application "Microsoft Word" to get name of active document'],
        { encoding: 'utf8', timeout: 20_000 },
      );
      expect(nameResult.status, nameResult.stderr || nameResult.stdout).toBe(0);
      const name = nameResult.stdout.trim();
      expect(name.length).toBeGreaterThan(0);
      expect(name.toLowerCase()).toContain('word-in-');
      expect(name).not.toMatch(/^Document\d+$/i);
      closeWordDocumentsByName([name, pfName]);
    });
  }
});
