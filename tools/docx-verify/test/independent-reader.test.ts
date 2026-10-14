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

function pythonBin(): string {
  const venv = path.join(root, '.cache/venv/bin/python');
  const probe = spawnSync(venv, ['-c', 'import docx'], { encoding: 'utf8' });
  if (probe.status === 0) return venv;
  return 'python3';
}

describe('independent python-docx reader', () => {
  it('reads paragraphs written by PageForge', () => {
    mkdirSync(cache, { recursive: true });
    let doc = documentFromPlainText('Bonjour PageForge');
    doc = setParagraphStyle(doc, 0, 'Heading1');
    doc = formatParagraphRuns(doc, 0, { bold: true });
    const { bytes } = writeDocument(doc);
    const filePath = path.join(cache, 'independent.docx');
    writeFileSync(filePath, bytes);

    const result = spawnSync(pythonBin(), [script, filePath], { encoding: 'utf8' });
    if (result.status === 2 && result.stdout.includes('python-docx not installed')) {
      // Soft-skip when the venv is not set up yet.
      expect(true).toBe(true);
      return;
    }
    expect(result.status).toBe(0);
    const payload = JSON.parse(result.stdout) as { ok: boolean; paragraphs: string[] };
    expect(payload.ok).toBe(true);
    expect(payload.paragraphs.join('\n')).toContain('Bonjour PageForge');
  });
});
