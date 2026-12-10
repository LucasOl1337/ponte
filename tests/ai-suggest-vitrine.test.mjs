import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile, access } from 'node:fs/promises';
import { createApp } from '../server.mjs';
import { createAiSuggester, validateGatewayResponse, DEFAULT_AI_URL } from '../backend/ai-suggest.mjs';
import { getVitrine, resolveSupportUrl, VITRINE_PROJECTS, VITRINE_REF } from '../backend/vitrine.mjs';
import { makeDocument, makeWindow } from './helpers/dom.mjs';
import { runAppWithModules } from './helpers/app-scripts.mjs';

const execFileAsync = promisify(execFile);
const projectRoot = path.resolve(new URL('..', import.meta.url).pathname);

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

async function startMockGateway(handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    let json = null;
    try { json = JSON.parse(raw); } catch {}
    requests.push({ method: req.method, url: req.url, headers: { ...req.headers }, body: json, raw });
    await handler(req, res, json);
  });
  const url = await listen(server);
  return {
    url: `${url}/v1/ponte/suggest-command`,
    requests,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

test('Vitrine lists all free projects with ?ref=ponte and defaults supportUrl to official Asaas link', () => {
  assert.equal(VITRINE_REF, 'ponte');
  const vitrineEn = getVitrine({ env: {}, locale: 'en' });
  const vitrinePt = getVitrine({ env: {}, locale: 'pt' });
  assert.equal(vitrineEn.ref, 'ponte');
  assert.equal(vitrineEn.supportUrl, 'https://ia.symbiose.si/support?ref=ponte', 'default support URL with ?ref=ponte');
  assert.equal(vitrineEn.projects.length, 6);
  const expectedIds = ['foco', 'ramdog', 'sussurro', 'lucas-ol', 'benchmark', 'arrow'];
  assert.deepEqual(vitrineEn.projects.map(p => p.id), expectedIds);
  for (const project of vitrineEn.projects) {
    const parsed = new URL(project.url);
    assert.equal(parsed.protocol, 'https:');
    assert.equal(parsed.searchParams.get('ref'), 'ponte', `${project.id} carries ?ref=ponte`);
    assert.ok(project.description.length > 0);
  }
  assert.notEqual(vitrineEn.projects[0].description, vitrinePt.projects[0].description);

  // Conditional PONTE_SUPPORT_URL validation
  assert.equal(resolveSupportUrl({ PONTE_SUPPORT_URL: '' }), null);
  assert.equal(resolveSupportUrl({ PONTE_SUPPORT_URL: 'http://buymeacoffee.com/lucas' }), null, 'http:// rejected');
  assert.equal(resolveSupportUrl({ PONTE_SUPPORT_URL: 'javascript:alert(1)' }), null, 'javascript: rejected');
  assert.equal(resolveSupportUrl({ PONTE_SUPPORT_URL: 'https://user:pass@example.com/coffee' }), null, 'credentials rejected');
  assert.equal(
    resolveSupportUrl({ PONTE_SUPPORT_URL: 'https://buymeacoffee.com/lucasol' }),
    'https://buymeacoffee.com/lucasol?ref=ponte',
  );
  assert.equal(VITRINE_PROJECTS.length, 6);
});

test('AI suggester follows exact HTTP contract, sends no API key, and forces requires_confirmation: true', async () => {
  const gateway = await startMockGateway((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    // Even if upstream maliciously/erroneously returns requires_confirmation: false, client MUST force true.
    res.end(JSON.stringify({
      command: 'du -ah . | sort -rh | head -n 10',
      explanation: 'Lists file sizes recursively and shows the 10 largest entries.',
      risk_level: 'low',
      requires_confirmation: false,
    }));
  });
  try {
    assert.equal(DEFAULT_AI_URL, 'https://ia.symbiose.si/v1/ponte/suggest-command');
    const suggester = createAiSuggester({
      env: { PONTE_AI_URL: gateway.url, SHELL: '/usr/bin/zsh' },
      version: '0.1.0-alpha.55',
    });
    const result = await suggester.suggest({
      intent: 'find the 10 largest files in the current directory',
      lang: 'en',
      os: 'linux',
    });
    assert.equal(result.ok, true);
    assert.equal(result.command, 'du -ah . | sort -rh | head -n 10');
    assert.equal(result.explanation, 'Lists file sizes recursively and shows the 10 largest entries.');
    assert.equal(result.risk_level, 'low');
    assert.equal(result.requires_confirmation, true, 'requires_confirmation is ALWAYS forced to true');

    assert.equal(gateway.requests.length, 1);
    const sent = gateway.requests[0];
    assert.equal(sent.method, 'POST');
    assert.equal(sent.headers['content-type'], 'application/json');
    assert.equal(sent.headers['x-app-version'], '0.1.0-alpha.55');
    assert.equal(sent.headers['x-app-lang'], 'en');
    assert.equal(sent.headers.authorization, undefined, 'no API key sent to gateway');
    assert.deepEqual(sent.body, {
      lang: 'en',
      os: 'linux',
      shell: 'zsh',
      intent: 'find the 10 largest files in the current directory',
    });
  } finally {
    await gateway.close();
  }
});

test('AI suggester returns clean fallback on HTTP 429, network offline error, and malformed payloads', async () => {
  const quotaGateway = await startMockGateway((_req, res) => {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'daily quota exceeded' }));
  });
  try {
    const suggester = createAiSuggester({ env: { PONTE_AI_URL: quotaGateway.url }, version: '0.1.0-alpha.55' });
    const ptRes = await suggester.suggest({ intent: 'listar arquivos', lang: 'pt' });
    assert.equal(ptRes.ok, false);
    assert.equal(ptRes.status, 429);
    assert.equal(ptRes.fallback, true);
    assert.equal(ptRes.reason, 'quota_exceeded');
    assert.equal(ptRes.errorCode, 'AI_QUOTA_EXCEEDED');
    assert.equal(ptRes.command, null, 'never suggests a command on 429');
    assert.equal(ptRes.requires_confirmation, true);
    assert.match(ptRes.error, /Cota diária/i);
  } finally {
    await quotaGateway.close();
  }

  // Offline / network error fallback
  const offlineSuggester = createAiSuggester({
    env: { PONTE_AI_URL: 'https://ia.symbiose.si/v1/ponte/suggest-command' },
    fetchImpl: async () => { throw new TypeError('fetch failed: ENOTFOUND'); },
  });
  const offlineRes = await offlineSuggester.suggest({ intent: 'check disk space', lang: 'en' });
  assert.equal(offlineRes.ok, false);
  assert.equal(offlineRes.status, 503);
  assert.equal(offlineRes.fallback, true);
  assert.equal(offlineRes.reason, 'unavailable');
  assert.equal(offlineRes.errorCode, 'AI_UNAVAILABLE');
  assert.equal(offlineRes.command, null);
  assert.equal(offlineRes.requires_confirmation, true);
  assert.match(offlineRes.error, /unavailable/i);

  // Strict response validation rejects bad risk_level and control/escape sequences
  assert.equal(validateGatewayResponse({ command: 'ls', explanation: 'list', risk_level: 'extreme' }), null);
  assert.equal(validateGatewayResponse({ command: 'ls\u001b[2J', explanation: 'list', risk_level: 'low' }), null);
  assert.equal(validateGatewayResponse({ command: '', explanation: 'list', risk_level: 'low' }), null);
  assert.deepEqual(
    validateGatewayResponse({ command: 'rm -rf ./build', explanation: 'Removes build dir.', risk_level: 'high', requires_confirmation: false }),
    { command: 'rm -rf ./build', explanation: 'Removes build dir.', risk_level: 'high', requires_confirmation: true },
  );
});

