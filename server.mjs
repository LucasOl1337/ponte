import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { mkdir, realpath, lstat, open, chmod, readFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';
import { createDesktop } from './backend/desktop.mjs';
import { createAudioStore, MAX_AUDIO_BYTES } from './backend/audio.mjs';
import { createImageInbox, MAX_IMAGE_BYTES } from './backend/images.mjs';
import { ApiError, runCommand } from './backend/process.mjs';
import { createLiveStreaming } from './backend/live.mjs';
import { createTerminals } from './backend/terminals.mjs';
import { createAgents } from './backend/agents.mjs';
import { createAgentEvents, createTranscriptEvents } from './backend/agent-events.mjs';
import { createTailscaleIdentity, pairingRejection } from './backend/tailscale.mjs';
import { createTranscriber, MAX_DICTATION_BYTES } from './backend/stt.mjs';
import { defaultPaths, loadSettings, isTailscaleIpv4Bind } from './backend/config.mjs';
import { message, publicErrorParameters, requestLocale } from './backend/i18n.mjs';
import { readNativeTls } from './backend/tls.mjs';
import { createMesh, peerFailure } from './backend/mesh.mjs';
import { acceptUpgrade, rejectUpgrade } from './backend/ws.mjs';
import { createRemoteDesktop } from './backend/rd.mjs';
import { createFleet } from './backend/fleet.mjs';
import { createDevices } from './backend/devices.mjs';
import { createWindowsTargets } from './backend/windows.mjs';
import { getVitrine } from './backend/vitrine.mjs';
import { createAiSuggester } from './backend/ai-suggest.mjs';
export { isTailscaleIpv4Bind } from './backend/config.mjs';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
let uiVersion = 'dev';
try { uiVersion = String(JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8')).version || 'dev'); } catch {}
const staticTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const inside = (root, child) => child === root || child.startsWith(`${root}${path.sep}`);
// Static files are revalidated on every load (no-cache + ETag) instead of being
// refetched whole (no-store), and text is sent compressed when the client
// accepts it. A new deploy changes the ETag, so a version reload still gets it.
const compressible = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.svg']);
const gzipAsync = promisify(gzip), brotliAsync = promisify(brotliCompress);
const MAX_CACHED_STATIC = 4 * 1024 * 1024;
// Modular frontend files concatenated ahead of public/app.js when serving /app.js.
// Keeps source modular in public/app/*.js while staying 100% compatible with installed
// Android APKs (<= 0.1.0-alpha.55) whose LoopbackProxy only allowlists /app.js.
export const APP_BUNDLE_MODULES = Object.freeze([
  '/app/screen-stream.js',
  '/app/ansi.js',
  '/app/keybar.js',
  '/app/mesh-fleet.js',
  '/app/state-view.js',
  '/app/live-stream.js',
  '/app/screen-input.js',
  '/app/agents-ui.js',
  '/app/terminals-ui.js',
  '/app/media-ui.js',
  '/app/dev-ui.js',
]);
function acceptedEncoding(header) {
  const offered = new Map();
  for (const part of String(header || '').toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map(item => item.trim());
    const weight = params.find(item => item.startsWith('q='));
    if (name) offered.set(name, weight ? Number(weight.slice(2)) : 1);
  }
  return ['br', 'gzip'].find(name => (offered.has(name) ? offered.get(name) : offered.get('*')) > 0) || null;
}
const etagMatches = (header, etag) => typeof header === 'string'
  && header.split(',').some(item => item.trim() === '*' || item.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''));

async function initializeToken(dataDir, publicDir, suppliedToken) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const actualDir = await realpath(dataDir);
  const actualPublic = await realpath(publicDir).catch(() => path.resolve(publicDir));
  if (inside(actualPublic, actualDir)) throw new Error('Private state must be outside public/.');
  await chmod(actualDir, 0o700);
  const tokenFile = path.join(actualDir, 'token');
  let handle;
  try {
    handle = await open(tokenFile, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    await handle.writeFile(`${suppliedToken || randomBytes(32).toString('base64url')}\n`);
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  finally { await handle?.close(); }
  const tokenStat = await lstat(tokenFile);
  if (!tokenStat.isFile() || tokenStat.size > 256) throw new Error('Invalid token file.');
  await chmod(tokenFile, 0o600);
  const token = (await readFile(tokenFile, 'utf8')).trim();
  if (!/^[a-zA-Z0-9_-]{32,128}$/.test(token)) throw new Error('Invalid pairing token.');
  return { token, dataDir: actualDir };
}

function authority(value) {
  if (typeof value !== 'string' || value.length > 255 || /[\s/@?#\\]/u.test(value)) return null;
  try {
    const match = value.match(/^(\[[a-f0-9:]+\]|[^:]+)(?::([0-9]{1,5}))?$/i);
    if (!match || (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535))) return null;
    const parsed = new URL(`http://${value}`);
    if (parsed.pathname !== '/' || !parsed.hostname) return null;
    // Preserve the explicitly supplied port: URL(http://…) would erase :80,
    // which must remain distinct when validating an https browser origin.
    const hostname = parsed.hostname.toLowerCase();
    const port = match[2] ? String(Number(match[2])) : '';
    return { host: hostname + (port ? `:${port}` : ''), hostname, port };
  } catch { return null; }
}

function createRequestGuard(trustedHosts) {
  const trusted = new Set();
  for (const item of trustedHosts) {
    const parsed = authority(item.trim());
    if (!parsed) throw new Error('Trusted hosts must be hostnames, optionally with a port, without a URL scheme.');
    trusted.add(parsed.host);
    if (!parsed.port) trusted.add(`${parsed.hostname}:443`);
  }
  const local = new Set(['localhost', '127.0.0.1', '[::1]']);
  const allowed = (item) => item && (local.has(item.hostname) || trusted.has(item.host));
  return (req) => {
    const host = authority(req.headers.host);
    if (!allowed(host)) throw new ApiError(403, 'HOST_NOT_ALLOWED');
    if (req.headers.origin !== undefined) {
      let origin;
      try { origin = new URL(req.headers.origin); } catch { throw new ApiError(403, 'ORIGIN_NOT_ALLOWED'); }
      const originHost = authority(origin.host);
      const secure = origin.protocol === 'https:' || (origin.protocol === 'http:' && local.has(originHost?.hostname));
      const sameHost = originHost?.host === host.host || (origin.protocol === 'https:' && `${originHost?.hostname}:443` === host.host);
      if (!secure || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || !allowed(originHost) || !sameHost) throw new ApiError(403, 'ORIGIN_NOT_ALLOWED');
    }
  };
}

// A relayed state must not teach the phone's proxy another node's MAC: it
// keeps the first one it sees as the PC to wake.
function stripMac(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return;
  if (!Array.isArray(value) && Object.hasOwn(value, 'mac')) delete value.mac;
  for (const item of Object.values(value)) stripMac(item, depth + 1);
}

async function readJson(req, maxBytes) {
  if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
  const body = await readBody(req, maxBytes);
  try { return JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
}

const bearer = req => { const value = req.headers.authorization; return typeof value === 'string' && value.startsWith('Bearer ') ? value.slice(7) : ''; };

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

// A coloured terminal read can be 100+ KiB of repeated escapes polled every
// few hundred ms; gzip (fast level) brings it to a few KiB over Tailscale.
async function compressedJson(req, res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  if (body.length < 8192 || !/(^|,)\s*gzip\s*(;|,|$)/i.test(String(req.headers['accept-encoding'] || ''))) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' }); res.end(body); return; }
  const gzipped = await gzipAsync(body, { level: 1 });
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  res.end(gzipped);
}

function readBody(req, maxBytes, timeout = 15000) {
  if (req.headers['content-length'] && (!/^\d+$/.test(req.headers['content-length']) || Number(req.headers['content-length']) > maxBytes)) {
    const error = new ApiError(413, 'PAYLOAD_TOO_LARGE'); error.close = true; throw error;
  }
  return new Promise((resolve, reject) => {
    let size = 0, finished = false;
    const chunks = [];
    const timer = setTimeout(() => fail(new ApiError(408, 'UPLOAD_TIMEOUT')), timeout);
    const cleanup = () => { clearTimeout(timer); req.off('data', data); req.off('end', end); req.off('aborted', abort); req.off('error', abort); };
    const fail = (error) => { if (finished) return; finished = true; cleanup(); req.pause(); error.close = true; reject(error); };
    const data = (chunk) => { size += chunk.length; if (size > maxBytes) fail(new ApiError(413, 'PAYLOAD_TOO_LARGE')); else chunks.push(chunk); };
    const end = () => { if (finished) return; finished = true; cleanup(); resolve(Buffer.concat(chunks, size)); };
    const abort = () => fail(new ApiError(400, 'UPLOAD_INTERRUPTED'));
    req.on('data', data); req.once('end', end); req.once('aborted', abort); req.once('error', abort);
  });
}

function createLimits() {
  let tokens = 200, last = Date.now(), actions = 0, tail = Promise.resolve(), stopping = false;
  const inFlight = new Map();
  return {
    request() {
      const now = Date.now(); tokens = Math.min(200, tokens + (now - last) * 0.12); last = now;
      if (tokens < 1) throw new ApiError(429, 'RATE_LIMITED');
      tokens--;
    },
    async only(key, limit, callback) {
      if ((inFlight.get(key) || 0) >= limit) throw new ApiError(429, 'OPERATION_BUSY');
      inFlight.set(key, (inFlight.get(key) || 0) + 1);
      try { return await callback(); } finally { inFlight.set(key, inFlight.get(key) - 1); }
    },
    async action(callback) {
      if (stopping) throw new ApiError(503, 'SERVER_RESTARTING');
      if (actions >= 24) throw new ApiError(429, 'ACTION_QUEUE_FULL');
      actions++;
      const result = tail.then(() => {
        if (stopping) throw new ApiError(503, 'SERVER_RESTARTING');
        return callback();
      });
      tail = result.catch(() => {});
      try { return await result; } finally { actions--; }
    },
    stop() { stopping = true; },
    async drain() { await tail; },
  };
}

export async function createApp(options = {}) {
  const rootDir = path.resolve(options.rootDir || projectRoot);
  const publicDir = path.join(rootDir, 'public');
  const env = options.env || process.env;
  const settings = options.settings;
  const nativeTls = options.nativeTls || await readNativeTls(
    settings?.nativeTls?.certFile || env.OMARCHY_REMOTE_TLS_CERT,
    settings?.nativeTls?.keyFile || env.OMARCHY_REMOTE_TLS_KEY,
    publicDir,
  );
  const initialized = await initializeToken(path.resolve(options.dataDir || settings?.dataDir || env.OMARCHY_REMOTE_DATA || defaultPaths(env).dataDir), publicDir, options.token);
  const tokenBytes = Buffer.from(initialized.token);
  const guard = createRequestGuard(options.trustedHosts || settings?.trustedHosts || (env.OMARCHY_REMOTE_TRUSTED_HOSTS || '').split(',').filter(Boolean));
  const desktop = options.desktop || createDesktop({ env });
  const audio = options.audio || await createAudioStore(initialized.dataDir, { env });
  const limits = createLimits();
  const live = createLiveStreaming(desktop);
  const terminals = options.terminals || createTerminals(initialized.dataDir, { env, sshHosts: options.sshHosts || settings?.sshHosts });
  const images = options.images || await createImageInbox(initialized.dataDir, { env, terminals, clipboard: options.clipboard });
  const agents = options.agents || createAgents({ env, dataDir: initialized.dataDir });
  const agentEvents = options.agentEvents || createAgentEvents({ list: () => agents.list() });
  const transcriptEvents = createTranscriptEvents({ read: (id,query) => limits.only('agents',2,() => agents.transcript(id,query)) });
  const transcriber = options.transcriber || createTranscriber(initialized.dataDir, { env });
  const aiSuggest = options.aiSuggest || createAiSuggester({ env, version: uiVersion, fetchImpl: options.aiFetch });
  const tailnetIdentity = options.tailnetIdentity || createTailscaleIdentity({ env, selfAddress: settings?.nativeTls?.host || env.OMARCHY_REMOTE_NATIVE_BIND });
  // Other nodes pin this CA (or the self-signed leaf when there is no CA).
  const caPem = options.caPem || (settings?.nativeTls?.caFile ? await readFile(settings.nativeTls.caFile, 'utf8') : nativeTls?.cert ? String(nativeTls.cert) : null);
  const mesh = options.mesh || await createMesh({
    dataDir: initialized.dataDir, env, identity: tailnetIdentity, version: uiVersion, caPem, selfPort: settings?.nativeTls?.port, kind: settings?.nodeKind,
    enabled: !!settings?.nativeTls && env.PONTE_MESH !== '0', ...options.meshOptions,
  });
  const fleet = options.fleet || createFleet({ env, dataDir: initialized.dataDir, mesh, terminals, sshHosts: options.sshHosts || settings?.sshHosts, ...options.fleetOptions });
  const devicesBase = options.devices || createDevices({ env, mesh, fleet, ...options.devicesOptions });
  // Windows machines (windows.hosts): screen and input through their agent, over SSH.
  const windows = options.windows || createWindowsTargets({ hosts: settings?.windowsHosts || [], configDir: path.dirname(defaultPaths(env).configFile), dataDir: initialized.dataDir, env });
  const devices = windows.size ? { ...devicesBase, list: async (...args) => windows.decorate(await devicesBase.list(...args)) } : devicesBase;
  const windowsLive = new Map();
  const liveFor = target => { if (!windowsLive.has(target)) windowsLive.set(target, createLiveStreaming(windows.liveSource(target))); return windowsLive.get(target); };
  // The owner token, or a paired node's token over the tailnet listener only
  // (bound to that node's address). The RD WebSocket reuses this.
  function authenticate(token, req) {
    const candidate = Buffer.from(typeof token === 'string' ? token : '');
    if (candidate.length === tokenBytes.length && timingSafeEqual(candidate, tokenBytes)) return { kind: 'owner' };
    if (!req?.ponteNative && req?.socket?.encrypted !== true) return null;
    const peer = mesh.authorizePeer(token, req.socket?.remoteAddress);
    return peer ? { kind: 'peer', peer } : null;
  }
  function relayedState(value, peer) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    stripMac(value);
    value.node = { id: peer.peerId, name: peer.name, version: typeof value.version === 'string' ? value.version : null };
    value.version = uiVersion;
    value.mesh = { ...mesh.view(), target: peer.peerId };
    return value;
  }
  const readMonitors = async () => {
    const list = JSON.parse(await runCommand('hyprctl', ['-j', 'monitors'], { env, timeout: 3000 }));
    if (!Array.isArray(list)) throw new ApiError(503, 'HYPRLAND_INVALID_RESPONSE');
    return list;
  };
  // Same toggle the power actions use: Hyprland 0.56 only exposes a dpms toggle.
  const wakeMonitor = async (name) => {
    if (typeof name !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(name)) return;
    const list = await readMonitors();
    if (list.find(m => m.name === name)?.dpmsStatus !== false) return;
    await runCommand('hyprctl', ['dispatch', `hl.dsp.dpms({ monitor = "${name}" })`], { env, timeout: 3000 });
  };
  const rd = options.rd || createRemoteDesktop({ env, readMonitors, wakeMonitor, node: () => ({ id: mesh.id, name: mesh.name }), ...options.rdOptions });
  // /api/fleet* and the fleet.* actions share one dispatcher.
  async function fleetCall(type, value = {}) {
    const fresh = value.fresh === true;
    if (type === 'fleet.list') return fleet.overview({ fresh, deep: value.deep === true });
    if (type === 'fleet.sessions') return fleet.sessions({ fresh });
    if (type === 'fleet.check') {
      const listing = await fleet.overview({ fresh: true, deep: true });
      const machine = typeof value.machine === 'string' ? await devices.machine(value.machine) : null;
      return machine ? { machine: listing.machines.find(item => item.id === machine) || null } : listing;
    }
    if (type === 'fleet.probe') return fleet.probe(await devices.machine(value.machine), { fresh: true });
    if (type === 'fleet.handoff') {
      const { type: _, ...rest } = value;
      for (const key of ['from', 'to']) if (Object.hasOwn(rest, key)) rest[key] = await devices.machine(rest[key]);
      return fleet.handoff(rest);
    }
    // The phone's proxy gives up after 15 s: a short wait keeps polling cheap.
    if (type === 'fleet.job') {
      const wait = Number.isInteger(value.wait) ? Math.min(10, Math.max(0, value.wait)) : 0;
      return wait ? fleet.wait(value.id, wait * 1000) : fleet.job(value.id);
    }
    if (type === 'fleet.jobs') return fleet.jobs();
    throw new ApiError(400, 'FLEET_INVALID_REQUEST');
  }
  async function fleetRoute(req, res, pathname, query) {
    const flag = name => ['1', 'true'].includes(query.get(name));
    if (pathname === '/api/fleet' && req.method === 'GET') { json(res, 200, await limits.only('fleet', 2, () => fleetCall('fleet.list', { fresh: flag('fresh'), deep: flag('deep') }))); return; }
    if (pathname === '/api/fleet/sessions' && req.method === 'GET') { json(res, 200, await limits.only('fleet', 2, () => fleetCall('fleet.sessions', { fresh: flag('fresh') }))); return; }
    if (pathname === '/api/fleet/check' && req.method === 'POST') { json(res, 200, await limits.only('fleet', 2, () => fleetCall('fleet.check', {}))); return; }
    const probeRoute = pathname.match(/^\/api\/fleet\/machines\/([^/]{1,80})\/probe$/);
    if (probeRoute && req.method === 'POST') { json(res, 200, await limits.only('fleet', 2, () => fleetCall('fleet.probe', { machine: decodeURIComponent(probeRoute[1]) }))); return; }
    if (pathname === '/api/fleet/handoff' && req.method === 'POST') {
      const value = await limits.only('body', 8, () => readJson(req, 4096));
      const plain = value && typeof value === 'object' && !Array.isArray(value);
      json(res, 202, plain ? await fleetCall('fleet.handoff', { ...value, type: 'fleet.handoff' }) : fleet.handoff(value)); return;
    }
    if (pathname === '/api/fleet/jobs' && req.method === 'GET') { json(res, 200, fleet.jobs()); return; }
    const jobRoute = pathname.match(/^\/api\/fleet\/jobs\/([a-f0-9]{16})$/);
    if (jobRoute && req.method === 'GET') {
      // ?wait=N holds the answer until the job ends or N seconds pass (max 60).
      const wait = Math.min(60, Math.max(0, Number(query.get('wait')) || 0));
      json(res, 200, wait ? await fleet.wait(jobRoute[1], wait * 1000) : fleet.job(jobRoute[1])); return;
    }
    throw new ApiError(404, 'ROUTE_NOT_FOUND');
  }
  const activeRequests = new Set();
  let shuttingDown = false, closingPromise;

  // Who may open a remote-desktop session: today the owner's token. The mesh
  // extends this with peer tokens (bound to a node id and its tailnet IP).
  // Returns a principal or null.
  async function authorizeRd(token, req) {
    const caller = authenticate(token, req);
    // Whoever sits at this machine sees that another node took the screen.
    if (caller?.kind === 'peer') notifyPeerControl(caller.peer);
    return caller;
  }
  function notifyPeerControl(peer) {
    const text = message('RD_PEER_CONTROL', env.LANG?.startsWith('pt') ? 'pt' : 'en', { name: peer.name || peer.ip });
    if (options.notify) { options.notify(text); return; }
    runCommand('notify-send', ['-a', 'Ponte', '-u', 'normal', 'Ponte', text], { env, timeout: 3000 }).catch(() => {});
  }

  // Where a remote-desktop session goes: null is this node. The mesh answers
  // { url, ca, token } for /api/rd?node=<paired peer>, and rd.mjs splices.
  const routeRd = options.routeRd || (async (hello, req, principal) => {
    const query = new URL(req.url, 'http://localhost').searchParams;
    let node = query.get('node');
    if (node && node !== mesh.id && !/^[a-f0-9]{16}$/.test(node)) {
      if (principal.kind !== 'owner') throw new ApiError(403, 'MESH_CHAIN_DENIED');
      node = await devices.node(node);
    }
    if (!node || node === mesh.id) return null;
    if (principal.kind !== 'owner') throw new ApiError(403, 'MESH_CHAIN_DENIED');
    const peer = mesh.connection(node);
    query.delete('node');
    const rest = query.toString();
    return {
      url: `wss://${peer.host}:${peer.port}/api/rd${rest ? `?${rest}` : ''}`, ca: peer.ca, token: peer.token,
      failure: error => peerFailure(error, peer.name).code,
      revoked: () => mesh.forget(node),
    };
  });

  // What a Windows machine answers: the screen, the pointer and the keyboard.
  // Everything else is refused with a code the phone already knows.
  async function serveWindows(req, res, target, pathname, query) {
    if (pathname === '/api/state' && req.method === 'GET') {
      json(res, 200, await limits.only(`win-state:${target.host}`, 2, () => windows.state(target, { version: uiVersion, mesh: mesh.active() ? { ...mesh.view(), target: `ssh:${target.host}` } : null }))); return;
    }
    if (pathname === '/api/stream' && req.method === 'GET') { await liveFor(target).stream(req, res, query); return; }
    if (pathname === '/api/screenshot' && req.method === 'GET') {
      const bytes = await limits.only(`win-shot:${target.host}`, 1, () => windows.screenshot(target, query.get('monitor') ?? undefined, query.has('scale') ? Number(query.get('scale')) : undefined));
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'no-store' }); res.end(bytes); return;
    }
    if ((pathname === '/api/action' || pathname === '/api/power') && req.method === 'POST') {
      if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
      const body = await readBody(req, 24 * 1024);
      let value; try { value = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
      json(res, 200, await limits.action(() => windows.action(target, value))); return;
    }
    if (pathname === '/api/textinput' && req.method === 'GET') { json(res, 200, { available: false, focused: null, context: null }); return; }
    if (pathname === '/api/terminals' && req.method === 'GET') { json(res, 200, { available: false, sessions: [] }); return; }
    if (pathname === '/api/agents' && req.method === 'GET') { json(res, 200, { items: [], counts: {}, scannedAt: Date.now() }); return; }
    if (pathname === '/api/audio' && req.method === 'GET') { json(res, 200, { recordings: [] }); return; }
    throw new ApiError(409, 'DEVICE_NOT_PONTE', { name: target.label });
  }

  async function serveFile(res, file, mime) {
    const metadata = await lstat(file);
    if (!metadata.isFile()) throw new ApiError(404, 'FILE_NOT_FOUND');
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': metadata.size, 'Cache-Control': 'no-store' });
    await pipeline(createReadStream(file), res);
  }

  const staticCache = new Map();
  async function compressStaticEntry(key, body, extension) {
    const entry = {
      key,
      body,
      encoded: {},
      etag: `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`,
    };
    if (compressible.has(extension) && entry.body.length >= 1024) {
      const [gzipped, brotli] = await Promise.all([
        gzipAsync(entry.body, { level: 9 }),
        brotliAsync(entry.body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: entry.body.length } }),
      ]);
      if (gzipped.length < entry.body.length) entry.encoded.gzip = gzipped;
      if (brotli.length < entry.body.length) entry.encoded.br = brotli;
    }
    return entry;
  }

  async function staticEntry(file, extension) {
    const info = await lstat(file);
    if (!info.isFile()) throw new ApiError(404, 'FILE_NOT_FOUND');
    const cached = staticCache.get(file);
    if (cached && cached.key === `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`) return cached;
    if (info.size > MAX_CACHED_STATIC) return null;
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    let key;
    let body;
    try {
      const opened = await handle.stat();
      body = await handle.readFile();
      key = `${opened.ino}:${opened.size}:${opened.mtimeMs}:${opened.ctimeMs}`;
    } finally { await handle.close(); }
    const entry = await compressStaticEntry(key, body, extension);
    staticCache.set(file, entry);
    return entry;
  }

  async function appBundleEntry(publicActual, appFile) {
    let hasModulesDir = false;
    try {
      const dirInfo = await lstat(path.join(publicDir, 'app'));
      hasModulesDir = dirInfo.isDirectory();
    } catch {}
    if (!hasModulesDir) return staticEntry(appFile, '.js');

    const files = [];
    for (const modPath of APP_BUNDLE_MODULES) {
      let actual;
      try { actual = await realpath(path.join(publicDir, modPath.slice(1))); } catch { throw new ApiError(404, 'FILE_NOT_FOUND'); }
      if (!inside(publicActual, actual)) throw new ApiError(404, 'FILE_NOT_FOUND');
      files.push(actual);
    }
    files.push(appFile);

    const stats = await Promise.all(files.map(async file => {
      const info = await lstat(file);
      if (!info.isFile()) throw new ApiError(404, 'FILE_NOT_FOUND');
      return `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
    }));
    const cacheId = `bundle:${appFile}`;
    const compositeKey = stats.join('|');
    const cached = staticCache.get(cacheId);
    if (cached && cached.key === compositeKey) return cached;

    const openedKeys = [];
    const chunks = [];
    let totalSize = 0;
    for (let i = 0; i < files.length; i++) {
      const handle = await open(files[i], constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const opened = await handle.stat();
        if (!opened.isFile()) throw new ApiError(404, 'FILE_NOT_FOUND');
        totalSize += opened.size;
        if (totalSize > MAX_CACHED_STATIC) return null;
        openedKeys.push(`${opened.ino}:${opened.size}:${opened.mtimeMs}:${opened.ctimeMs}`);
        if (i > 0) chunks.push(Buffer.from('\n'));
        chunks.push(await handle.readFile());
      } finally { await handle.close(); }
    }
    const entry = await compressStaticEntry(openedKeys.join('|'), Buffer.concat(chunks), '.js');
    staticCache.set(cacheId, entry);
    return entry;
  }

  async function staticFile(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'METHOD_NOT_ALLOWED');
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!relative || relative.includes('\\') || relative.split('/').some(segment => !segment || segment.startsWith('.')) || !Object.hasOwn(staticTypes, path.extname(relative))) throw new ApiError(404, 'FILE_NOT_FOUND');
    let actual;
    try { actual = await realpath(path.join(publicDir, relative)); } catch { throw new ApiError(404, 'FILE_NOT_FOUND'); }
    const publicActual = await realpath(publicDir);
    if (!inside(publicActual, actual)) throw new ApiError(404, 'FILE_NOT_FOUND');
    const extension = path.extname(relative);
    const entry = relative === 'app.js'
      ? await appBundleEntry(publicActual, actual)
      : await staticEntry(actual, extension);
    if (!entry) {
      if (req.method === 'HEAD') { res.writeHead(200, { 'Content-Type': staticTypes[extension], 'Content-Length': (await lstat(actual)).size, 'Cache-Control': 'no-store' }); res.end(); return; }
      await serveFile(res, actual, staticTypes[extension]); return;
    }
    const headers = { 'Content-Type': staticTypes[extension], 'Cache-Control': 'no-cache', ETag: entry.etag, Vary: 'Accept-Encoding, Accept-Language' };
    if (etagMatches(req.headers['if-none-match'], entry.etag)) { res.writeHead(304, headers); res.end(); return; }
    const encoding = acceptedEncoding(req.headers['accept-encoding']);
    const body = (encoding && entry.encoded[encoding]) || entry.body;
    if (body !== entry.body) headers['Content-Encoding'] = encoding;
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  const handleRequest = async (req, res) => {
    const locale = requestLocale(req);
    let finishRequest;
    const pending = new Promise(resolve => { finishRequest = resolve; });
    activeRequests.add(pending);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Language', locale);
    res.setHeader('Vary', 'Accept-Language');
    try {
      if (shuttingDown) throw new ApiError(503, 'SERVER_RESTARTING');
      guard(req); limits.request();
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw new ApiError(400, 'INVALID_URL');
      const rawPath = req.url.split('?', 1)[0];
      let pathname;
      try { pathname = decodeURIComponent(rawPath); } catch { throw new ApiError(400, 'INVALID_URL'); }
      if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').some(part => part === '.' || part === '..')) throw new ApiError(404, 'FILE_NOT_FOUND');
      const query = new URL(req.url, 'http://localhost').searchParams;
      // Pairing links may be opened from a different site. Public navigation
      // is allowed; cross-site requests to the private API are still rejected.
      if (pathname.startsWith('/api/') && req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, 'CROSS_SITE_NOT_ALLOWED');
      const serveLogin = req.ponteNative ? undefined : req.headers['tailscale-user-login'];
      if (pathname === '/api/health' && req.method === 'GET') { json(res, 200, { name: 'Ponte', requiresPairing: true, version: uiVersion, autoPair: (!!req.ponteNative || !!serveLogin) && tailnetIdentity.available, rd: (await rd.capabilities()).rd }); return; }
      if (pathname === '/api/pair' && req.method === 'GET') {
        // Over the tailnet TLS listener, only for a device the daemon says
        // belongs to this PC's owner (the loopback proxy preserves the phone's
        // tailnet source address). Over the loopback listener, only for a
        // browser that Tailscale Serve vouched for as the same owner.
        const allowed = req.ponteNative
          ? await tailnetIdentity.authorize(req.socket?.remoteAddress)
          : !!serveLogin && !!await tailnetIdentity.authorizeServe?.({ remoteAddress: req.socket?.remoteAddress, remotePort: req.socket?.remotePort, localPort: req.socket?.localPort, login: serveLogin });
        if (!allowed) throw pairingRejection();
        json(res, 200, { token: initialized.token }); return;
      }
      // Mesh pairing between nodes: hello is public; a request needs a device
      // of this node's owner; its outcome needs the secret that made it.
      if (pathname === '/api/mesh/hello' && req.method === 'GET') { json(res, 200, mesh.hello()); return; }
      if (pathname === '/api/mesh/requests' && req.method === 'POST') {
        if (!req.ponteNative) throw new ApiError(403, 'MESH_NOT_OWNER');
        const value = await limits.only('body', 8, () => readJson(req, 4096));
        json(res, 200, await mesh.createRequest(req.socket?.remoteAddress, value)); return;
      }
      const meshRequest = pathname.match(/^\/api\/mesh\/requests\/([a-f0-9]{16})$/);
      if (meshRequest && req.method === 'GET') {
        if (!req.ponteNative) throw new ApiError(404, 'MESH_REQUEST_NOT_FOUND');
        json(res, 200, mesh.requestStatus(req.socket?.remoteAddress, meshRequest[1], bearer(req))); return;
      }
      if (!pathname.startsWith('/api/')) { await staticFile(req, res, pathname); return; }
      const caller = authenticate(bearer(req), req);
      if (!caller) throw new ApiError(401, 'PAIRING_REQUIRED');
      req.ponteCaller = caller;
      // ?node=<id> relays to a paired node. Only the owner of this node may
      // relay, and a paired node never manages pairings here (no chains).
      const nodes = query.getAll('node');
      if (nodes.length > 1) throw new ApiError(400, 'REPEATED_PARAMETER');
      // The pairings and the device list are always the home node's own.
      const meshRoute = pathname === '/api/mesh' || pathname.startsWith('/api/mesh/') || pathname === '/api/devices';
      if (caller.kind === 'peer' && nodes.length) throw new ApiError(403, 'MESH_CHAIN_DENIED');
      if (caller.kind === 'peer' && meshRoute) throw new ApiError(403, 'MESH_OWNER_ONLY');
      // A device name or any of its ids (ADR 0002) becomes the mesh id here;
      // a 16-hex id goes on untouched, as it always did.
      const windowsTarget = nodes[0] && !meshRoute ? windows.byNode(nodes[0]) : null;
      if (windowsTarget) {
        if (caller.kind !== 'owner') throw new ApiError(403, 'MESH_OWNER_ONLY');
        await serveWindows(req, res, windowsTarget, pathname, query); return;
      }
      if (nodes[0] && nodes[0] !== mesh.id && !/^[a-f0-9]{16}$/.test(nodes[0])) {
        const resolved = await devices.node(nodes[0]);
        if (!resolved && pathname.startsWith('/api/terminals')) throw new ApiError(503, 'MISSION_DESTINATION_UNAVAILABLE');
        nodes[0] = resolved || mesh.id;
      }
      if (nodes[0] && nodes[0] !== mesh.id) {
        if (meshRoute) throw new ApiError(400, 'MESH_INVALID_REQUEST');
        const url = new URL(req.url, 'http://localhost');
        url.searchParams.delete('node');
        await mesh.relay(req, res, nodes[0], url.pathname + url.search, { transform: pathname === '/api/state' && req.method === 'GET' ? relayedState : undefined });
        return;
      }
      if (pathname === '/api/vitrine' && req.method === 'GET') {
        json(res, 200, getVitrine({ env, locale })); return;
      }
      if (pathname === '/api/ai/suggest-command' && req.method === 'POST') {
        await limits.only('ai-suggest', 2, async () => {
          const value = await limits.only('body', 8, () => readJson(req, 4096));
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'AI_INVALID_INTENT');
          const result = await aiSuggest.suggest({
            intent: value.intent,
            lang: typeof value.lang === 'string' && value.lang.trim() ? value.lang : locale,
            os: value.os,
            shell: value.shell,
          });
          json(res, result.ok ? 200 : (result.status || 503), result);
        }); return;
      }
      if (pathname === '/api/state' && req.method === 'GET') {
        const state = await limits.only('state', 2, () => desktop.getState({ locale }));
        if (state?.capabilities) state.capabilities = { ...state.capabilities, stt: await transcriber.available(), rd: (await rd.capabilities()).rd };
        if (state && typeof state === 'object') state.version = uiVersion;
        if (state && typeof state === 'object' && caller.kind === 'owner' && mesh.active()) state.mesh = mesh.view();
        json(res, 200, state); return;
      }
      // The fleet: machines, SSH routes, agent sessions everywhere, and
      // handoffs that continue a session on another machine. A paired node
      // may only resume a session here (the handoff's last step); everything
      // else is the owner's.
      if (pathname === '/api/fleet/resume' && req.method === 'POST') {
        const value = await limits.only('body', 8, () => readJson(req, 4096));
        json(res, 201, await limits.only('fleet-resume', 2, () => fleet.resume(value))); return;
      }
      if (pathname === '/api/fleet' || pathname.startsWith('/api/fleet/')) {
        if (caller.kind !== 'owner') throw new ApiError(403, 'MESH_OWNER_ONLY');
        await fleetRoute(req, res, pathname, query); return;
      }
      if (pathname === '/api/mesh' && req.method === 'GET') { json(res, 200, await mesh.list()); return; }
      // Every device this node reaches, one model for every surface (ADR 0002).
      if (pathname === '/api/devices' && req.method === 'GET') {
        const flag = name => ['1', 'true'].includes(query.get(name));
        json(res, 200, await limits.only('devices', 2, () => devices.list({ fresh: flag('fresh'), deep: flag('deep'), discover: flag('discover') }))); return;
      }
      const meshAdmin = pathname.match(/^\/api\/mesh\/(pair|approve|deny|revoke)$/);
      if (meshAdmin && req.method === 'POST') {
        const value = await limits.only('body', 8, () => readJson(req, 4096));
        json(res, 200, await mesh.action({ ...(value && typeof value === 'object' ? value : {}), type: `mesh.${meshAdmin[1]}` })); return;
      }
      // Dictation audio is transcribed on the PC and discarded; only the text is
      // typed, into a terminal session (optionally followed by Enter) or returned.
      if (pathname === '/api/dictate' && req.method === 'POST') {
        const result = await limits.only('stt', 1, async () => transcriber.transcribe(await readBody(req, MAX_DICTATION_BYTES, 60000), req.headers['content-type']));
        json(res, 200, { ok: true, text: result.text, provider: result.provider }); return;
      }
      const dictateRoute = pathname.match(/^\/api\/terminals\/([^/]+)\/dictate$/);
      if (dictateRoute && req.method === 'POST') {
        await limits.only('stt', 1, async () => {
          const body = await readBody(req, MAX_DICTATION_BYTES, 60000);
          const result = await transcriber.transcribe(body, req.headers['content-type']);
          const enter = query.get('enter') !== '0';
          await terminals.input(dictateRoute[1], { text: result.text });
          if (enter) await terminals.input(dictateRoute[1], { key: 'Enter' });
          json(res, 200, { ok: true, text: result.text, entered: enter, provider: result.provider });
        }); return;
      }
      if (pathname === '/api/action' && req.method === 'POST') {
        if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
        await limits.only('body', 8, async () => {
          const body = await readBody(req, 24 * 1024);
          let value; try { value = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
          // Pairing actions for the phone, whose proxy reaches no /api/mesh route.
          // Fleet actions too: the phone's proxy has no /api/fleet route.
          if (typeof value?.type === 'string' && value.type.startsWith('fleet.')) {
            if (caller.kind !== 'owner') throw new ApiError(403, 'MESH_OWNER_ONLY');
            json(res, value.type === 'fleet.handoff' ? 202 : 200, await fleetCall(value.type, value)); return;
          }
          if (value?.type === 'devices.list') {
            if (caller.kind !== 'owner') throw new ApiError(403, 'MESH_OWNER_ONLY');
            json(res, 200, await limits.only('devices', 2, () => devices.list({ fresh: value.fresh === true, deep: value.deep === true, discover: value.discover === true }))); return;
          }
          if (typeof value?.type === 'string' && value.type.startsWith('mesh.')) {
            if (caller.kind !== 'owner') throw new ApiError(403, 'MESH_OWNER_ONLY');
            json(res, 200, await mesh.action(value)); return;
          }
          json(res, 200, await limits.action(() => desktop.action(value)));
        }); return;
      }
      if (pathname === '/api/textinput' && req.method === 'GET') {
        json(res, 200, await limits.only('textinput', 2, () => desktop.textInputFocused())); return;
      }
      if (pathname === '/api/power' && req.method === 'GET') {
        const state = await limits.only('state', 2, () => desktop.getState({ locale }));
        json(res, 200, { monitors: state.monitors, wakeOnLan: state.wakeOnLan, power: state.power }); return;
      }
      if (pathname === '/api/power' && req.method === 'POST') {
        if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
        await limits.only('body', 8, async () => {
          const body = await readBody(req, 24 * 1024);
          let value; try { value = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
          json(res, 200, await limits.action(() => desktop.action(value)));
        }); return;
      }
      if (pathname === '/api/terminals' && req.method === 'GET') { json(res, 200, query.has('catalog') ? await limits.only('mission-catalog', 2, () => terminals.missionCatalog(query.get('machine') || 'self')) : query.has('projects') ? await terminals.projects() : await terminals.list()); return; }
      const terminalRoute = pathname.match(/^\/api\/terminals\/([^/]+)(?:\/(input|resize|open))?$/);
      if (req.method === 'POST' && (pathname === '/api/terminals' || terminalRoute?.[2])) {
        if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
        await limits.only('body', 8, async () => {
          // Typed input may carry up to 16000 characters of several lines.
          const body = await readBody(req, terminalRoute?.[2] === 'input' ? 72 * 1024 : 24 * 1024);
          let value; try { value = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
          const result = !terminalRoute ? await terminals.create(value) : terminalRoute[2] === 'open' ? await terminals.open(terminalRoute[1], value) : await terminals[terminalRoute[2]](terminalRoute[1], value);
          json(res, terminalRoute ? 200 : 201, result);
        }); return;
      }
      if (terminalRoute && !terminalRoute[2] && req.method === 'GET') { await compressedJson(req, res, 200, await terminals.read(terminalRoute[1], { since: query.get('since') || undefined, format: query.get('format') || undefined })); return; }
      if (terminalRoute && !terminalRoute[2] && req.method === 'DELETE') { json(res, 200, await terminals.remove(terminalRoute[1])); return; }
      // Agents and terminals running on the PC: read-only listing and
      // transcript; a reply types into that agent's own session or window.
      if (pathname === '/api/agents' && req.method === 'GET') { json(res, 200, await limits.only('agents', 2, () => agents.list())); return; }
      // The Android alert service's long-poll: at most `wait` seconds, then an
      // empty answer. It reveals nothing /api/agents does not already show.
      if (pathname === '/api/agents/events' && req.method === 'GET') {
        for (const key of ['after', 'wait']) if (query.getAll(key).length > 1) throw new ApiError(400, 'REPEATED_PARAMETER');
        const after = /^\d{1,15}$/.test(query.get('after') || '') ? Number(query.get('after')) : null;
        const wait = /^\d{1,3}$/.test(query.get('wait') || '') ? Number(query.get('wait')) : 0;
        const gone = new AbortController();
        const hangUp = () => gone.abort();
        res.once('close', hangUp);
        try {
          const result = await agentEvents.wait({ after, wait, signal: gone.signal });
          if (!res.destroyed && !res.writableEnded) json(res, 200, result);
        } finally { res.off('close', hangUp); }
        return;
      }
      const agentRoute = pathname.match(/^\/api\/agents\/([^/]+)\/(transcript|reply)$/);
      if (agentRoute?.[2] === 'transcript' && req.method === 'GET') {
        for (const key of ['since','wait']) if (query.getAll(key).length > 1) throw new ApiError(400,'REPEATED_PARAMETER');
        const since = query.get('since');
        if (since !== null && !/^[a-f0-9]{32}$/.test(since)) throw new ApiError(400,'INVALID_AGENT_QUERY');
        if (query.has('wait') && !/^\d{1,2}$/.test(query.get('wait'))) throw new ApiError(400,'INVALID_AGENT_QUERY');
        const wait = Math.min(10,Number(query.get('wait')) || 0);
        const gone = new AbortController();
        const hangUp = () => gone.abort();
        res.once('close',hangUp);
        try {
          const result = await transcriptEvents.wait(agentRoute[1],{since,wait,signal:gone.signal});
          if (!res.destroyed && !res.writableEnded) await compressedJson(req,res,200,result);
        } finally { res.off('close',hangUp); }
        return;
      }
      if (agentRoute?.[2] === 'reply' && req.method === 'POST') {
        if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
        await limits.only('body', 8, async () => {
          const body = await readBody(req, 24 * 1024);
          let value; try { value = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
          // The answer itself moves the agent; that is not news for the phone.
          agentEvents.replied(agentRoute[1]);
          try { json(res, 200, await limits.action(() => agents.reply(agentRoute[1], value, { desktop, terminals }))); }
          finally { agentEvents.replied(agentRoute[1]); }
        }); return;
      }
      if (pathname === '/api/screenshot' && req.method === 'GET') {
        if (query.getAll('scale').length > 1) throw new ApiError(400, 'REPEATED_PARAMETER');
        const bytes = await limits.only('screenshot', 1, () => desktop.screenshot(query.get('monitor') ?? undefined, query.has('scale') ? Number(query.get('scale')) : undefined));
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length, 'Cache-Control': 'no-store' }); res.end(bytes); return;
      }
      if (pathname === '/api/stream' && req.method === 'GET') {
        await live.stream(req, res, query); return;
      }
      if (pathname === '/api/audio' && req.method === 'GET') { json(res, 200, await limits.only('audio-list', 2, () => audio.list())); return; }
      if (pathname === '/api/audio' && req.method === 'POST') {
        const result = await limits.only('audio-write', 1, async () => audio.upload(await readBody(req, MAX_AUDIO_BYTES, 60000), req.headers['content-type']));
        json(res, 201, result); return;
      }
      if (pathname === '/api/audio/stop' && req.method === 'POST') { json(res, 200, await limits.only('play', 1, () => audio.stop())); return; }
      const audioRoute = pathname.match(/^\/api\/audio\/([^/]+)(\/play)?$/);
      if (audioRoute && audioRoute[2] && req.method === 'POST') { json(res, 200, await limits.only('play', 1, () => audio.play(audioRoute[1]))); return; }
      if (audioRoute && !audioRoute[2] && req.method === 'GET') {
        await limits.only('download', 3, async () => {
          const { file, recording } = await audio.get(audioRoute[1]);
          res.setHeader('Content-Disposition', `inline; filename="audio-${recording.id}"`);
          await serveFile(res, file, recording.mime);
        }); return;
      }
      // Phone → PC images: stored privately, then copied or pasted only on request.
      if (pathname === '/api/images' && req.method === 'GET') { json(res, 200, await limits.only('image-list', 2, () => images.list())); return; }
      if (pathname === '/api/images' && req.method === 'POST') {
        const result = await limits.only('image-write', 1, async () => images.upload(await readBody(req, MAX_IMAGE_BYTES, 60000), req.headers['content-type']));
        json(res, 201, result); return;
      }
      const imageRoute = pathname.match(/^\/api\/images\/([^/]+)(?:\/(copy|paste))?$/);
      if (imageRoute && !imageRoute[2] && req.method === 'GET') {
        await limits.only('download', 3, async () => {
          const { file, image } = await images.get(imageRoute[1]);
          await serveFile(res, file, image.mime);
        }); return;
      }
      if (imageRoute && !imageRoute[2] && req.method === 'DELETE') { json(res, 200, await limits.only('image-write', 1, () => images.remove(imageRoute[1]))); return; }
      if (imageRoute && imageRoute[2] === 'copy' && req.method === 'POST') { json(res, 200, await limits.only('clipboard', 1, () => images.copy(imageRoute[1]))); return; }
      if (imageRoute && imageRoute[2] === 'paste' && req.method === 'POST') {
        if (String(req.headers['content-type']).split(';', 1)[0].trim() !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED');
        await limits.only('body', 8, async () => {
          const body = await readBody(req, 1024);
          let value; try { value = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'INVALID_JSON'); }
          json(res, 200, await images.paste(imageRoute[1], value));
        }); return;
      }
      throw new ApiError(404, 'ROUTE_NOT_FOUND');
    } catch (error) {
      if (res.headersSent || res.destroyed) { res.destroy(); return; }
      if (error?.close) res.setHeader('Connection', 'close');
      const status = error instanceof ApiError ? error.status : 500;
      const errorCode = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
      const errorParameters = error instanceof ApiError ? publicErrorParameters(errorCode, error.parameters) : {};
      json(res, status, { errorCode, errorParameters, error: message(errorCode, locale, errorParameters) });
    } finally {
      activeRequests.delete(pending); finishRequest();
    }
  };
  // /api/rd is the only WebSocket: same Host/Origin guard and rate limit as
  // the rest of the API; the token comes in the first message (see rd.mjs).
  const handleUpgrade = (req, socket, head) => {
    let pathname;
    try {
      if (shuttingDown) throw new ApiError(503, 'SERVER_RESTARTING');
      guard(req); limits.request();
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw new ApiError(400, 'INVALID_URL');
      pathname = req.url.split('?', 1)[0];
      if (req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, 'CROSS_SITE_NOT_ALLOWED');
      if (pathname !== '/api/rd') throw new ApiError(404, 'ROUTE_NOT_FOUND');
      if (new URL(req.url, 'http://localhost').searchParams.getAll('node').length > 1) throw new ApiError(400, 'REPEATED_PARAMETER');
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 400;
      rejectUpgrade(socket, status, status === 403 ? 'Forbidden' : status === 404 ? 'Not Found' : status === 429 ? 'Too Many Requests' : status === 503 ? 'Service Unavailable' : 'Bad Request');
      return;
    }
    const ws = acceptUpgrade(req, socket, head);
    if (ws) rd.accept(ws, req, { authorize: authorizeRd, route: routeRd });
  };
  const server = http.createServer(handleRequest);
  server.on('upgrade', handleUpgrade);
  // The Android app trusts this PC's dedicated certificate. No public CA,
  // certificate-warning exception or tailnet account login is needed here.
  const nativeServer = nativeTls ? https.createServer({ ...nativeTls, minVersion: 'TLSv1.2', handshakeTimeout: 5000 }, (req, res) => { req.ponteNative = true; handleRequest(req, res); }) : null;
  nativeServer?.on('upgrade', (req, socket, head) => { req.ponteNative = true; handleUpgrade(req, socket, head); });
  const servers = [server, nativeServer].filter(Boolean);
  const sockets = new Set();
  for (const listener of servers) {
    listener.headersTimeout = 12000;
    listener.requestTimeout = 75000;
    listener.keepAliveTimeout = 5000;
    listener.maxHeadersCount = 40;
    listener.maxRequestsPerSocket = 1000;
    listener.maxConnections = 64;
    listener.on('connection', socket => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
    });
  }
  async function close() {
    if (closingPromise) return closingPromise;
    shuttingDown = true;
    limits.stop();
    agentEvents.close?.();
    transcriptEvents.close();
    live.close();
    const rdClosed = rd.close();
    const terminalsClosed = Promise.resolve(terminals.close?.());
    closingPromise = (async () => {
      const closed = Promise.all(servers.map(listener => new Promise(resolve => listener.close(() => resolve()))));
      // Abort unfinished bodies/downloads; their handlers still join the drain.
      // An action already executing finishes before the final release, while
      // queued actions are canceled by limits.stop().
      for (const listener of servers) listener.closeAllConnections();
      // Also terminate connections that have not finished a TLS handshake.
      for (const socket of sockets) socket.destroy();
      await Promise.allSettled([...activeRequests]);
      await limits.drain();
      await terminalsClosed;
      await rdClosed;
      await Promise.resolve(desktop.close?.()).catch(() => {});
      await audio.close?.();
      await mesh.close?.();
      windows.close();
      for (const item of windowsLive.values()) item.close();
      await closed;
    })();
    return closingPromise;
  }
  return { server, nativeServer, close, dataDir: initialized.dataDir, mesh, devices, authenticate, rd };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const settings = await loadSettings();
  const app = await createApp({ settings });
  const { port, host } = settings.http;
  app.server.listen(port, host, () => console.log(`Ponte listening on ${host}:${port}`));
  let closing = false;
  let nativeRetry;
  if (app.nativeServer) {
    const nativeHost = settings.nativeTls.host;
    if (!isTailscaleIpv4Bind(nativeHost)) {
      throw new Error('The native listener must bind an explicit Tailscale IPv4 address.');
    }
    const nativePort = settings.nativeTls.port;
    if (!Number.isInteger(nativePort) || nativePort < 1 || nativePort > 65535) throw new Error('Invalid native TLS port.');
    const listenNative = () => {
      if (!closing && !app.nativeServer.listening) app.nativeServer.listen(nativePort, nativeHost);
    };
    app.nativeServer.on('listening', () => console.log(`Ponte Android TLS listening on ${nativeHost}:${nativePort}`));
    app.nativeServer.on('error', error => {
      if (!['EADDRNOTAVAIL', 'EADDRINUSE'].includes(error.code)) throw error;
      console.error(`Ponte Android listener waiting: ${error.code}`);
      clearTimeout(nativeRetry);
      if (!closing) { nativeRetry = setTimeout(listenNative, 5000); nativeRetry.unref(); }
    });
    listenNative();
  }
  const shutdown = async () => {
    if (closing) return; closing = true;
    clearTimeout(nativeRetry);
    const force = setTimeout(() => process.exit(1), 15000); force.unref();
    await app.close(); clearTimeout(force); process.exit(0);
  };
  process.once('SIGTERM', shutdown); process.once('SIGINT', shutdown);
}
