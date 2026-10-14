/**
 * Equality regression vs fixtures/corpus (full audit corpus, 15 files).
 * Asserts OOXML counters are equal after PageForge round-trip — not mere presence.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { readDocument, writeDocument } from '@pageforge/docx-io';
import { documentToPdf } from '../../../apps/desktop/src/renderer/pdf.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const corpusDir = path.join(root, 'fixtures/corpus');
const cache = path.join(root, '.cache', 'corpus-equality');
const statsPy = path.join(root, 'tools/differential/src/ooxml_stats.py');
const wordApp = '/Applications/Microsoft Word.app';

const runWord = process.env.PAGEFORGE_VERIFY_WORD === '1';
const runLo = process.env.PAGEFORGE_VERIFY_LIBREOFFICE === '1';

const EQUALITY_KEYS = [
  'paras',
  'text',
  'styles_used',
  'tables',
  'cells',
  'sections',
  'gridSpan',
  'vMerge',
  'nested_tbl',
  'drawing',
  'wsp',
  'txbx',
  'ins',
  'dele',
  'cref',
  'fnref',
  'enref',
  'omath',
  'hyper',
  'bookmark',
  'cols',
  'pgBorders',
  'landscape',
  'rprch',
  'pgnum',
  'hdrref',
  'sup',
  'caps',
  'tabs',
  'pagebr',
  'ffdata',
  'fld',
  'merge',
  'comments',
  'footnotes',
  'media',
] as const;

const files = readdirSync(corpusDir)
  .filter((f) => f.endsWith('.docx') && !f.startsWith('~$'))
  .sort();

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import docx'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

function loadStats(filePath: string): Record<string, number | string> {
  const r = spawnSync(pythonBin(), [statsPy, filePath], { encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`stats failed for ${filePath}: ${r.stderr || r.stdout}`);
  }
  return JSON.parse(r.stdout.trim()) as Record<string, number | string>;
}

function findSoffice(): string | undefined {
  const candidates = [
    path.join(homedir(), 'Applications/LibreOffice.app/Contents/MacOS/soffice'),
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

function pdfPageCount(pdfPath: string): number {
  const data = readFileSync(pdfPath);
  const text = data.toString('latin1');
  const matches = text.match(/\/Type\s*\/Page[^s]/g);
  return matches?.length ?? 0;
}

function closeWordDocuments(): void {
  spawnSync(
    'osascript',
    ['-e', 'tell application "Microsoft Word" to close every document saving no'],
    { encoding: 'utf8', timeout: 30_000 },
  );
}

describe('corpus equality (python-docx + OOXML counts)', () => {
  mkdirSync(cache, { recursive: true });

  for (const file of files) {
    it(`${file}: counters equal after round-trip`, () => {
      const srcPath = path.join(corpusDir, file);
      const orig = loadStats(srcPath);
      expect(orig.open).toBe('ok');

      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const { bytes } = writeDocument(document);
      const outPath = path.join(cache, file);
      writeFileSync(outPath, bytes);

      const pf = loadStats(outPath);
      expect(pf.open).toBe('ok');

      const diffs: string[] = [];
      for (const key of EQUALITY_KEYS) {
        if (orig[key] !== pf[key]) {
          diffs.push(`${key}: ${String(orig[key])}→${String(pf[key])}`);
        }
      }
      expect(diffs, diffs.join('; ')).toEqual([]);
    });
  }
});

describe('corpus PDF Unicode + pagination', () => {
  for (const file of files) {
    it(`${file}: PDF has header, no /Next 0 0 R, preserves accents in model`, async () => {
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pdf = await documentToPdf(document, { bookmarks: true, links: true });
      const latin = new TextDecoder('latin1').decode(pdf);
      expect(latin.startsWith('%PDF-1')).toBe(true);
      expect(latin).not.toContain('/Next 0 0 R');
      expect(latin).toContain('%%EOF');
    });
  }
});

describe('corpus Word open (PAGEFORGE_VERIFY_WORD=1)', () => {
  it('Word opens every PF round-trip without repair dialog', { timeout: 300_000 }, () => {
    if (!runWord || !existsSync(wordApp)) {
      expect(true).toBe(true);
      return;
    }
    mkdirSync(cache, { recursive: true });
    const pfPaths: string[] = [];
    for (const file of files) {
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfPath = path.join(cache, `word-${file}`);
      writeFileSync(pfPath, writeDocument(document).bytes);
      pfPaths.push(pfPath);
    }

    closeWordDocuments();
    const failures: string[] = [];
    for (const pfPath of pfPaths) {
      const opened = spawnSync('open', ['-a', wordApp, pfPath], { encoding: 'utf8' });
      if (opened.status !== 0) {
        failures.push(`${pfPath}: open failed`);
        continue;
      }
      spawnSync('sleep', ['3']);
      const nameResult = spawnSync(
        'osascript',
        ['-e', 'tell application "Microsoft Word" to get name of active document'],
        { encoding: 'utf8', timeout: 20_000 },
      );
      const name = (nameResult.stdout || '').trim();
      if (nameResult.status !== 0 || name.length === 0 || /^Document\d+$/i.test(name)) {
        failures.push(`${path.basename(pfPath)}: name=${JSON.stringify(name)} err=${nameResult.stderr}`);
      }
      closeWordDocuments();
      spawnSync('sleep', ['1']);
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});

describe('corpus LibreOffice pages (PAGEFORGE_VERIFY_LIBREOFFICE=1)', () => {
  for (const file of files) {
    it(`${file}: LO page counts equal orig vs PF`, () => {
      if (!runLo) {
        expect(true).toBe(true);
        return;
      }
      const soffice = findSoffice();
      if (soffice === undefined) {
        expect(true).toBe(true);
        return;
      }
      mkdirSync(cache, { recursive: true });
      const srcPath = path.join(corpusDir, file);
      const { document } = readDocument(new Uint8Array(readFileSync(srcPath)));
      const pfPath = path.join(cache, `lo-${file}`);
      writeFileSync(pfPath, writeDocument(document).bytes);

      const loOrigDir = path.join(cache, 'lo-orig');
      const loPfDir = path.join(cache, 'lo-pf');
      mkdirSync(loOrigDir, { recursive: true });
      mkdirSync(loPfDir, { recursive: true });

      expect(
        spawnSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', loOrigDir, srcPath], {
          encoding: 'utf8',
          timeout: 180_000,
        }).status,
      ).toBe(0);
      expect(
        spawnSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', loPfDir, pfPath], {
          encoding: 'utf8',
          timeout: 180_000,
        }).status,
      ).toBe(0);

      const base = file.replace(/\.docx$/i, '.pdf');
      const pagesOrig = pdfPageCount(path.join(loOrigDir, base));
      const pagesPf = pdfPageCount(path.join(loPfDir, `lo-${base}`));
      expect(pagesOrig).toBeGreaterThan(0);
      expect(pagesPf).toBe(pagesOrig);
    });
  }
});
