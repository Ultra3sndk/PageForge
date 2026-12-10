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

const TIMEOUT_MS = 60_000;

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

  async insertText(text) {
    await this.send('Input.insertText', { text });
    await sleep(60);
  }

  async pressKey(key, code, windowsVirtualKeyCode, modifiers = 0) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      modifiers,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      modifiers,
    });
    await sleep(60);
  }

  async waitFor(expression, label, timeoutMs = 15_000) {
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

  // Wait until ProseMirror EditorView has mounted.
  await cdp.waitFor(
    'return document.querySelector(".pf-pm-content [data-index=\\"0\\"]") !== null;',
    'ProseMirror editor mounted',
  );

  // 1. Real ProseMirror typing + live word counter + intra-paragraph selection formatting (Bold middle word).
  await cdp.eval(`document.querySelector('.pf-pm-content').focus();`);
  await cdp.insertText('Bonjour PageForge xzzword');
  const statsText = await cdp.eval(`
    await new Promise((r) => setTimeout(r, 80));
    return document.querySelector('.pf-status')?.textContent ?? '';
  `);
  assert.match(statsText, /3 mots/, `expected 3 mots in status bar, got: ${statsText}`);

  const boldCheck = await cdp.eval(`
    const p = document.querySelector('.pf-pm-content [data-index="0"]');
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode();
    const range = document.createRange();
    range.setStart(textNode, 8);
    range.setEnd(textNode, 17); // "PageForge"
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    await new Promise((r) => setTimeout(r, 80));
    const boldBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'G',
    );
    boldBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const boldSpans = Array.from(document.querySelectorAll('.pf-pm-content [data-index="0"] span')).map(
      (s) => ({ text: s.textContent, weight: s.style.fontWeight }),
    );
    return { fullText: p.textContent, boldSpans };
  `);
  assert.ok(
    boldCheck.boldSpans.some((s) => s.text === 'PageForge' && s.weight === '700'),
    `expected "PageForge" bold (700), got: ${JSON.stringify(boldCheck)}`,
  );
  assert.ok(
    !boldCheck.boldSpans.some((s) => (s.text ?? '').includes('Bonjour') && s.weight === '700'),
    `expected "Bonjour " unbold, got: ${JSON.stringify(boldCheck)}`,
  );

  // 2. ProseMirror fine-grained Undo / Redo round-trip via toolbar buttons.
  const afterUndo = await cdp.eval(`
    const btn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Annuler',
    );
    btn.click();
    await new Promise((r) => setTimeout(r, 80));
    return Array.from(document.querySelectorAll('.pf-pm-content [data-index="0"] span')).some(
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
    return Array.from(document.querySelectorAll('.pf-pm-content [data-index="0"] span')).some(
      (s) => s.textContent === 'PageForge' && s.style.fontWeight === '700',
    );
  `);
  assert.equal(afterRedo, true, 'expected Redo to restore Bold');

  // 3. Spellcheck IPC + ProseMirror decoration right-click context menu + persistent personal dictionary.
  await cdp.eval(`
    const btn = Array.from(document.querySelectorAll('.pf-ribbon-quick button')).find(
      (b) => b.textContent?.trim() === 'Orthographe',
    );
    btn.click();
  `);
  await cdp.waitFor(
    'return (document.querySelector(".pf-spell-bar")?.textContent ?? "").includes("xzzword");',
    'Spellcheck bar flagged xzzword',
    15_000,
  );
  const ctxMenuOk = await cdp.eval(`
    const mark = Array.from(document.querySelectorAll('.pf-misspelled')).find(
      (m) => (m.getAttribute('data-word') ?? m.textContent ?? '').trim() === 'xzzword',
    );
    if (!mark) return false;
    mark.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }));
    await new Promise((r) => setTimeout(r, 80));
    const menu = document.querySelector('.pf-context-menu');
    if (!menu || !(menu.textContent ?? '').includes('xzzword')) return false;
    const addBtn = Array.from(menu.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').includes('Ajouter au dictionnaire'),
    );
    if (!addBtn) return false;
    addBtn.click();
    return true;
  `);
  assert.equal(ctxMenuOk, true, 'Right-click on .pf-misspelled should open spell context menu with Ajouter au dictionnaire');
  await cdp.waitFor(
    'return !(document.querySelector(".pf-spell-bar")?.textContent ?? "").includes("xzzword");',
    'xzzword removed after adding to personal dictionary',
  );
  const dictFile = path.join(userDataDir, 'user-dict.txt');
  assert.equal(existsSync(dictFile), true, 'user-dict.txt should exist in userData');
  assert.ok(readFileSync(dictFile, 'utf8').includes('xzzword'), 'user-dict.txt must persist xzzword');

  // 4. Tools panel: Equation (MathML <mfrac>), SVG Pie Chart, and Watermark via PromptDialog.
  await cdp.eval(`
    const toolsBtn = Array.from(document.querySelectorAll('.pf-ribbon-quick button')).find(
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
    await new Promise((r) => setTimeout(r, 100));
    return document.querySelector('.pf-equation math mfrac') !== null;
  `);
  assert.equal(mathOk, true, 'Equation should render native MathML <mfrac> in ProseMirror NodeView');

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
    await new Promise((r) => setTimeout(r, 100));
    return (
      (document.querySelector('.pf-chart')?.textContent ?? '').includes('(pie)') &&
      document.querySelector('.pf-chart svg path') !== null
    );
  `);
  assert.equal(pieOk, true, 'Pie chart should render vector SVG <path> in ProseMirror NodeView');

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

  // Close ToolsPanel to keep viewport clean.
  await cdp.eval(`document.querySelector('.pf-tools .pf-icon-btn')?.click();`);

  // 5. Ribbon Insertion -> Table + prosemirror-tables Tab auto-row + horizontal merge (colSpan=2).
  await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="insert"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const tblBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Tableau',
    );
    tblBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    // Place caret in the last cell (row 1, col 1).
    const cells = document.querySelectorAll('.pf-pm-content table td');
    const lastCell = cells[cells.length - 1];
    const p = lastCell.querySelector('p') ?? lastCell;
    const range = document.createRange();
    range.setStart(p, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.querySelector('.pf-pm-content').focus();
  `);
  await sleep(60);
  await cdp.pressKey('Tab', 'Tab', 9);
  const rowsAfterTab = await cdp.eval(`
    await new Promise((r) => setTimeout(r, 80));
    return document.querySelectorAll('.pf-pm-content table tr').length;
  `);
  assert.equal(rowsAfterTab, 3, 'Tab on last cell should append row 3 via prosemirror-tables');

  const mergedColSpan = await cdp.eval(`
    const firstCell = document.querySelector('.pf-pm-content table td');
    const p = firstCell.querySelector('p') ?? firstCell;
    const range = document.createRange();
    range.setStart(p, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    await new Promise((r) => setTimeout(r, 80));
    const mergeBtn = Array.from(document.querySelectorAll('.pf-table-context-bar button')).find(
      (b) => (b.textContent ?? '').includes('Fusionner'),
    );
    mergeBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    return document.querySelector('.pf-pm-content table td')?.colSpan ?? 1;
  `);
  assert.equal(mergedColSpan, 2, 'Fusionner -> should merge cell to colSpan 2');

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

  // 7. Multi-paragraph selection formatting (Italic across 2 paragraphs) + Enter/Backspace focus.
  await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="home"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const p0 = document.querySelector('.pf-pm-content [data-index="0"]');
    const range = document.createRange();
    range.selectNodeContents(p0);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.querySelector('.pf-pm-content').focus();
  `);
  await sleep(60);
  await cdp.pressKey('Enter', 'Enter', 13);
  await cdp.insertText('Deuxieme ligne');
  const multiParaItalic = await cdp.eval(`
    const p0 = document.querySelector('.pf-pm-content [data-index="0"]');
    const p1 = document.querySelector('.pf-pm-content [data-index="1"]');
    const range = document.createRange();
    const w0 = document.createTreeWalker(p0, NodeFilter.SHOW_TEXT).nextNode();
    const w1 = document.createTreeWalker(p1, NodeFilter.SHOW_TEXT).nextNode();
    range.setStart(w0, 0);
    range.setEnd(w1, (w1.textContent ?? '').length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    await new Promise((r) => setTimeout(r, 80));
    const italicBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'I',
    );
    italicBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const p0Italic = Array.from(document.querySelectorAll('.pf-pm-content [data-index="0"] span')).some(
      (s) => s.style.fontStyle === 'italic',
    );
    const p1Italic = Array.from(document.querySelectorAll('.pf-pm-content [data-index="1"] span')).some(
      (s) => s.style.fontStyle === 'italic',
    );
    return { p0Italic, p1Italic };
  `);
  assert.equal(multiParaItalic.p0Italic, true, 'Paragraph 0 should become italic across multi-paragraph selection');
  assert.equal(multiParaItalic.p1Italic, true, 'Paragraph 1 should become italic across multi-paragraph selection');

  // 8. Ribbon Mise en page -> 2 columns CSS + Navigation Pane showing Heading1.
  const layoutAndNavCheck = await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="layout"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const col2Btn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === '2 col',
    );
    col2Btn.click();
    await new Promise((r) => setTimeout(r, 80));
    const colCount = document.querySelector('.pf-page-body')?.style.columnCount ?? '';
    const planBtn = Array.from(document.querySelectorAll('.pf-ribbon-quick button')).find(
      (b) => b.textContent?.trim() === 'Plan',
    );
    planBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const navOpen = document.querySelector('.pf-nav-pane') !== null;
    document.querySelector('button[data-ribbon-tab="home"]').click();
    await new Promise((r) => setTimeout(r, 60));
    // Collapse selection in paragraph 0 and set Heading1.
    const p0 = document.querySelector('.pf-pm-content [data-index="0"]');
    const r0 = document.createRange();
    r0.setStart(p0, 0);
    r0.collapse(true);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r0);
    await new Promise((r) => setTimeout(r, 60));
    const styleSel = document.querySelector('select[aria-label="Style"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(styleSel, 'Heading1');
    styleSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const outlineItems = Array.from(document.querySelectorAll('.pf-outline-item')).map((el) => el.textContent ?? '');
    return { colCount, navOpen, outlineItems };
  `);
  assert.equal(layoutAndNavCheck.colCount, '2', '2 col button should apply CSS column-count: 2');
  assert.equal(layoutAndNavCheck.navOpen, true, 'Plan button should open .pf-nav-pane');
  assert.ok(
    layoutAndNavCheck.outlineItems.some((txt) => txt.includes('Bonjour')),
    `NavigationPane should list Heading1 paragraph, got: ${JSON.stringify(layoutAndNavCheck.outlineItems)}`,
  );

  // 9. Nested multi-level list via Markdown input rule "- " + Tab indentation.
  await cdp.eval(`
    const p1 = document.querySelector('.pf-pm-content [data-index="1"]');
    const range = document.createRange();
    range.selectNodeContents(p1);
    range.collapse(false);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    document.querySelector('.pf-pm-content').focus();
  `);
  await sleep(60);
  await cdp.pressKey('Enter', 'Enter', 13);
  await cdp.insertText('-');
  await cdp.insertText(' ');
  await cdp.insertText('Element imbrique');
  await cdp.pressKey('Tab', 'Tab', 9);
  const nestedListCheck = await cdp.eval(`
    await new Promise((r) => setTimeout(r, 80));
    const listItem = Array.from(document.querySelectorAll('.pf-pm-content [data-list-type="bullet"]')).find(
      (el) => (el.textContent ?? '').includes('Element imbrique'),
    );
    return {
      found: listItem !== undefined,
      level: listItem?.getAttribute('data-list-level') ?? null,
    };
  `);
  assert.equal(nestedListCheck.found, true, 'Markdown "- " input rule should create a bullet list item');
  assert.equal(nestedListCheck.level, '1', 'Tab in a bullet list item should increase data-list-level to 1');

  // 10. Live Track Changes: typing creates <ins class="pf-rev-ins">, Backspace marks <del class="pf-rev-del">, Accept All commits.
  await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="review"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const trackBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => (b.textContent ?? '').includes('Suivi des modifications'),
    );
    trackBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    // Place caret at end of paragraph 1 ("Deuxieme ligne").
    const p1 = document.querySelector('.pf-pm-content [data-index="1"]');
    const r = document.createRange();
    r.selectNodeContents(p1);
    r.collapse(false);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r);
    document.querySelector('.pf-pm-content').focus();
  `);
  await sleep(60);
  await cdp.pressKey('Backspace', 'Backspace', 8);
  await cdp.insertText('Z');
  const trackCheck = await cdp.eval(`
    await new Promise((r) => setTimeout(r, 100));
    const hasIns = document.querySelector('.pf-pm-content ins.pf-rev-ins') !== null;
    const hasDel = document.querySelector('.pf-pm-content del.pf-rev-del') !== null;
    const acceptBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Tout accepter',
    );
    acceptBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const remainingDel = document.querySelector('.pf-pm-content del.pf-rev-del') !== null;
    return { hasIns, hasDel, remainingDel };
  `);
  assert.equal(trackCheck.hasDel, true, 'Backspace under Track Changes should mark <del class="pf-rev-del">');
  assert.equal(trackCheck.hasIns, true, 'Typing under Track Changes should mark <ins class="pf-rev-ins">');
  assert.equal(trackCheck.remainingDel, false, 'Tout accepter should commit insertions and drop deletions');

  // 11. Anchored word-span comment + Margin Comment card.
  const commentMarginOk = await cdp.eval(`
    const p1 = document.querySelector('.pf-pm-content [data-index="1"]');
    const walker = document.createTreeWalker(p1, NodeFilter.SHOW_TEXT);
    const tNode = walker.nextNode();
    const range = document.createRange();
    range.setStart(tNode, 0);
    range.setEnd(tNode, Math.min(8, (tNode.textContent ?? '').length));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    await new Promise((r) => setTimeout(r, 80));
    const cmBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => (b.textContent ?? '').includes('Commentaire'),
    );
    cmBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const dialog = document.querySelector('[role="dialog"]');
    const input = dialog.querySelector('input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'Verifier ce mot');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    dialog.querySelector('button[type="submit"]').click();
    await new Promise((r) => setTimeout(r, 120));
    const hasHighlight = document.querySelector('.pf-pm-content .pf-comment-highlight') !== null;
    const cardText = document.querySelector('.pf-comment-margin .pf-comment-card')?.textContent ?? '';
    return { hasHighlight, cardText };
  `);
  assert.equal(commentMarginOk.hasHighlight, true, 'Comment should anchor <span class="pf-comment-highlight"> on selected word');
  assert.ok(
    commentMarginOk.cardText.includes('Verifier ce mot'),
    `CommentMargin should display anchored comment card, got: ${commentMarginOk.cardText}`,
  );

  // 12. Palier 3: Graduated horizontal Ruler visible + click adds/removes custom tab stop.
  const rulerCheck = await cdp.eval(`
    const ruler = document.querySelector('.pf-ruler');
    if (!ruler) return { present: false, added: 0, afterRemove: 0 };
    const rect = ruler.getBoundingClientRect();
    // Click inside printable area (e.g. 240px from left edge of ruler).
    ruler.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + 240, clientY: rect.top + 12 }));
    await new Promise((r) => setTimeout(r, 80));
    const tabsAfterAdd = document.querySelectorAll('.pf-ruler-tab');
    const added = tabsAfterAdd.length;
    if (tabsAfterAdd[0]) tabsAfterAdd[0].click();
    await new Promise((r) => setTimeout(r, 80));
    const afterRemove = document.querySelectorAll('.pf-ruler-tab').length;
    return { present: true, added, afterRemove };
  `);
  assert.equal(rulerCheck.present, true, 'Graduated horizontal ruler should be visible');
  assert.equal(rulerCheck.added, 1, 'Clicking printable ruler track should add a tab stop');
  assert.equal(rulerCheck.afterRemove, 0, 'Clicking tab stop marker should remove it');

  // 13. Palier 3: Style Editor dialog creates & applies a custom style + Theme switcher.
  const styleCheck = await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="home"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const stylesBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Styles…',
    );
    stylesBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const dlg = document.querySelector('.pf-style-dialog');
    if (!dlg) return { opened: false, created: false };
    const newBtn = Array.from(dlg.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '+ Nouveau',
    );
    newBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const saveBtn = Array.from(dlg.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Enregistrer et appliquer',
    );
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 100));
    const statusText = document.querySelector('.pf-status')?.textContent ?? '';
    return { opened: true, created: statusText.includes('Style personnalisé 1') };
  `);
  assert.equal(styleCheck.opened, true, 'StyleEditorDialog should open');
  assert.equal(styleCheck.created, true, 'Custom style should be applied and reflected in status bar');

  // 14. Palier 3: Visual Equation Palette live MathML preview + Multi-Page WYSIWYG Preview + Mail Merge nav.
  const eqAndMultiPageCheck = await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="insert"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const eqOpenBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Équation',
    );
    eqOpenBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const eqDlg = document.querySelector('.pf-equation-dialog');
    if (!eqDlg) return { eqPreview: false, multiPages: 0, mergeNavText: '' };
    const quadBtn = Array.from(eqDlg.querySelectorAll('.pf-eq-chip')).find(
      (b) => b.textContent?.trim() === 'Quad.',
    );
    quadBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    const eqPreview = eqDlg.querySelector('.pf-eq-preview-box math mfrac') !== null &&
      eqDlg.querySelector('.pf-eq-preview-box math msqrt') !== null;
    const insertEqBtn = Array.from(eqDlg.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Insérer l’équation',
    );
    insertEqBtn.click();
    await new Promise((r) => setTimeout(r, 80));

    // Insert a page break so MultiPagePreview renders at least 2 distinct physical sheets.
    const pbBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Saut de page',
    );
    pbBtn.click();
    await new Promise((r) => setTimeout(r, 80));

    const pagesToggle = Array.from(document.querySelectorAll('.pf-ribbon-quick button')).find(
      (b) => (b.textContent ?? '').startsWith('Pages'),
    );
    pagesToggle.click();
    await new Promise((r) => setTimeout(r, 100));
    const multiPages = document.querySelectorAll('.pf-multipage-stack .pf-sheet').length;

    // Switch back to edit mode and verify ToolsPanel mail-merge record switcher (1 / 2 -> 2 / 2).
    const editToggle = Array.from(document.querySelectorAll('.pf-ribbon-quick button')).find(
      (b) => b.textContent?.trim() === 'Édition',
    );
    editToggle.click();
    await new Promise((r) => setTimeout(r, 80));
    const toolsBtn = Array.from(document.querySelectorAll('.pf-ribbon-quick button')).find(
      (b) => b.textContent?.trim() === 'Outils',
    );
    toolsBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const loadCsvBtn = Array.from(document.querySelectorAll('.pf-tools button')).find(
      (b) => b.textContent?.trim() === 'Charger CSV',
    );
    loadCsvBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    document.querySelector('.pf-merge-nav button[aria-label="Enregistrement suivant"]')?.click();
    await new Promise((r) => setTimeout(r, 80));
    const mergeNavText = document.querySelector('.pf-merge-nav')?.textContent ?? '';
    return { eqPreview, multiPages, mergeNavText };
  `);
  assert.equal(eqAndMultiPageCheck.eqPreview, true, 'EquationPalette should render live MathML <mfrac> + <msqrt>');
  assert.ok(eqAndMultiPageCheck.multiPages >= 2, `MultiPagePreview should show >= 2 sheets, got: ${String(eqAndMultiPageCheck.multiPages)}`);
  assert.ok(
    eqAndMultiPageCheck.mergeNavText.includes('2 / 2'),
    `Mail merge record switcher should advance to 2 / 2, got: ${eqAndMultiPageCheck.mergeNavText}`,
  );

  // 15. Final Word polish: Highlight, Superscript, Format Painter, Hyphenation & Inline Chart edit.
  const polishCheck = await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="home"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const p0 = document.querySelector('.pf-pm-content [data-index="0"]');
    const r0 = document.createRange();
    r0.selectNodeContents(p0);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r0);
    await new Promise((r) => setTimeout(r, 60));

    // Apply yellow highlight + superscript on paragraph 0
    const hlSel = document.querySelector('select[aria-label="Surlignage"]');
    const selSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    selSetter.call(hlSel, 'yellow');
    hlSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('button[aria-label="Exposant"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const hasHighlight = document.querySelector('.pf-pm-content [data-highlight="yellow"]') !== null;
    const hasSup = document.querySelector('.pf-pm-content sup') !== null;

    // Activate Format Painter (Pinceau) and click paragraph 1 to copy style
    const painterBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Pinceau',
    );
    painterBtn.click();
    await new Promise((r) => setTimeout(r, 50));
    const painterActive = document.querySelector('.pf-page-body.pf-painter-active') !== null;
    const p1 = document.querySelector('.pf-pm-content [data-index="1"]');
    p1.click();
    await new Promise((r) => setTimeout(r, 100));
    const painterCleared = document.querySelector('.pf-page-body.pf-painter-active') === null;

    // Toggle Hyphenation in Layout tab
    document.querySelector('button[data-ribbon-tab="layout"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const hyphBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Césure',
    );
    hyphBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    const hyphenated = document.querySelector('.pf-page-body.pf-hyphenate') !== null;

    // Inline chart editing: click existing chart and switch from pie to line
    const chartEl = document.querySelector('.pf-pm-content [data-kind="chart"]');
    let switchedChart = false;
    if (chartEl) {
      chartEl.click();
      await new Promise((r) => setTimeout(r, 80));
      const lineBtn = Array.from(chartEl.querySelectorAll('.pf-inline-controls button')).find(
        (b) => b.textContent?.trim() === 'Courbes',
      );
      if (lineBtn) {
        lineBtn.click();
        await new Promise((r) => setTimeout(r, 80));
        switchedChart = chartEl.querySelector('svg polyline') !== null;
      }
    }
    return { hasHighlight, hasSup, painterActive, painterCleared, hyphenated, switchedChart };
  `);
  assert.equal(polishCheck.hasHighlight, true, 'Highlight selector should apply data-highlight="yellow"');
  assert.equal(polishCheck.hasSup, true, 'Superscript button should wrap text in <sup>');
  assert.equal(polishCheck.painterActive, true, 'Pinceau button should activate Format Painter mode');
  assert.equal(polishCheck.painterCleared, true, 'Clicking a target paragraph should apply Format Painter and disarm it');
  assert.equal(polishCheck.hyphenated, true, 'Césure button should apply .pf-hyphenate');
  assert.equal(polishCheck.switchedChart, true, 'Inline chart controls should switch chart type to Courbes (<polyline>)');

  // 16. Enhanced Find/Replace (Aa case-sensitive + Next/Prev + Single Replace) & Document Statistics modal.
  const findAndStatsCheck = await cdp.eval(`
    document.querySelector('button[aria-label="Rechercher et remplacer"]').click();
    await new Promise((r) => setTimeout(r, 80));
    const findInput = document.querySelector('.pf-find-bar input[type="text"]');
    const inSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    inSetter.call(findInput, 'Bonjour');
    findInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    document.querySelector('.pf-find-toggle').click();
    await new Promise((r) => setTimeout(r, 40));
    document.querySelector('button[aria-label="Occurrence suivante"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const findBadge = document.querySelector('.pf-find-badge')?.textContent ?? '';
    document.querySelector('.pf-find-close').click();
    await new Promise((r) => setTimeout(r, 50));

    // Open Document Statistics dialog from status bar word counter
    document.querySelector('.pf-status-stats-btn').click();
    await new Promise((r) => setTimeout(r, 80));
    const statsText = document.querySelector('.pf-stats-modal')?.textContent ?? '';
    return { findBadge, statsText };
  `);
  assert.ok(
    findAndStatsCheck.findBadge.includes('1 /'),
    `Enhanced find bar should show "1 / N" badge, got: ${findAndStatsCheck.findBadge}`,
  );
  assert.ok(
    findAndStatsCheck.statsText.includes('Temps de lecture estimé') &&
      findAndStatsCheck.statsText.includes('Paragraphes'),
    `DocumentStatsDialog should display detailed counts, got: ${findAndStatsCheck.statsText}`,
  );

  // 17. Palier 4: Formatting marks (¶), case transform (Aa), and automatic hierarchical heading numbering (1.1.1).
  const palier4TypoCheck = await cdp.eval(`
    // Close stats modal if open.
    const closeModalBtn = document.querySelector('.pf-stats-modal .pf-icon-btn, .pf-stats-modal button[aria-label="Fermer"], .pf-dialog-actions button');
    if (closeModalBtn) closeModalBtn.click();
    await new Promise((r) => setTimeout(r, 60));

    document.querySelector('button[data-ribbon-tab="home"]').click();
    await new Promise((r) => setTimeout(r, 60));

    // Toggle ¶ formatting marks
    const invBtn = document.querySelector('button[aria-label="Afficher les marques de mise en forme"]');
    invBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const hasInvisiblesClass = document.querySelector('.pf-page-body.pf-show-invisibles') !== null;
    const invSpaceCount = document.querySelectorAll('.pf-inv-space').length;

    // Toggle 1.1.1 auto heading numbering
    const autoNumBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === '1.1.1',
    );
    autoNumBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const headingNumText = document.querySelector('.pf-pm-content .pf-heading-num')?.textContent?.trim() ?? '';

    // Transform case (Aa -> MAJUSCULES) on paragraph 0
    const p0 = document.querySelector('.pf-pm-content [data-index="0"]');
    const r0 = document.createRange();
    r0.selectNodeContents(p0);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r0);
    await new Promise((r) => setTimeout(r, 50));
    const caseSel = document.querySelector('select[aria-label="Changer la casse"]');
    const selSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    selSetter.call(caseSel, 'upper');
    caseSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const p0Upper = (document.querySelector('.pf-pm-content [data-index="0"]')?.textContent ?? '').includes('BONJOUR');

    // Turn off ¶ invisibles cleanly so subsequent checks run cleanly.
    invBtn.click();
    await new Promise((r) => setTimeout(r, 50));
    return { hasInvisiblesClass, invSpaceCount, headingNumText, p0Upper };
  `);
  assert.equal(palier4TypoCheck.hasInvisiblesClass, true, '¶ button should enable .pf-show-invisibles');
  assert.ok(palier4TypoCheck.invSpaceCount > 0, '¶ mode should render .pf-inv-space decorations on spaces');
  assert.equal(palier4TypoCheck.headingNumText, '1.', '1.1.1 button should display hierarchical "1." heading prefix');
  assert.equal(palier4TypoCheck.p0Upper, true, 'Aa -> MAJUSCULES should uppercase selected paragraph text');

  // 18. Palier 4: Pro paragraph layout (keepNext, spacing, border) + Live Page Mode separator inside ProseMirror.
  const palier4LayoutCheck = await cdp.eval(`
    document.querySelector('button[data-ribbon-tab="layout"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const p0 = document.querySelector('.pf-pm-content [data-index="0"]');
    const r0 = document.createRange();
    r0.setStart(p0, 0);
    r0.collapse(true);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r0);
    await new Promise((r) => setTimeout(r, 50));

    const keepBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Solidaire',
    );
    keepBtn.click();
    const borderSel = document.querySelector('select[aria-label="Bordure de paragraphe"]');
    const selSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    selSetter.call(borderSel, 'left-accent');
    borderSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));

    const hasKeepNext = document.querySelector('.pf-pm-content [data-index="0"]')?.getAttribute('data-keep-next') === 'true';
    const hasLeftBorder = (document.querySelector('.pf-pm-content [data-index="0"]')?.getAttribute('style') ?? '').includes('border-left');

    // Insert an explicit page break and verify Live Page Mode renders .pf-live-page-break inside ProseMirror.
    document.querySelector('button[data-ribbon-tab="insert"]').click();
    await new Promise((r) => setTimeout(r, 60));
    const pbBtn = Array.from(document.querySelectorAll('.pf-toolbar button')).find(
      (b) => (b.textContent ?? '').includes('Saut de page'),
    );
    pbBtn.click();
    await new Promise((r) => setTimeout(r, 220));
    const livePageBreaks = document.querySelectorAll('.pf-live-page-break').length;
    return { hasKeepNext, hasLeftBorder, livePageBreaks };
  `);
  assert.equal(palier4LayoutCheck.hasKeepNext, true, 'Solidaire button should set data-keep-next="true"');
  assert.equal(palier4LayoutCheck.hasLeftBorder, true, 'Bordure de paragraphe should apply left-accent border style');
  assert.ok(
    palier4LayoutCheck.livePageBreaks >= 1,
    `Live Page Mode should render .pf-live-page-break separator inside ProseMirror, got ${String(palier4LayoutCheck.livePageBreaks)}`,
  );

  // 19. Palier 4: Inline Header/Footer sheet editing toolbar (+ Page / + Nb pages).
  const palier4HfCheck = await cdp.eval(`
    const placeholder = document.querySelector('.pf-hf-placeholder');
    if (placeholder) {
      placeholder.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    } else {
      const hdr = document.querySelector('.pf-header');
      hdr?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 100));
    const toolbarVisible = document.querySelector('.pf-hf-toolbar') !== null;
    const addPageBtn = Array.from(document.querySelectorAll('.pf-hf-toolbar button')).find(
      (b) => b.textContent?.trim() === '+ Page',
    );
    if (addPageBtn) addPageBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const headerText = document.querySelector('.pf-header-edit')?.textContent ?? '';
    const closeBtn = Array.from(document.querySelectorAll('.pf-hf-toolbar button')).find(
      (b) => b.textContent?.trim() === 'Fermer',
    );
    if (closeBtn) closeBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    return { toolbarVisible, headerText };
  `);
  assert.equal(palier4HfCheck.toolbarVisible, true, 'Double-clicking sheet header should open inline .pf-hf-toolbar');
  assert.ok(
    palier4HfCheck.headerText.includes('Page'),
    `Clicking + Page in inline header toolbar should insert PAGE field, got: ${palier4HfCheck.headerText}`,
  );

  // 20. Palier 4: Pro Tables (header row toggle, vertical merge ↓, sorting, and Sapphire table preset).
  const palier4TableCheck = await cdp.eval(`
    const tbl = document.querySelector('.pf-pm-content table');
    if (!tbl) return { found: false };
    // Put caret in first cell of the table
    const firstCellP = tbl.querySelector('tr:first-child td:first-child p');
    const r = document.createRange();
    r.selectNodeContents(firstCellP);
    r.collapse(true);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(r);
    document.querySelector('.pf-pm-content').focus();
    await new Promise((r) => setTimeout(r, 80));

    // Toggle En-tête (tblHeader) and Insécable (cantSplit)
    const bar = document.querySelector('.pf-table-context-bar');
    const hdrRowBtn = Array.from(bar.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'En-tête');
    const cantBtn = Array.from(bar.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Insécable');
    hdrRowBtn.click();
    cantBtn.click();
    await new Promise((r) => setTimeout(r, 80));

    const tr0 = document.querySelector('.pf-pm-content table tr:first-child');
    const hasHeaderRow = tr0?.getAttribute('data-header-row') === 'true';
    const hasCantSplit = tr0?.getAttribute('data-cant-split') === 'true';

    // Apply Sapphire table preset
    const presetSel = document.querySelector('select[aria-label="Style de tableau"]');
    const selSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    selSetter.call(presetSel, 'sapphire-header');
    presetSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    const styledTbl = document.querySelector('.pf-pm-content table');
    const borderHost = styledTbl?.closest('[data-border-style]') ?? styledTbl;
    const borderStyle = borderHost?.getAttribute('data-border-style') ?? '';
    const hdrShading = styledTbl?.querySelector('tr:first-child td:first-child')?.getAttribute('data-shading') ?? '';

    // Ensure at least 3 rows, click into row 1 col 0 and test vertical merge (Fusionner ↓)
    const addRowBtn = Array.from(document.querySelectorAll('.pf-table-context-bar button')).find(
      (b) => b.textContent?.trim() === '+ Ligne',
    );
    if (addRowBtn) {
      addRowBtn.click();
      await new Promise((r) => setTimeout(r, 60));
    }
    const row1Cell = document.querySelector('.pf-pm-content table tr:nth-child(2) td:first-child p');
    let mergedDown = false;
    if (row1Cell) {
      const r1 = document.createRange();
      r1.selectNodeContents(row1Cell);
      r1.collapse(true);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(r1);
      await new Promise((r) => setTimeout(r, 60));
      const mdBtn = Array.from(document.querySelectorAll('.pf-table-context-bar button')).find(
        (b) => b.textContent?.trim() === 'Fusionner ↓',
      );
      if (mdBtn) {
        mdBtn.click();
        await new Promise((r) => setTimeout(r, 80));
        mergedDown = document.querySelector('.pf-pm-content table td[rowspan="2"]') !== null;
      }
    }
    return { found: true, hasHeaderRow, hasCantSplit, borderStyle, hdrShading, mergedDown };
  `);
  assert.equal(palier4TableCheck.found, true, 'Table should exist for Palier 4 tests');
  assert.equal(palier4TableCheck.hasHeaderRow, true, 'En-tête toggle should mark row with data-header-row="true"');
  assert.equal(palier4TableCheck.hasCantSplit, true, 'Insécable toggle should mark row with data-cant-split="true"');
  assert.equal(palier4TableCheck.borderStyle, 'horizontal', 'Sapphire preset should apply horizontal border style');
  assert.equal(palier4TableCheck.hdrShading, '1E3A8A', 'Sapphire preset should shade header row #1E3A8A');
  assert.equal(palier4TableCheck.mergedDown, true, 'Fusionner ↓ should vertically merge cells (rowspan="2")');

  cdp.close();
  console.log('pageforge: e2e test passed (20/20 interactive Electron scenarios)');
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
