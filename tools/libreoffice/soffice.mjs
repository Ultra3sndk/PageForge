/**
 * Resolves the LibreOffice soffice binary on this machine.
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  path.join(homedir(), 'Applications/LibreOffice.app/Contents/MacOS/soffice'),
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  'soffice',
];

export function findSoffice() {
  for (const candidate of CANDIDATES) {
    if (candidate === 'soffice') return candidate;
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}
