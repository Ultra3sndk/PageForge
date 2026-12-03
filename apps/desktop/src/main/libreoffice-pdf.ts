/**
 * PDF export via LibreOffice headless (docx → writer_pdf_Export).
 * Isolated UserInstallation per call so concurrent exports do not collide.
 */

import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Cross-process lock — Vitest forks otherwise race on soffice. */
export const SOFFICE_LOCK_PATH = join(tmpdir(), 'pageforge-soffice.lock');

let lockNonce = 0;

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists and belongs to another user.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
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
 * If the lock file exists but its PID is dead (or stale unreadable), remove it.
 * Returns true when the lock was removed.
 */
export function clearOrphanSofficeLock(lockPath = SOFFICE_LOCK_PATH): boolean {
  if (!existsSync(lockPath)) return false;
  const pid = readSofficeLockPid(lockPath);
  if (pid !== undefined && isPidAlive(pid)) return false;
  if (pid === undefined) {
    // Guard against a fresh lock file still being initialized on fallback FS.
    try {
      const st = statSync(lockPath);
      if (Date.now() - st.mtimeMs < 2_000 && st.size === 0) return false;
    } catch {
      return false;
    }
  }
  try {
    unlinkSync(lockPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Acquires lock atomically: writes PID to a private temp file first, then hard-links
 * it onto `lockPath` so `lockPath` NEVER exists empty. Falls back to `wx` if links unsupported.
 */
function createLockFileAtomic(lockPath: string): boolean {
  lockNonce += 1;
  const tmpPath = `${lockPath}.${String(process.pid)}.${String(lockNonce)}.tmp`;
  writeFileSync(tmpPath, `${String(process.pid)}\n`, 'utf8');
  try {
    linkSync(tmpPath, lockPath);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return false;
    if (code === 'EPERM' || code === 'EXDEV' || code === 'ENOSYS') {
      try {
        const fd = openSync(lockPath, 'wx');
        try {
          writeSync(fd, `${String(process.pid)}\n`);
        } finally {
          closeSync(fd);
        }
        return true;
      } catch (err2) {
        if ((err2 as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw err2;
      }
    }
    throw err;
  } finally {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Temp file already cleaned.
    }
  }
}

function tryAcquireSofficeLock(lockPath = SOFFICE_LOCK_PATH): boolean {
  clearOrphanSofficeLock(lockPath);
  if (createLockFileAtomic(lockPath)) return true;
  // Another process may have died between clear and link — retry once.
  if (clearOrphanSofficeLock(lockPath)) {
    return createLockFileAtomic(lockPath);
  }
  return false;
}

function releaseSofficeLock(lockPath = SOFFICE_LOCK_PATH): void {
  // Only remove the lock if we still own it.
  if (readSofficeLockPid(lockPath) !== process.pid) return;
  try {
    unlinkSync(lockPath);
  } catch {
    // Already removed.
  }
}

function sleepSync(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  const view = new Int32Array(sab);
  Atomics.wait(view, 0, 0, ms);
}

async function withSofficeLock<T>(fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 600_000;
  while (true) {
    if (!tryAcquireSofficeLock()) {
      if (Date.now() > deadline) {
        throw new LibreOfficeExportError('TIMEOUT', 'Verrou LibreOffice indisponible (timeout).');
      }
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    try {
      return await fn();
    } finally {
      releaseSofficeLock();
    }
  }
}

/** Sync lock for spawnSync harnesses in tests (sleeps via Atomics.wait — 0% CPU). */
export function withSofficeLockSync<T>(fn: () => T): T {
  const deadline = Date.now() + 600_000;
  while (true) {
    if (!tryAcquireSofficeLock()) {
      if (Date.now() > deadline) {
        throw new Error('Verrou LibreOffice indisponible (timeout).');
      }
      sleepSync(150);
      continue;
    }
    try {
      return fn();
    } finally {
      releaseSofficeLock();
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
 * Resolve soffice: PAGEFORGE_SOFFICE (must exist if set), then common install paths + PATH.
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
    '/opt/homebrew/bin/soffice',
    '/usr/bin/soffice',
    '/usr/local/bin/soffice',
    '/snap/bin/libreoffice',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  // Check PATH as final fallback.
  const locator = process.platform === 'win32' ? 'where' : 'which';
  const probe = spawnSync(locator, ['soffice'], { encoding: 'utf8' });
  if (probe.status === 0) {
    const firstLine = probe.stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    if (firstLine !== undefined && existsSync(firstLine)) return firstLine;
  }
  return undefined;
}

function killProcessTree(childPid: number | undefined, fallbackKill: () => void): void {
  if (process.platform === 'win32' && childPid !== undefined) {
    spawnSync('taskkill', ['/pid', String(childPid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }
  fallbackKill();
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
      killProcessTree(child.pid, () => child.kill('SIGKILL'));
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
        // Ignore cleanup races on Windows file handles.
      }
    }
  });
}
