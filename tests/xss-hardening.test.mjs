import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readdir, readFile } from 'node:fs/promises';
import { makeDocument, makeWindow } from './helpers/dom.mjs';
import { APP_MODULE_PATHS, runAppWithModules } from './helpers/app-scripts.mjs';

const read = name => readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');
const [html, runtime, app] = await Promise.all(['index.html', 'i18n.js', 'app.js'].map(read));
const PAYLOAD = '"><img src=x onerror=alert(1)><svg onload=x>';
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };

function xssHarness({ state, agents = [], transcript = [], terminals = [] }) {
  const document = makeDocument(html), window = makeWindow();
  const saved = new Map([['ponte-pair-token', 'synthetic-test-token']]);
  const context = vm.createContext({
    document, window,
    localStorage: { getItem: k => saved.get(k) || null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) },
    navigator: { language: 'en-US', languages: ['en-US'], userAgent: 'Test' },
    location: { hash: '', pathname: '/', search: '' },
    history: { replaceState() {} },
    CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } },
    Intl, Date, Error, TypeError, TextDecoder, Uint8Array, AbortController, URL, Blob, performance,
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    fetch: async path => {
      if (path === '/api/state') return { ok: true, json: async () => state };
      if (path === '/api/agents') return { ok: true, json: async () => ({ items: agents, counts: {} }) };
      if (path.startsWith('/api/agents/') && path.endsWith('/transcript')) return { ok: true, json: async () => ({ id: agents[0]?.id, available: true, messages: transcript }) };
      if (path === '/api/terminals') return { ok: true, json: async () => ({ available: true, sessions: terminals, limit: 4 }) };
      return { ok: true, json: async () => ({ ok: true }) };
    },
  });
  vm.runInContext(runtime, context);
  runAppWithModules(context, app);
  return { document, run: code => vm.runInContext(code, context) };
}

test('XSS payloads in window titles, monitor names, workspaces, agents, transcripts and commands never inject tags', async () => {
  const h = xssHarness({
    state: {
      hostname: PAYLOAD,
      monitors: [{ id: 0, name: `DP-1${PAYLOAD}`, description: PAYLOAD, width: 1920, height: 1080, focused: true, dpmsStatus: true }],
      workspaces: [{ id: 1, name: `ws${PAYLOAD}`, monitor: `DP-1${PAYLOAD}`, windows: 1 }],
      windows: [{ address: `0x1${PAYLOAD}`, title: PAYLOAD, class: PAYLOAD, workspace: { id: 1, name: `ws${PAYLOAD}` }, monitor: 0 }],
      activeWindow: { address: `0x1${PAYLOAD}`, title: PAYLOAD, workspace: { id: 1 } },
      volume: { value: 0.5, muted: false },
      capabilities: { keyboard: true, mouse: true, screenshot: true, live: true, audio: true, stt: true },
      warnings: [PAYLOAD],
    },
    agents: [{
      id: 'p-100-1', kind: 'claude', title: PAYLOAD, cwd: `~/${PAYLOAD}`, branch: PAYLOAD,
      state: 'waiting', waitingFor: PAYLOAD, since: Date.now(),
      where: { type: 'terminal', address: `0x1${PAYLOAD}`, workspace: { id: 1, name: PAYLOAD } },
      maestri: { workspaceId: 'ws-1', workspace: PAYLOAD, name: PAYLOAD, lead: true, role: PAYLOAD },
      model: { provider: PAYLOAD, name: PAYLOAD, effort: PAYLOAD },
      activity: { role: 'tool', text: PAYLOAD, at: Date.now() },
      headless: false, transcript: true, canReply: true,
    }],
    transcript: [
      { role: 'user', text: PAYLOAD, at: 1 },
      { role: 'assistant', text: PAYLOAD, at: 2 },
    ],
    terminals: [{ id: 'term-1', title: PAYLOAD, cols: 80, rows: 24 }],
  });
  await flush();
  h.run("navigate('terminais')");
  await flush();
  h.run("openAgent('p-100-1')");
  await flush();
  h.run(`cmdHistory = [${JSON.stringify(PAYLOAD)}]; renderCmdHistory();`);

  // No injected <img> or <svg onload=...> elements anywhere in the rendered DOM
  for (const selector of ['#window-list', '#power-monitors', '#home-workspaces', '#window-workspaces', '#warnings', '#agent-list', '#agent-transcript', '#cmd-history', '#terminal-select', '#monitor-select']) {
    const root = h.document.querySelector(selector);
    assert.ok(root, `expected ${selector}`);
    assert.equal(root.querySelectorAll('img').length, 0, `${selector} must not contain injected <img>`);
    for (const el of root.querySelectorAll('*')) {
      assert.equal(el.getAttribute('onerror'), null, `${selector} must not have onerror attr`);
      assert.equal(el.getAttribute('onload'), null, `${selector} must not have onload attr`);
    }
  }

  // icon() rejects hostile icon names instead of interpolating them
  const iconHtml = h.run(`icon(${JSON.stringify('"><img src=x onerror=alert(1)>')})`);
  assert.equal(iconHtml, '<svg aria-hidden="true"><use href="#i-"/></svg>');
  assert.equal(h.run("icon('windows')"), '<svg aria-hidden="true"><use href="#i-windows"/></svg>');

  // ansiToHtml escapes hostile text and rejects malformed/crafted SGR sequences (even when cursor lands on '<')
  const ansiOut = h.run(`ansiToHtml(${JSON.stringify('\x1b[38;2;255;0;0m' + PAYLOAD + '\x1b[0m')}, { visible: true, x: 2, y: 0 }, 1)`);
  assert.doesNotMatch(ansiOut, /<img|<svg/);
  assert.match(ansiOut, /&lt;\/?span|&lt;<\/span>.*img|&lt;svg/);
  const ansiNoCursor = h.run(`ansiToHtml(${JSON.stringify('\x1b[38;2;255;0;0m' + PAYLOAD + '\x1b[0m')}, { visible: false, x: 0, y: 0 }, 1)`);
  assert.doesNotMatch(ansiNoCursor, /<img|<svg/);
  assert.match(ansiNoCursor, /&lt;img/);
});

test('every public/app/*.js module is registered in index.html and LoopbackProxy.java', async () => {
  const files = (await readdir(new URL('../public/app/', import.meta.url)))
    .filter(name => name.endsWith('.js'))
    .map(name => `/app/${name}`)
    .sort();
  assert.ok(files.length >= 10, 'expected decomposed modules in public/app/');
  assert.deepEqual([...APP_MODULE_PATHS].sort(), files, 'index.html loads every public/app/*.js module');

  const proxyJava = await readFile(new URL('../android/src/app/ponte/omarchy/LoopbackProxy.java', import.meta.url), 'utf8');
  for (const modPath of files) {
    assert.ok(proxyJava.includes(`"${modPath}"`), `LoopbackProxy.java allowlists ${modPath}`);
  }
});
