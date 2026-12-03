/**
 * Real interactive Electron E2E test suite driven via Chrome DevTools Protocol
 * (ephemeral OS-assigned port `0` on 127.0.0.1, native Node 22 WebSocket, zero
 * external browser binaries, zero test backdoors in main.ts).
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { applicationArguments, applicationExecutable, buildApplication } from './application.mjs';

const TIMEOUT_MS = 45_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForDevToolsPort(child) {
  return new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Electron DevTools port. stderr:\n${stderr}`));
    }, 15_000);

    const onData = (chunk) => {
      stderr += chunk.toString('utf8');
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(stderr);
      if (match?.[1] !== undefined) {
        clearTimeout(timer);
        child.stderr?.off('data', onData);
        resolve(Number.parseInt(match[1], 10));
      }
    };
    child.stderr?.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Electron exited early with code ${String(code)}. stderr:\n${stderr}`));
    });
  });
}

async function waitForPageTarget(port) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${String(port)}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find(
          (t) =>
            t.type === 'page' &&
            typeof t.webSocketDebuggerUrl === 'string' &&
            !String(t.url ?? '').startsWith('devtools://'),
        );
        if (page !== undefined) return page.webSocketDebuggerUrl;
      }
    } catch {
      // Retry until DevTools HTTP endpoint responds.
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for Electron PageForge page target.');
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (err) => reject(err));
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry !== undefined) {
          this.pending.delete(msg.id);
          if (msg.error !== undefined) {
            entry.reject(new Error(`CDP ${msg.error.message ?? JSON.stringify(msg.error)}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = (this.seq += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails !== undefined) {
      throw new Error(
        `Page exception: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }

  async waitFor(expression, label, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(expression);
      if (val) return val;
      await sleep(80);
    }
    throw new Error(`Timed out waiting for condition: ${label}`);
  }

  close() {
    this.ws.close();
  }
}

buildApplication();

const userDataDir = mkdtempSync(path.join(tmpdir(), 'pageforge-e2e-'));
const child = spawn(
  applicationExecutable(),
  applicationArguments(['--remote-debugging-port=0']),
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PAGEFORGE_USER_DATA: userDataDir,
    },
  },
);

const killTimer = setTimeout(() => {
  console.error('pageforge: e2e timed out');
  child.kill('SIGKILL');
  process.exit(1);
}, TIMEOUT_MS);

try {
  const port = await waitForDevToolsPort(child);
  const wsUrl = await waitForPageTarget(port);
  const cdp = new CdpClient(wsUrl);
  await cdp.send('Runtime.enable');

  // Wait until Editor has mounted.
  await cdp.waitFor(
    'return document.querySelector(".pf-page [data-index=\\"0\\"]") !== null;',
    'Editor mounted',
  );

  // 1. Editing + live word counter + intra-paragraph selection formatting (Bold only middle word).
  const statsText = await cdp.eval(`
    const page = document.querySelector('.pf-page');
    const p = page.querySelector('[data-index="0"]');
    const span = p.querySelector('span') ?? p;
    span.textContent = 'Bonjour PageForge xzzword';
    p.dispatchEvent(new Event('input', { bubbles: true }));
    page.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    return document.querySelector('.pf-status')?.textContent ?? '';
  `);
  assert.match(statsText, /3 mots/, `expected 3 mots in status bar, got: ${statsText}`);

  const boldCheck = await cdp.eval(`
    const p = document.querySelector('.pf-page [data-index="0"]');
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode();
    const range = document.createRange();
    range.setStart(textNode, 8);
    range.setEnd(textNode, 17); // "PageForge"
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.querySelector('.pf-page').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    const boldBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'G',
    );
    boldBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const spans = Array.from(document.querySelectorAll('.pf-page [data-index="0"] span')).map(
      (s) => ({ text: s.textContent, weight: s.style.fontWeight }),
    );
    return spans;
  `);
  assert.ok(
    boldCheck.some((s) => s.text === 'PageForge' && s.weight === '700'),
    `expected "PageForge" bold (700), got: ${JSON.stringify(boldCheck)}`,
  );
  assert.ok(
    boldCheck.some((s) => s.text === 'Bonjour ' && s.weight !== '700'),
    `expected "Bonjour " unbold, got: ${JSON.stringify(boldCheck)}`,
  );

  // 2. Undo / Redo round-trip via toolbar buttons.
  const afterUndo = await cdp.eval(`
    const btn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Annuler',
    );
    btn.click();
    await new Promise((r) => setTimeout(r, 80));
    return Array.from(document.querySelectorAll('.pf-page [data-index="0"] span')).some(
      (s) => s.style.fontWeight === '700',
    );
  `);
  assert.equal(afterUndo, false, 'expected Undo to revert Bold');

  const afterRedo = await cdp.eval(`
    const btn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Rétablir',
    );
    btn.click();
    await new Promise((r) => setTimeout(r, 80));
    return Array.from(document.querySelectorAll('.pf-page [data-index="0"] span')).some(
      (s) => s.textContent === 'PageForge' && s.style.fontWeight === '700',
    );
  `);
  assert.equal(afterRedo, true, 'expected Redo to restore Bold');

  // 3. Spellcheck IPC + persistent personal dictionary (+ Dico -> <userData>/user-dict.txt).
  await cdp.eval(`
    const btn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Orthographe',
    );
    btn.click();
  `);
  await cdp.waitFor(
    'return (document.querySelector(".pf-spell-bar")?.textContent ?? "").includes("xzzword");',
    'Spellcheck bar flagged xzzword',
  );
  await cdp.eval(`
    const chips = Array.from(document.querySelectorAll('.pf-spell-chip'));
    const target = chips.find((c) => (c.textContent ?? '').includes('xzzword'));
    const addBtn = Array.from(target.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '+ Dico',
    );
    addBtn.click();
  `);
  await cdp.waitFor(
    'return !(document.querySelector(".pf-spell-bar")?.textContent ?? "").includes("xzzword");',
    'xzzword removed after adding to personal dictionary',
  );
  const dictFile = path.join(userDataDir, 'user-dict.txt');
  assert.equal(existsSync(dictFile), true, 'user-dict.txt should exist in userData');
  assert.ok(readFileSync(dictFile, 'utf8').includes('xzzword'), 'user-dict.txt must persist xzzword');

  // 4. Tools panel: Equation (MathML <mfrac>), Pie Chart, and Watermark via PromptDialog.
  await cdp.eval(`
    const toolsBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Outils',
    );
    toolsBtn.click();
  `);
  await cdp.waitFor('return document.querySelector(".pf-tools") !== null;', 'ToolsPanel open');

  const mathOk = await cdp.eval(`
    const eqInput = document.querySelector('input[aria-label="Équation linéaire"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(eqInput, 'E = a/b');
    eqInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    const eqBtn = Array.from(document.querySelectorAll('.pf-tools button')).find(
      (b) => b.textContent?.trim() === 'Insérer équation',
    );
    eqBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    return document.querySelector('.pf-equation math mfrac') !== null;
  `);
  assert.equal(mathOk, true, 'Equation should render native MathML <mfrac>');

  const pieOk = await cdp.eval(`
    const sel = document.querySelector('select[aria-label="Type de graphique"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'pie');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    const btn = Array.from(document.querySelectorAll('.pf-tools button')).find(
      (b) => b.textContent?.trim() === 'Insérer graphique',
    );
    btn.click();
    await new Promise((r) => setTimeout(r, 80));
    return (document.querySelector('.pf-chart')?.textContent ?? '').includes('(pie)');
  `);
  assert.equal(pieOk, true, 'Pie chart should render in page');

  const watermarkOk = await cdp.eval(`
    const wmBtn = Array.from(document.querySelectorAll('.pf-tools button')).find(
      (b) => b.textContent?.trim() === 'Filigrane',
    );
    wmBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const input = dialog.querySelector('input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'CONFIDENTIEL');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    dialog.querySelector('button[type="submit"]').click();
    await new Promise((r) => setTimeout(r, 80));
    return (document.querySelector('.pf-watermark')?.textContent ?? '').trim() === 'CONFIDENTIEL';
  `);
  assert.equal(watermarkOk, true, 'PromptDialog should set visible .pf-watermark CONFIDENTIEL');

  // 5. Inline table creation & "+ Ligne" control.
  const tableRows = await cdp.eval(`
    const tblBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Tableau',
    );
    tblBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const tblWrap = document.querySelector('[data-kind="table"]');
    tblWrap.click();
    await new Promise((r) => setTimeout(r, 60));
    const addRowBtn = Array.from(document.querySelectorAll('.pf-inline-controls button')).find(
      (b) => b.textContent?.trim() === '+ Ligne',
    );
    addRowBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    return document.querySelectorAll('[data-kind="table"] tr').length;
  `);
  assert.equal(tableRows, 3, 'Table should have 3 rows after clicking + Ligne');

  // 6. Recovery IPC journal round-trip with schemaVersion: 1.
  const recoveryCheck = await cdp.eval(`
    const payload = new TextEncoder().encode('e2e-recovery-check');
    await window.pageforge.autosave({ name: 'e2e.docx', bytes: payload });
    const rec = await window.pageforge.getRecovery();
    await window.pageforge.clearRecovery();
    const afterClear = await window.pageforge.getRecovery();
    return {
      schemaVersion: rec?.entry?.schemaVersion,
      name: rec?.entry?.name,
      cleared: afterClear === null,
    };
  `);
  assert.equal(recoveryCheck.schemaVersion, 1, 'Recovery manifest must carry schemaVersion: 1');
  assert.equal(recoveryCheck.name, 'e2e.docx');
  assert.equal(recoveryCheck.cleared, true);

  cdp.close();
  console.log('pageforge: e2e test passed (6/6 interactive Electron scenarios)');
} finally {
  clearTimeout(killTimer);
  if (child.exitCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(1500)]);
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      await Promise.race([exited, sleep(500)]);
    }
  }
  rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
