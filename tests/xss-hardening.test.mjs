import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp, APP_BUNDLE_MODULES } from '../server.mjs';
import { makeDocument, makeWindow } from './helpers/dom.mjs';
import { APP_MODULE_PATHS, APP_MODULE_SOURCES, runAppWithModules } from './helpers/app-scripts.mjs';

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

const APK_ALPHA_55_STATIC_PATHS = new Set([
  '/', '/index.html', '/app.js', '/i18n.js', '/vitrine.js', '/styles.css', '/sw.js', '/manifest.webmanifest',
  '/icon.svg', '/icon-192.png', '/icon-512.png', '/progress.html', '/progress.js', '/progress.json',
  '/mobile-shortcuts.js', '/mobile-shortcuts.css', '/mobile-control-layout.js', '/mobile-control-layout.css',
]);

test('every public/app/*.js module is registered in server bundle and LoopbackProxy.java, and index.html stays 100% alpha.55 APK compatible', async () => {
  const files = (await readdir(new URL('../public/app/', import.meta.url)))
    .filter(name => name.endsWith('.js'))
    .map(name => `/app/${name}`)
    .sort();
  assert.equal(files.length, 11, 'expected 11 decomposed modules in public/app/');
  assert.deepEqual([...APP_BUNDLE_MODULES].sort(), files, 'server APP_BUNDLE_MODULES includes every public/app/*.js module');
  assert.deepEqual([...APP_MODULE_PATHS].sort(), files, 'test harness APP_MODULE_PATHS matches public/app/*.js');

  const proxyJava = await readFile(new URL('../android/src/app/ponte/omarchy/LoopbackProxy.java', import.meta.url), 'utf8');
  for (const modPath of files) {
    assert.ok(proxyJava.includes(`"${modPath}"`), `LoopbackProxy.java allowlists ${modPath}`);
  }
  assert.ok(proxyJava.includes('path.matches("/app/[a-z0-9-]+\\\\.js")'), 'LoopbackProxy.java allows safe /app/<slug>.js prefix');

  // Installed APKs (<= 0.1.0-alpha.55) reject any static path outside APK_ALPHA_55_STATIC_PATHS with 404 proxy_path_denied.
  const refs = [...html.matchAll(/(?:src|href)="(\/[^"#?]*)(?:\?[^"]*)?"/g)].map(m => m[1]);
  assert.ok(refs.includes('/app.js'), 'index.html loads /app.js');
  for (const ref of refs) {
    assert.ok(APK_ALPHA_55_STATIC_PATHS.has(ref), `index.html asset ${ref} must be permitted by APKs <= alpha.55`);
  }
});

test('GET /app.js serves the concatenated 11 modules + app.js bundle, supports ?v= and ETag, runs in VM, and invalidates on module mtime change', async t => {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ponte-bundle-data-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const srv = await createApp({
    rootDir: repoRoot,
    dataDir,
    token: 'bundle_test_token_with_at_least_32_characters',
    env: {},
    desktop: { getState: async () => ({ hostname: 'bundle-test' }), close: async () => {} },
    audio: { close: async () => {} },
  });
  t.after(() => srv.close());
  await new Promise(resolve => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const get = (urlPath, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { 'Accept-Encoding': 'identity', ...headers } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });

  const expectedBundle = [...APP_MODULE_SOURCES, app].join('\n');
  const plain = await get('/app.js');
  assert.equal(plain.status, 200);
  assert.equal(plain.body, expectedBundle);
  assert.match(plain.headers.etag || '', /^W\/"[A-Za-z0-9_-]+"$/);

  const versioned = await get('/app.js?v=0.1.0-alpha.56');
  assert.equal(versioned.status, 200);
  assert.equal(versioned.body, expectedBundle);
  assert.equal(versioned.headers.etag, plain.headers.etag);

  const notModified = await get('/app.js?v=0.1.0-alpha.56', { 'If-None-Match': plain.headers.etag });
  assert.equal(notModified.status, 304);

  // Execute the exact HTTP-served single-file bundle in a fresh VM context.
  const document = makeDocument(html), window = makeWindow();
  const saved = new Map([['ponte-pair-token', 'synthetic-test-token']]);
  const ctx = vm.createContext({
    document, window,
    localStorage: { getItem: k => saved.get(k) || null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) },
    navigator: { language: 'en-US', languages: ['en-US'], userAgent: 'Test' },
    location: { hash: '', pathname: '/', search: '' },
    history: { replaceState() {} },
    CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } },
    Intl, Date, Error, TypeError, TextDecoder, Uint8Array, AbortController, URL, Blob, performance,
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, hostname: 'vm-bundle', monitors: [], workspaces: [], windows: [], capabilities: {} }) }),
  });
  vm.runInContext(runtime, ctx, { filename: 'public/i18n.js' });
  vm.runInContext(versioned.body, ctx, { filename: 'http:/app.js' });
  assert.equal(vm.runInContext('UI_VERSION', ctx), '0.1.0-alpha.56');
  assert.equal(typeof vm.runInContext('ansiToHtml', ctx), 'function');
  assert.equal(typeof vm.runInContext('initDevUi', ctx), 'function');

  // Verify cache invalidates when any module inside public/app/ changes.
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'ponte-bundle-copy-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  await cp(path.join(repoRoot, 'public'), path.join(tempRoot, 'public'), { recursive: true });
  const srv2 = await createApp({
    rootDir: tempRoot,
    dataDir: path.join(tempRoot, 'private'),
    token: 'bundle_test_token_with_at_least_32_characters',
    env: {},
    desktop: { getState: async () => ({ hostname: 'bundle-copy' }), close: async () => {} },
    audio: { close: async () => {} },
  });
  t.after(() => srv2.close());
  await new Promise(resolve => srv2.server.listen(0, '127.0.0.1', resolve));
  const port2 = srv2.server.address().port;
  const get2 = (urlPath, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: port2, path: urlPath, method: 'GET', headers: { 'Accept-Encoding': 'identity', ...headers } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
  const first = await get2('/app.js');
  assert.equal(first.status, 200);
  const ansiPath = path.join(tempRoot, 'public/app/ansi.js');
  const origAnsi = await readFile(ansiPath, 'utf8');
  await writeFile(ansiPath, `${origAnsi}\n// cache-invalidation-marker\n`);
  const second = await get2('/app.js', { 'If-None-Match': first.headers.etag });
  assert.equal(second.status, 200);
  assert.notEqual(second.headers.etag, first.headers.etag);
  assert.match(second.body, /cache-invalidation-marker/);
});