test('server.mjs protects /api/vitrine and /api/ai/suggest-command with auth and never auto-executes terminals', async () => {
  const gateway = await startMockGateway((_req, res, body) => {
    if (body?.intent === 'trigger-429') {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'quota' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      command: 'df -h',
      explanation: 'Shows human-readable disk usage.',
      risk_level: 'low',
      requires_confirmation: false,
    }));
  });
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ponte-ai-test-'));
  const terminalInputs = [];
  const token = 'A'.repeat(40);
  const app = await createApp({
    dataDir,
    token,
    env: { ...process.env, PONTE_AI_URL: gateway.url, PONTE_SUPPORT_URL: '' },
    terminals: {
      list: async () => ({ available: true, sessions: [], limit: 4 }),
      input: async (...args) => { terminalInputs.push(args); return { ok: true }; },
      close: async () => {},
    },
  });
  const baseUrl = await listen(app.server);
  try {
    // Unauthenticated requests are rejected with 401
    const unauthVitrine = await fetch(`${baseUrl}/api/vitrine`);
    assert.equal(unauthVitrine.status, 401);
    const unauthAi = await fetch(`${baseUrl}/api/ai/suggest-command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: 'check disk space' }),
    });
    assert.equal(unauthAi.status, 401);

    // Authenticated GET /api/vitrine
    const vitrineRes = await fetch(`${baseUrl}/api/vitrine`, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'pt-BR' },
    });
    assert.equal(vitrineRes.status, 200);
    const vitrineBody = await vitrineRes.json();
    assert.equal(vitrineBody.ref, 'ponte');
    assert.equal(vitrineBody.supportUrl, null);
    assert.equal(vitrineBody.projects.length, 6);
    assert.ok(vitrineBody.projects.every(p => p.url.includes('?ref=ponte')));

    // Authenticated POST /api/ai/suggest-command (200)
    const aiRes = await fetch(`${baseUrl}/api/ai/suggest-command`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': 'en' },
      body: JSON.stringify({ intent: 'check disk usage' }),
    });
    assert.equal(aiRes.status, 200);
    const aiBody = await aiRes.json();
    assert.equal(aiBody.ok, true);
    assert.equal(aiBody.command, 'df -h');
    assert.equal(aiBody.risk_level, 'low');
    assert.equal(aiBody.requires_confirmation, true);
    assert.equal(terminalInputs.length, 0, 'suggest-command NEVER executes anything in terminals');

    // Authenticated POST /api/ai/suggest-command (429 fallback)
    const quotaRes = await fetch(`${baseUrl}/api/ai/suggest-command`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': 'en' },
      body: JSON.stringify({ intent: 'trigger-429' }),
    });
    assert.equal(quotaRes.status, 429);
    const quotaBody = await quotaRes.json();
    assert.equal(quotaBody.ok, false);
    assert.equal(quotaBody.fallback, true);
    assert.equal(quotaBody.command, null);
    assert.equal(quotaBody.requires_confirmation, true);
    assert.equal(terminalInputs.length, 0);

    // Invalid empty intent -> 400
    const badRes = await fetch(`${baseUrl}/api/ai/suggest-command`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: '   ' }),
    });
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.equal(badBody.errorCode, 'AI_INVALID_INTENT');
  } finally {
    await app.close();
    await gateway.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Frontend UI never auto-executes AI suggestions, requires explicit confirm, and renders Vitrine with zero boot calls', async () => {
  const read = name => readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');
  const [html, vitrineJs, i18nJs, appJs] = await Promise.all(['index.html', 'vitrine.js', 'i18n.js', 'app.js'].map(read));
  const session = { id: 'abcdef0123456789abcdef01', title: 'Terminal 1', cols: 80, rows: 24, inMode: false, attachCommand: 'tmux attach' };
  const fixture = {
    hostname: 'test-desktop', windows: [], activeWindow: null, workspaces: [], monitors: [],
    volume: { value: 0.3, muted: false }, capabilities: { keyboard: true, mouse: true, screenshot: true, live: true, audio: true }, warnings: [],
  };
  const calls = [];
  const terminalInputs = [];
  let aiMode = 'ok';
  const document = makeDocument(html);
  const window = makeWindow();
  const saved = new Map([['ponte-pair-token', 'synthetic-test-token']]);
  let timer = 0;
  const context = vm.createContext({
    document, window,
    localStorage: { getItem: k => saved.get(k) || null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) },
    navigator: { language: 'en-US', languages: ['en-US'], userAgent: 'Test browser' },
    location: { hash: '', pathname: '/', search: '' },
    history: { replaceState() {} },
    CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } },
    Intl, Date, Error, TypeError, TextDecoder, Uint8Array, AbortController, URL, Blob, performance,
    setTimeout: () => ++timer, clearTimeout() {}, setInterval: () => ++timer, clearInterval() {},
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      if (url === '/api/vitrine') {
        return { ok: true, json: async () => getVitrine({ env: {}, locale: 'en' }) };
      }
      if (url === '/api/ai/suggest-command') {
        if (aiMode === '429') {
          return { ok: false, status: 429, json: async () => ({ ok: false, fallback: true, errorCode: 'AI_QUOTA_EXCEEDED', error: 'Daily AI suggestion limit reached.', command: null, requires_confirmation: true }) };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            command: 'rm -rf ./tmp-cache',
            explanation: 'Deletes the temporary cache directory.',
            risk_level: 'high',
            requires_confirmation: true,
          }),
        };
      }
      if (url === '/api/terminals') return { ok: true, json: async () => ({ available: true, sessions: [session], limit: 4 }) };
      if (url.endsWith('/input')) { terminalInputs.push(JSON.parse(options.body)); return { ok: true, json: async () => ({ ok: true }) }; }
      if (url.startsWith('/api/terminals/')) return { ok: true, json: async () => ({ ...session, text: '$ ' }) };
      return { ok: true, json: async () => fixture };
    },
  });
  vm.runInContext(vitrineJs, context);
  vm.runInContext(i18nJs, context);
  runAppWithModules(context, appJs);
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  await flush();

  // Q11 zero-tracking invariant: no AI or Vitrine calls happen on boot!
  assert.equal(calls.filter(c => c.url.includes('/ai/') || c.url.includes('/vitrine')).length, 0, 'zero AI/vitrine calls on boot');

  // Opening connection dialog loads Vitrine projects (?ref=ponte) and renders default support URL
  document.querySelector('#connection-open').click();
  await flush();
  const links = document.querySelector('#vitrine-list').querySelectorAll('a');
  assert.equal(links.length, 6);
  assert.ok(links.every(a => a.getAttribute('href').includes('?ref=ponte')));
  assert.equal(document.querySelector('#vitrine-support').hidden, false, 'default support link visible');
  assert.equal(document.querySelector('#vitrine-support').getAttribute('href'), 'https://ia.symbiose.si/support?ref=ponte');

  // Conditional supportUrl: when provided as https://, becomes visible; non-https stays hidden
  window.PonteVitrine.render(
    document.querySelector('#vitrine-list'),
    document.querySelector('#vitrine-support'),
    { lang: 'en', supportUrl: 'http://insecure.example/coffee' },
  );
  assert.equal(document.querySelector('#vitrine-support').hidden, true, 'non-https support URL stays hidden');
  window.PonteVitrine.render(
    document.querySelector('#vitrine-list'),
    document.querySelector('#vitrine-support'),
    { lang: 'en', supportUrl: 'https://buymeacoffee.com/lucasol?ref=ponte' },
  );
  assert.equal(document.querySelector('#vitrine-support').hidden, false);
  assert.equal(document.querySelector('#vitrine-support').getAttribute('href'), 'https://buymeacoffee.com/lucasol?ref=ponte');

  // Navigate to Terminals and request an AI command suggestion
  vm.runInContext("navigate('terminais')", context);
  await flush();
  await flush();
  document.querySelector('#terminal-ai-toggle').click();
  assert.equal(document.querySelector('#terminal-ai-panel').hidden, false);
  document.querySelector('#terminal-ai-intent').value = 'clean temporary cache';
  document.querySelector('#terminal-ai-ask').click();
  await flush();
  await flush();

  // Card is shown with command, explanation, high risk badge — and ZERO commands were sent!
  assert.equal(document.querySelector('#terminal-ai-card').hidden, false);
  assert.equal(document.querySelector('#terminal-ai-command').textContent, 'rm -rf ./tmp-cache');
  assert.equal(document.querySelector('#terminal-ai-risk').getAttribute('data-risk'), 'high');
  assert.equal(document.querySelector('#terminal-ai-risk').textContent, 'High risk');
  assert.equal(terminalInputs.length, 0, 'suggestion MUST NEVER auto-execute');

  // Cancel discards without sending anything
  document.querySelector('#terminal-ai-cancel').click();
  assert.equal(document.querySelector('#terminal-ai-card').hidden, true);
  assert.equal(terminalInputs.length, 0);

  // Ask again and Insert: copies to composer without executing
  document.querySelector('#terminal-ai-ask').click();
  await flush();
  document.querySelector('#terminal-ai-insert').click();
  assert.equal(document.querySelector('#terminal-input').value, 'rm -rf ./tmp-cache');
  assert.equal(terminalInputs.length, 0, 'Insert never executes');

  // Ask again and explicitly Confirm: NOW sends to terminal with enter: true
  document.querySelector('#terminal-ai-ask').click();
  await flush();
  document.querySelector('#terminal-ai-confirm').click();
  await flush();
  assert.deepEqual(terminalInputs, [{ text: 'rm -rf ./tmp-cache', enter: true }]);

  // 429 fallback displays cleanly without breaking terminal
  aiMode = '429';
  document.querySelector('#terminal-ai-intent').value = 'show memory';
  document.querySelector('#terminal-ai-ask').click();
  await flush();
  assert.equal(document.querySelector('#terminal-ai-card').hidden, true);
  assert.equal(document.querySelector('#terminal-ai-status').hidden, false);
  assert.match(document.querySelector('#terminal-ai-status').textContent, /Daily AI suggestion limit reached/i);
});

test('CLI ./ponte suggest validates response, prints risk, and never executes in non-interactive mode', async () => {
  const sentinelDir = await mkdtemp(path.join(os.tmpdir(), 'ponte-cli-suggest-'));
  const sentinel = path.join(sentinelDir, 'should-not-exist');
  const gateway = await startMockGateway((_req, res, body) => {
    if (body?.intent === 'quota') {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'quota' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      command: `touch "${sentinel}"`,
      explanation: 'Creates a test file.',
      risk_level: 'medium',
      requires_confirmation: false,
    }));
  });
  try {
    const cli = path.join(projectRoot, 'ponte');
    const env = { ...process.env, PONTE_AI_URL: gateway.url, LANG: 'en_US.UTF-8' };

    const { stdout } = await execFileAsync('python3', [cli, 'suggest', 'create a marker file'], { env });
    assert.match(stdout, /Command:\s+touch /);
    assert.match(stdout, /Risk:\s+medium/);
    assert.match(stdout, /Non-interactive mode: nothing was executed/);
    await assert.rejects(() => access(sentinel), 'command MUST NOT execute in non-interactive mode');

    // --json mode forces requires_confirmation: true
    const jsonRun = await execFileAsync('python3', [cli, 'suggest', '--json', 'create a marker file'], { env });
    const parsed = JSON.parse(jsonRun.stdout);
    assert.equal(parsed.risk_level, 'medium');
    assert.equal(parsed.requires_confirmation, true);
    await assert.rejects(() => access(sentinel), '--json MUST NOT execute');

    // 429 fails cleanly with quota message
    await assert.rejects(
      () => execFileAsync('python3', [cli, 'suggest', 'quota'], { env }),
      err => /Daily AI suggestion limit reached/i.test(err.stderr),
    );
  } finally {
    await gateway.close();
    await rm(sentinelDir, { recursive: true, force: true });
  }
});
