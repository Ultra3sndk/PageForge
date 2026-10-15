/**
 * PDF export via LibreOffice headless (docx → writer_pdf_Export).
 * Isolated UserInstallation per call so concurrent exports do not collide.
 */

import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Cross-process lock — Vitest forks otherwise race on soffice. */
export const SOFFICE_LOCK_PATH = join(tmpdir(), 'pageforge-soffice.lock');

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Read PID written into the lock file; undefined if missing/corrupt. */
export function readSofficeLockPid(lockPath = SOFFICE_LOCK_PATH): number | undefined {
  try {
    const raw = readFileSync(lockPath, 'utf8').trim();
    const pid = Number(raw.split(/\s+/)[0]);
    if (!Number.isInteger(pid) || pid <= 0) return undefined;
    return pid;
  } catch {
    return undefined;
  }
}

/**
 * If the lock file exists but its PID is dead (or unreadable), remove it.
 * Returns true when the lock was removed.
 */
export function clearOrphanSofficeLock(lockPath = SOFFICE_LOCK_PATH): boolean {
  if (!existsSync(lockPath)) return false;
  const pid = readSofficeLockPid(lockPath);
  if (pid !== undefined && isPidAlive(pid)) return false;
  try {
    unlinkSync(lockPath);
    return true;
  } catch {
    return false;
  }
}

function tryAcquireSofficeLock(lockPath = SOFFICE_LOCK_PATH): number | 'busy' {
  clearOrphanSofficeLock(lockPath);
  try {
    const fd = openSync(lockPath, 'wx');
    writeSync(fd, `${String(process.pid)}\n`);
    return fd;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      // Another process may have died between clear and open — retry once.
      if (clearOrphanSofficeLock(lockPath)) {
        try {
          const fd = openSync(lockPath, 'wx');
          writeSync(fd, `${String(process.pid)}\n`);
          return fd;
        } catch (err2) {
          if ((err2 as NodeJS.ErrnoException).code === 'EEXIST') return 'busy';
          throw err2;
        }
      }
      return 'busy';
    }
    throw err;
  }
}

function releaseSofficeLock(fd: number, lockPath = SOFFICE_LOCK_PATH): void {
  try {
    closeSync(fd);
  } catch {
    /* ignore */
  }
  try {
    unlinkSync(lockPath);
  } catch {
    /* ignore */
  }
}

