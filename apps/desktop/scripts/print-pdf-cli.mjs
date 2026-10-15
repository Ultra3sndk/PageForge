/**
 * Headless Electron CLI used by tests to exercise the REAL `htmlToPdf` module
 * (`apps/desktop/src/main/pdf-print.ts`) — not a reimplementation.
 *
 * Usage: electron print-pdf-cli.mjs <job.json> <out.pdf>
 * job.json: { html, headerTemplate?, footerTemplate?, displayHeaderFooter?, outline?, sections? }
 */

import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { app } from 'electron';
import { build } from 'esbuild';

const jobPath = process.argv[2];
const outPath = process.argv[3];
if (jobPath === undefined || outPath === undefined) {
  console.error('usage: electron print-pdf-cli.mjs <job.json> <out.pdf>');
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = join(here, '..');
const pdfPrintEntry = join(desktopRoot, 'src/main/pdf-print.ts');
const bundleDir = join(tmpdir(), `pageforge-pdfprint-${process.pid}`);
const bundleFile = join(bundleDir, 'pdf-print.mjs');

mkdirSync(bundleDir, { recursive: true });

const job = JSON.parse(readFileSync(jobPath, 'utf8'));

app.whenReady().then(async () => {
  try {
    await build({
      entryPoints: [pdfPrintEntry],
      outfile: bundleFile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      external: ['electron'],
      logLevel: 'silent',
      banner: {
        js:
          "import { createRequire as __pageforgeCreateRequire } from 'node:module';" +
          ' const require = __pageforgeCreateRequire(import.meta.url);',
      },
    });

    const mod = await import(pathToFileURL(bundleFile).href);
    const htmlToPdf = mod.htmlToPdf;
    if (typeof htmlToPdf !== 'function') {
      throw new Error('bundled pdf-print.ts did not export htmlToPdf');
    }

    const bytes = await htmlToPdf({
      html: job.html,
      headerTemplate: job.headerTemplate,
      footerTemplate: job.footerTemplate,
      displayHeaderFooter: job.displayHeaderFooter,
      outline: job.outline,
      sections: job.sections,
      pageWidthMicrons: job.pageWidthMicrons,
      pageHeightMicrons: job.pageHeightMicrons,
    });

    writeFileSync(outPath, Buffer.from(bytes));
    console.log('PAGEFORGE_PDF_OK', bytes.length, 'module=pdf-print.ts');
    app.exit(0);
  } catch (err) {
    console.error(String(err && err.stack ? err.stack : err));
    app.exit(1);
  } finally {
    try {
      rmSync(bundleDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

app.on('window-all-closed', () => {});

// Keep require available for packages that expect CJS in the Electron main world.
createRequire(import.meta.url);
