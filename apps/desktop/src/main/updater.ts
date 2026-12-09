/**
 * SwissNews-style 1-click auto-updater for PageForge.
 *
 * Checks a lightweight remote `latest.json` manifest:
 *   { "version": "1.0.1", "build": 2, "url": "https://…/PageForge-1.0.1-universal.dmg", "sha256": "…" }
 *
 * On macOS, clicking "Installer et relancer" downloads the DMG over HTTPS,
 * verifies its SHA-256 (when declared), mounts it via `hdiutil`, verifies the
 * Apple Developer ID signature (`TeamIdentifier` + `BundleIdentifier`) via
 * `codesign`, copies the app atomically via `ditto`, swaps the running `.app`
 * bundle via a detached helper once this process exits, clears quarantine,
 * and relaunches the updated app automatically.
 */

import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  accessSync,
  constants as fsConstants,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { UpdateStatus } from '../shared/ipc.cjs';

export const DEFAULT_MANIFEST_URL =
  'https://raw.githubusercontent.com/Ultra3sndk/PageForge/master/latest.json';
export const EXPECTED_TEAM_ID = '27UVP5RX47';
export const EXPECTED_BUNDLE_ID = 'com.pageforge.app';
export const APP_BUNDLE_NAME = 'PageForge.app';
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const MAX_REDIRECTS = 5;

export interface UpdateManifest {
  version: string;
  build?: number;
  url: string;
  sha256?: string;
}

/**
 * Numeric semver comparison (`1.0.10` > `1.0.9`), with optional build tie-break
 * when version strings are numerically equal.
 */
export function isNewerVersion(
  candidateVersion: string,
  currentVersion: string,
  candidateBuild?: number,
  currentBuild?: number,
): boolean {
  const parse = (raw: string): number[] =>
    raw
      .trim()
      .replace(/^v/i, '')
      .split(/[.-]/)
      .map((part) => (/^\d+$/.test(part) ? Number.parseInt(part, 10) : Number.NaN))
      .filter((n) => Number.isFinite(n));

  const a = parse(candidateVersion);
  const b = parse(currentVersion);
  if (a.length === 0) return false;

  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left > right;
  }
  if (
    candidateBuild !== undefined &&
    currentBuild !== undefined &&
    Number.isFinite(candidateBuild) &&
    Number.isFinite(currentBuild)
  ) {
    return candidateBuild > currentBuild;
  }
  return false;
}

/** Validates and parses a `latest.json` manifest string (HTTPS URL required unless allowHttpLocalhost). */
export function parseUpdateManifest(
  rawText: string,
  options: { allowHttpLocalhost?: boolean } = {},
): UpdateManifest {
  const data = JSON.parse(rawText) as Record<string, unknown>;
  if (typeof data !== 'object' || data === null) {
    throw new Error('Manifeste de mise à jour invalide.');
  }
  const version = typeof data.version === 'string' ? data.version.trim() : '';
  if (version === '' || !/^\d+(?:\.\d+){1,3}$/.test(version.replace(/^v/i, ''))) {
    throw new Error('Champ "version" invalide dans le manifeste.');
  }
  const urlRaw = typeof data.url === 'string' ? data.url.trim() : '';
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(urlRaw);
  } catch {
    throw new Error('URL de téléchargement invalide.');
  }
  const isHttps = parsedUrl.protocol === 'https:';
  const isLocalTest =
    options.allowHttpLocalhost === true &&
    parsedUrl.protocol === 'http:' &&
    (parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost');
  if (!isHttps && !isLocalTest) {
    throw new Error('URL de téléchargement invalide (HTTPS requis).');
  }

  let build: number | undefined;
  if (typeof data.build === 'number' && Number.isInteger(data.build) && data.build > 0) {
    build = data.build;
  }

  let sha256: string | undefined;
  if (data.sha256 !== undefined) {
    if (typeof data.sha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(data.sha256.trim())) {
      throw new Error('Champ "sha256" invalide dans le manifeste.');
    }
    sha256 = data.sha256.trim().toLowerCase();
  }

  return { version: version.replace(/^v/i, ''), build, url: parsedUrl.toString(), sha256 };
}

/** Resolves the manifest URL from optional user override file, environment variable, or default. */
export function resolveManifestUrl(userDataDir?: string): string {
  if (userDataDir !== undefined) {
    const overrideFile = path.join(userDataDir, 'update-manifest.txt');
    if (existsSync(overrideFile)) {
      const custom = readFileSync(overrideFile, 'utf8').trim();
      if (custom !== '') return custom;
    }
  }
  const envUrl = process.env.PAGEFORGE_UPDATE_URL?.trim();
  if (envUrl !== undefined && envUrl !== '') return envUrl;
  return DEFAULT_MANIFEST_URL;
}

