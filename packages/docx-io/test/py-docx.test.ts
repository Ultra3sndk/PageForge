import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDocument, writeDocument } from '../src/index.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));

describe('python-docx on PF output', () => {
  it('reads styles without crashing', () => {
    const src = readDocument(new Uint8Array(readFileSync(path.join(root, 'fixtures/corpus/01-styles.docx'))));
    const { bytes } = writeDocument(src.document);
    const outDir = path.join(root, '.cache');
    mkdirSync(outDir, { recursive: true });
    const out = path.join(outDir, 'pf-01.docx');
    writeFileSync(out, bytes);
    const py =
      process.platform === 'win32'
        ? path.join(root, '.cache/venv/Scripts/python.exe')
        : path.join(root, '.cache/venv/bin/python');
    const r = spawnSync(
      py,
      [
        '-c',
        `from docx import Document\nd=Document(${JSON.stringify(out)})\nok=True\ntexts=[]\nfor p in d.paragraphs:\n  try:\n    _=p.style.name if p.style is not None else None\n  except Exception:\n    ok=False\n  texts.append(p.text)\nprint('OK' if ok else 'FAIL')\nprint(chr(10).join(texts[:8]))`,
      ],
      { encoding: 'utf8' },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('OK');
    expect(r.stdout.length).toBeGreaterThan(20);
  });
});
