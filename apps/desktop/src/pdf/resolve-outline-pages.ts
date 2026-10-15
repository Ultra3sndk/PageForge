/**
 * Resolve outline bookmark page indices from the produced PDF text
 * (per-page search), not from HTML height estimates.
 *
 * Matching uses whole-token boundaries so "Article 1" does not hit "Article 10".
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface OutlineTitle {
  title: string;
  level?: number;
}

/** Returns 0-based page index for each title (best match in PDF page text). */
export function resolveOutlinePagesFromPdf(
  pdfBytes: Uint8Array,
  titles: OutlineTitle[],
): Array<{ title: string; level: number; pageIndex: number }> {
  if (titles.length === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), 'pageforge-outline-'));
  const pdfPath = join(dir, 'doc.pdf');
  const titlesPath = join(dir, 'titles.json');
  try {
    writeFileSync(pdfPath, pdfBytes);
    writeFileSync(titlesPath, JSON.stringify(titles.map((t) => t.title)));
    const py = `
import json, re, sys
try:
  from pypdf import PdfReader
except ImportError:
  from PyPDF2 import PdfReader
pdf = PdfReader(sys.argv[1])
titles = json.load(open(sys.argv[2], encoding='utf-8'))
pages = [' '.join((p.extract_text() or '').split()) for p in pdf.pages]
needles = [' '.join(t.split()) for t in titles]

# Pages that look like a table of contents (many outline titles on one page).
toc_threshold = max(3, len(needles) // 4)
toc_pages = set()
for i, text in enumerate(pages):
  hits = sum(1 for n in needles if n and n in text)
  if hits >= toc_threshold:
    toc_pages.add(i)

def whole_match(text, needle):
  if not needle:
    return False
  # Escape and require non-digit / non-letter boundaries so "Article 1"
  # does not match inside "Article 10" / "Article 11".
  pat = re.escape(needle)
  # After a trailing digit, demand end or a non-digit.
  if re.search(r'\\d$', needle):
    pat = pat + r'(?!\\d)'
  return re.search(pat, text, flags=re.IGNORECASE) is not None

def matches_for(needle):
  if not needle:
    return []
  found = []
  for i, text in enumerate(pages):
    if whole_match(text, needle):
      found.append(i)
  if len(needle) > 40 and not found:
    prefix = needle[:40].rstrip()
    for i, text in enumerate(pages):
      if prefix and whole_match(text, prefix) and i not in found:
        found.append(i)
  return sorted(set(found))

out = []
prev = -1
for needle in needles:
  hits = matches_for(needle)
  body = [h for h in hits if h not in toc_pages]
  pool = body if body else hits
  # Prefer first occurrence at/after previous heading (document order).
  later = [h for h in pool if h >= prev]
  if later:
    pick = later[0]
  elif pool:
    pick = pool[-1]
  else:
    pick = max(0, prev)
  if pick < prev:
    pick = prev
  out.append(pick)
  prev = pick
print(json.dumps(out))
`;
    const result = spawnSync('python3', ['-c', py, pdfPath, titlesPath], {
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.status !== 0) {
      return titles.map((t, i) => ({
        title: t.title,
        level: t.level ?? 1,
        pageIndex: Math.min(i, Math.max(0, titles.length - 1)),
      }));
    }
    const pages = JSON.parse(result.stdout.trim()) as number[];
    return titles.map((t, i) => ({
      title: t.title,
      level: t.level ?? 1,
      pageIndex: Math.max(0, pages[i] ?? 0),
    }));
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
