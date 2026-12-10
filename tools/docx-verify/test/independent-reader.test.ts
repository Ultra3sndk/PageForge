import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { documentFromPlainText, formatParagraphRuns, setParagraphStyle } from '@pageforge/model';
import { writeDocument } from '@pageforge/docx-io';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const cache = path.join(root, '.cache', 'docx-verify');
const script = path.join(root, 'tools/docx-verify/python/verify_roundtrip.py');

function pythonBin(): string | undefined {
  const candidates =
    process.platform === 'win32'
      ? [path.join(root, '.cache/venv/Scripts/python.exe'), 'python', 'python3']
      : [path.join(root, '.cache/venv/bin/python'), 'python3'];
  for (const bin of candidates) {
    if (spawnSync(bin, ['-c', 'import docx'], { encoding: 'utf8' }).status === 0) return bin;
  }
  return undefined;
}

const pyBin = pythonBin();

describe('independent python-docx reader', () => {
  it.skipIf(pyBin === undefined)('reads paragraphs written by PageForge', () => {
    mkdirSync(cache, { recursive: true });
    let doc = documentFromPlainText('Bonjour PageForge');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = formatParagraphRuns(doc, 0, { bold: true });
    const { bytes } = writeDocument(doc);
    const filePath = path.join(cache, 'independent.docx');
    writeFileSync(filePath, bytes);

    const result = spawnSync(pyBin!, [script, filePath], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    const payload = JSON.parse(result.stdout) as { ok: boolean; paragraphs: string[] };
    expect(payload.ok).toBe(true);
    expect(payload.paragraphs.join('\n')).toContain('Bonjour PageForge');
  });
});