async function withSofficeLock<T>(fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 600_000;
  while (true) {
    const fd = tryAcquireSofficeLock();
    if (fd === 'busy') {
      if (Date.now() > deadline) {
        throw new LibreOfficeExportError('TIMEOUT', 'Verrou LibreOffice indisponible (timeout).');
      }
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    try {
      return await fn();
    } finally {
      releaseSofficeLock(fd);
    }
  }
}

/** Sync lock for spawnSync harnesses in tests. */
export function withSofficeLockSync<T>(fn: () => T): T {
  const deadline = Date.now() + 600_000;
  while (true) {
    const fd = tryAcquireSofficeLock();
    if (fd === 'busy') {
      if (Date.now() > deadline) {
        throw new Error('Verrou LibreOffice indisponible (timeout).');
      }
      const waitUntil = Date.now() + 150;
      while (Date.now() < waitUntil) {
        /* spin — avoid Atomics/SharedArrayBuffer in sync test path */
      }
      continue;
    }
    try {
      return fn();
    } finally {
      releaseSofficeLock(fd);
    }
  }
}

/** Official download page shown in the UI when soffice is missing. */
export const LIBREOFFICE_DOWNLOAD_URL = 'https://www.libreoffice.org/download/';

/** Filter + options required for PageForge PDF export. */
export const WRITER_PDF_FILTER =
  'pdf:writer_pdf_Export:{"ExportBookmarks":true,"ExportNotes":false,"UseTaggedPDF":true,"ExportLinksRelativeFsys":false,"EmbedStandardFonts":true}';

const DEFAULT_TIMEOUT_MS = 180_000;

export class LibreOfficeMissingError extends Error {
  readonly code = 'LIBREOFFICE_MISSING' as const;
  readonly downloadUrl = LIBREOFFICE_DOWNLOAD_URL;

  constructor(message = 'LibreOffice est requis pour exporter en PDF.') {
    super(message);
    this.name = 'LibreOfficeMissingError';
  }
}

export class LibreOfficeExportError extends Error {
  readonly code: 'TIMEOUT' | 'FAILED';

  constructor(code: 'TIMEOUT' | 'FAILED', message: string) {
    super(message);
    this.name = 'LibreOfficeExportError';
    this.code = code;
  }
}

/**
 * Resolve soffice: PAGEFORGE_SOFFICE (must exist if set), then common install paths.
 * An invalid PAGEFORGE_SOFFICE fails immediately — no silent fallback.
 */
export function findSoffice(): string | undefined {
  const fromEnv = process.env.PAGEFORGE_SOFFICE?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    if (!existsSync(fromEnv)) {
      throw new LibreOfficeMissingError(
        `PAGEFORGE_SOFFICE pointe vers un chemin invalide : ${fromEnv}. ` +
          `Corrigez la variable ou désinstallez-la. Téléchargement : ${LIBREOFFICE_DOWNLOAD_URL}`,
      );
    }
    return fromEnv;
  }
  const candidates = [
    join(homedir(), 'Applications/LibreOffice.app/Contents/MacOS/soffice'),
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
    '/usr/bin/soffice',
    '/usr/local/bin/soffice',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function runSoffice(
  soffice: string,
  args: string[],
  timeoutMs: number,
): Promise<{ status: number | null; timedOut: boolean; stderr: string; stdout: string }> {
  return new Promise((resolve) => {
    const child = spawn(soffice, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      resolve({ status: null, timedOut: true, stderr, stdout });
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ status: 1, timedOut: false, stderr: err.message, stdout });
    });
    child.on('close', (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ status, timedOut: false, stderr, stdout });
    });
  });
}

/**
 * Write docx bytes to a temp folder, convert with soffice, return PDF bytes.
 * Always cleans the temp directory (docx, pdf, UserInstallation profile).
 */
export async function docxBytesToPdf(
  docxBytes: Uint8Array,
  options?: { timeoutMs?: number },
): Promise<Uint8Array> {
  const soffice = findSoffice();
  if (soffice === undefined) {
    throw new LibreOfficeMissingError(
      `LibreOffice est requis pour exporter en PDF. Téléchargez-le sur ${LIBREOFFICE_DOWNLOAD_URL}`,
    );
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return withSofficeLock(async () => {
    const root = mkdtempSync(join(tmpdir(), 'pageforge-pdf-'));
    const profileDir = join(root, 'lo-profile');
    const workDir = join(root, 'work');
    try {
      mkdirSync(workDir, { recursive: true });
      mkdirSync(profileDir, { recursive: true });

      const docxPath = join(workDir, 'document.docx');
      writeFileSync(docxPath, docxBytes);

      const profileUrl = pathToFileURL(profileDir).href;
      const result = await runSoffice(
        soffice,
        [
          `-env:UserInstallation=${profileUrl}`,
          '--headless',
          '--norestore',
          '--nologo',
          '--nofirststartwizard',
          '--convert-to',
          WRITER_PDF_FILTER,
          '--outdir',
          workDir,
          docxPath,
        ],
        timeoutMs,
      );

      if (result.timedOut) {
        throw new LibreOfficeExportError(
          'TIMEOUT',
          `Export PDF LibreOffice dépassé (${String(timeoutMs)} ms).`,
        );
      }
      if (result.status !== 0) {
        throw new LibreOfficeExportError(
          'FAILED',
          `LibreOffice a échoué (code ${String(result.status)}): ${result.stderr || result.stdout || 'sans détail'}`,
        );
      }

      const pdfPath = join(workDir, 'document.pdf');
      if (!existsSync(pdfPath)) {
        throw new LibreOfficeExportError(
          'FAILED',
          `LibreOffice n'a pas produit de PDF (${result.stderr || result.stdout || 'sans détail'}).`,
        );
      }
      return new Uint8Array(readFileSync(pdfPath));
    } finally {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        /* ignore cleanup races */
      }
    }
  });
}