/** Fetches UTF-8 text from an HTTPS (or localhost test HTTP) URL following up to `MAX_REDIRECTS`. */
export function fetchTextWithRedirects(
  rawUrl: string,
  options: { timeoutMs?: number; allowHttpLocalhost?: boolean; redirectsLeft?: number } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const redirectsLeft = options.redirectsLeft ?? MAX_REDIRECTS;

  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      reject(new Error('URL manifeste invalide.'));
      return;
    }
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      options.allowHttpLocalhost === true &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if (!isHttps && !isLocalHttp) {
      reject(new Error('Protocole HTTPS requis pour vérifier les mises à jour.'));
      return;
    }

    const reqFn = isHttps ? httpsRequest : httpRequest;
    const req = reqFn(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'PageForge-Updater/1.0',
          'Cache-Control': 'no-cache',
          Accept: 'application/json',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const loc = res.headers.location;
        if (status >= 300 && status < 400 && typeof loc === 'string' && loc !== '') {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Trop de redirections HTTP.'));
            return;
          }
          const nextUrl = new URL(loc, parsed).toString();
          void fetchTextWithRedirects(nextUrl, {
            ...options,
            redirectsLeft: redirectsLeft - 1,
          }).then(resolve, reject);
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`HTTP ${String(status)}`));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const MAX_MANIFEST_BYTES = 128 * 1024;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_MANIFEST_BYTES) {
            req.destroy(new Error('Manifeste trop volumineux.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('Délai dépassé lors de la vérification des mises à jour.'));
    });
    req.on('error', reject);
    req.end();
  });
}

/** Downloads a binary file over HTTPS (following redirects) and returns its hex SHA-256 digest. */
export function downloadFileWithSha256(
  rawUrl: string,
  destPath: string,
  options: { timeoutMs?: number; allowHttpLocalhost?: boolean; redirectsLeft?: number } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const redirectsLeft = options.redirectsLeft ?? MAX_REDIRECTS;

  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      reject(new Error('URL de téléchargement invalide.'));
      return;
    }
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      options.allowHttpLocalhost === true &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if (!isHttps && !isLocalHttp) {
      reject(new Error('URL de téléchargement invalide (HTTPS requis).'));
      return;
    }

    const reqFn = isHttps ? httpsRequest : httpRequest;
    const req = reqFn(
      parsed,
      {
        method: 'GET',
        headers: { 'User-Agent': 'PageForge-Updater/1.0', 'Cache-Control': 'no-cache' },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const loc = res.headers.location;
        if (status >= 300 && status < 400 && typeof loc === 'string' && loc !== '') {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Trop de redirections lors du téléchargement.'));
            return;
          }
          const nextUrl = new URL(loc, parsed).toString();
          void downloadFileWithSha256(nextUrl, destPath, {
            ...options,
            redirectsLeft: redirectsLeft - 1,
          }).then(resolve, reject);
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`Échec du téléchargement (HTTP ${String(status)}).`));
          return;
        }

        const hash = createHash('sha256');
        const out = createWriteStream(destPath);
        res.on('data', (chunk: Buffer) => {
          hash.update(chunk);
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => resolve(hash.digest('hex')));
        });
        res.on('error', (err) => {
          out.destroy();
          reject(err);
        });
        out.on('error', (err) => {
          req.destroy();
          reject(err);
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('Téléchargement interrompu (timeout).'));
    });
    req.on('error', reject);
    req.end();
  });
}

