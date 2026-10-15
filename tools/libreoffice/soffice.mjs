/**
 * Resolves the LibreOffice soffice binary on this machine.
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** Same filter options as apps/desktop/src/main/libreoffice-pdf.ts */
export const WRITER_PDF_FILTER =
  'pdf:writer_pdf_Export:{"ExportBookmarks":true,"ExportNotes":false,"UseTaggedPDF":true,"ExportLinksRelativeFsys":false,"EmbedStandardFonts":true}';

const CANDIDATES = [
  path.join(homedir(), 'Applications/LibreOffice.app/Contents/MacOS/soffice'),
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/usr/bin/soffice',
  '/usr/local/bin/soffice',
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
];

/**
 * Resolve soffice. If PAGEFORGE_SOFFICE is set but missing, throw — no silent fallback.
 * @returns {string | undefined}
 */
export function findSoffice() {
  const fromEnv = process.env.PAGEFORGE_SOFFICE?.trim();
  if (fromEnv) {
    if (!existsSync(fromEnv)) {
      throw new Error(
        `PAGEFORGE_SOFFICE pointe vers un chemin invalide : ${fromEnv}`,
      );
    }
    return fromEnv;
  }
  for (const candidate of CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}