/** Checks the remote manifest against the installed version & build. */
export async function checkForUpdates(args: {
  currentVersion: string;
  currentBuild?: number;
  manifestUrl: string;
  allowHttpLocalhost?: boolean;
}): Promise<UpdateStatus> {
  try {
    const raw = await fetchTextWithRedirects(args.manifestUrl, {
      allowHttpLocalhost: args.allowHttpLocalhost,
    });
    const manifest = parseUpdateManifest(raw, { allowHttpLocalhost: args.allowHttpLocalhost });
    if (isNewerVersion(manifest.version, args.currentVersion, manifest.build, args.currentBuild)) {
      return {
        state: 'available',
        currentVersion: args.currentVersion,
        latestVersion: manifest.version,
        build: manifest.build,
        url: manifest.url,
        sha256: manifest.sha256,
      };
    }
    return {
      state: 'up-to-date',
      currentVersion: args.currentVersion,
    };
  } catch (err) {
    return {
      state: 'failed',
      currentVersion: args.currentVersion,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Resolves the enclosing `.app` bundle path from an Electron `execPath` on macOS. */
export function resolveCurrentMacAppBundle(execPath: string = process.execPath): string | null {
  if (process.platform !== 'darwin') return null;
  let resolved: string;
  try {
    resolved = realpathSync(execPath);
  } catch {
    return null;
  }
  const marker = `.app${path.sep}Contents${path.sep}MacOS${path.sep}`;
  const idx = resolved.indexOf(marker);
  if (idx < 0) return null;
  const appPath = resolved.slice(0, idx + 4);
  if (path.basename(appPath) !== APP_BUNDLE_NAME) return null;
  return appPath;
}

function runCmd(file: string, args: readonly string[]): { status: number; stdout: string; stderr: string } {
  const res = spawnSync(file, [...args], { encoding: 'utf8' });
  return {
    status: res.status ?? -1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

/**
 * Downloads, cryptographically verifies (SHA-256 + Apple Developer ID codesign),
 * stages, and schedules atomic replacement + relaunch of `PageForge.app` on macOS.
 * Caller must quit the app immediately after this function resolves.
 */
export async function installMacDmgUpdate(args: {
  url: string;
  sha256?: string;
  expectedBundleId?: string;
  expectedTeamId?: string;
  targetAppPath?: string;
}): Promise<void> {
  if (process.platform !== 'darwin') {
    throw new Error('L’installation en 1 clic n’est disponible que sur macOS.');
  }
  const targetApp = args.targetAppPath ?? resolveCurrentMacAppBundle();
  if (targetApp === null) {
    throw new Error(
      'Mise à jour automatique disponible uniquement depuis PageForge.app empaqueté (utilisez « Télécharger le DMG »).',
    );
  }
  const targetDir = path.dirname(targetApp);
  try {
    accessSync(targetDir, fsConstants.W_OK);
  } catch {
    throw new Error(`Impossible d’écrire dans ${targetDir}. Utilisez « Télécharger le DMG ».`);
  }

  const workDir = path.join(tmpdir(), `pageforge-update-${randomUUID()}`);
  const dmgPath = path.join(workDir, 'PageForge.dmg');
  const mountDir = path.join(workDir, 'mount');
  mkdirSync(mountDir, { recursive: true });

  let mounted = false;
  try {
    const actualSha = await downloadFileWithSha256(args.url, dmgPath);
    if (args.sha256 !== undefined && actualSha !== args.sha256.toLowerCase()) {
      throw new Error('Empreinte SHA-256 invalide : téléchargement corrompu.');
    }

    const attach = runCmd('/usr/bin/hdiutil', [
      'attach',
      dmgPath,
      '-nobrowse',
      '-readonly',
      '-mountpoint',
      mountDir,
      '-quiet',
    ]);
    if (attach.status !== 0) {
      throw new Error('Impossible de monter l’image disque de mise à jour.');
    }
    mounted = true;

    const mountedApp = path.join(mountDir, APP_BUNDLE_NAME);
    if (!existsSync(mountedApp)) {
      throw new Error(`${APP_BUNDLE_NAME} introuvable dans le DMG téléchargé.`);
    }

    const verify = runCmd('/usr/bin/codesign', ['--verify', '--deep', '--strict', mountedApp]);
    if (verify.status !== 0) {
      throw new Error(`Signature Apple invalide : ${verify.stderr.trim() || 'vérification échouée'}`);
    }

    const details = runCmd('/usr/bin/codesign', ['-dv', '--verbose=4', mountedApp]);
    const info = `${details.stderr}\n${details.stdout}`;
    const expectedBundle = args.expectedBundleId ?? EXPECTED_BUNDLE_ID;
    const expectedTeam = args.expectedTeamId ?? EXPECTED_TEAM_ID;
    if (
      !info.includes(`Identifier=${expectedBundle}`) ||
      !info.includes(`TeamIdentifier=${expectedTeam}`)
    ) {
      throw new Error('Signature Apple invalide : identifiant ou Team ID inattendu.');
    }

    const stagedApp = path.join(targetDir, `.PageForge-update-${randomUUID()}.app`);
    const copy = runCmd('/usr/bin/ditto', [mountedApp, stagedApp]);
    if (copy.status !== 0) {
      rmSync(stagedApp, { recursive: true, force: true });
      throw new Error('Impossible de copier la nouvelle version.');
    }

    const swapScript = [
      'PID="$1"',
      'STAGED="$2"',
      'TARGET="$3"',
      'BACKUP="${TARGET}.bak.$$"',
      'i=0',
      'while kill -0 "$PID" 2>/dev/null && [ $i -lt 75 ]; do',
      '  sleep 0.2',
      '  i=$((i + 1))',
      'done',
      'if [ -e "$TARGET" ]; then',
      '  mv "$TARGET" "$BACKUP" || exit 1',
      'fi',
      'if mv "$STAGED" "$TARGET"; then',
      '  rm -rf "$BACKUP"',
      '  /usr/bin/xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true',
      '  /usr/bin/open "$TARGET"',
      'else',
      '  if [ -e "$BACKUP" ]; then mv "$BACKUP" "$TARGET"; fi',
      '  rm -rf "$STAGED"',
      '  exit 1',
      'fi',
    ].join('\n');

    const helper = spawn(
      '/bin/sh',
      ['-c', swapScript, 'pageforge-updater', String(process.pid), stagedApp, targetApp],
      { detached: true, stdio: 'ignore' },
    );
    helper.unref();
  } finally {
    if (mounted) {
      runCmd('/usr/bin/hdiutil', ['detach', mountDir, '-force', '-quiet']);
    }
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Reads `CFBundleVersion` numeric build number from Info.plist on macOS (or returns undefined). */
export function readInstalledBuildNumber(execPath: string = process.execPath): number | undefined {
  const appPath = resolveCurrentMacAppBundle(execPath);
  if (appPath === null) return undefined;
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  if (!existsSync(plistPath)) return undefined;
  const res = runCmd('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleVersion', plistPath]);
  if (res.status !== 0) return undefined;
  const n = Number.parseInt(res.stdout.trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
