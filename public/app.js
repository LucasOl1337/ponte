'use strict';
(function (root) {
  const monitors = state => (state?.monitors || []).filter(m => !m.disabled).slice().sort((a, b) => (a.x || 0) - (b.x || 0) || (a.y || 0) - (b.y || 0) || a.name.localeCompare(b.name));
  const workspaces = (state, name) => (state?.workspaces || []).filter(ws => !!name && ws.monitor === name && Number.isInteger(ws.id) && ws.id > 0).sort((a, b) => a.id - b.id);
  function windows(state, name) {
    const monitor = monitors(state).find(m => m.name === name);
    if (!monitor) return [];
    const ids = new Set(workspaces(state, name).map(ws => ws.id));
    return (state?.windows || []).filter(w => w.monitor === monitor.id || (w.monitor == null && ids.has(w.workspace?.id)));
  }
  function label(state, name) {
    const list = monitors(state), index = list.findIndex(m => m.name === name), monitor = list[index];
    if (!monitor) return 'Nenhum monitor';
    const position = list.length === 3 ? ['Esquerda', 'Centro', 'Direita'][index] : list.length === 2 ? ['Esquerda', 'Direita'][index] : `Monitor ${index + 1}`;
    return `${monitor.label || position} · ${name}`;
  }
  root.PonteScreenContext = { monitors, workspaces, windows, label };
})(typeof window !== 'undefined' ? window : globalThis);
const i18n = window.PonteI18n;
const t = i18n.t;
const h = i18n.html;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const icon = name => `<svg aria-hidden="true"><use href="#i-${/^[a-z0-9-]+$/i.test(String(name ?? '')) ? name : ''}"/></svg>`;
const escaped = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const storageKey = 'ponte-pair-token';
// Kept equal to package.json. When the PC reports a different version the page
// reloads once, so a phone left open never runs stale code after an update.
const UI_VERSION = '0.1.0-alpha.56';
let token = '';
let state = null;
let connected = false;
let polling = false;
let currentPage = 'tela';
let liveWanted = true;
let nativePaused = false;
const savedPreference = (key, fallback = '') => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const savePreference = (key,value) => { try { localStorage.setItem(key,value); } catch {} };


let remoteInputGeneration = 0;
let viewportBaseline = {width:0,height:0};
let chosenWorkspace = 'all';
let windowSignature = '';
let workspaceSignature = '';
let screenWorkspaceSignature = '';
let monitorSignature = '';
let audioSignature = '';
let audioLoaded = false;
let audioLoading = false;
let toastTimer;
let screenshotURL;
let deferredInstall;
let volumeEditing = false;
const busyControls = new Set();

try { token = localStorage.getItem(storageKey) || ''; } catch {}
if (location.hash.startsWith('#pair=')) {
  try { token = decodeURIComponent(location.hash.slice(6)); } catch { token = ''; }
  history.replaceState(null, '', location.pathname + location.search);
  if (token) { try { localStorage.setItem(storageKey, token); } catch {} }
}

// A message stays as long as it takes to read: 2.5 s plus 55 ms a character,
// at most 9 s (an error gets half again). Long ones are cut to two lines by
// the stylesheet, so the timer never needs to wait for a paragraph.
function screenMessageMs(message, error = false) {
  const length = String(message || '').length;
  const base = Math.min(9000, 2500 + 55 * length);
  return Math.round(error ? Math.min(13500, base * 1.5) : base);
}
function toast(message, error = false) {
  const element = $('#toast');
  clearTimeout(toastTimer);
  i18n.write(element,message);
  element.classList.toggle('error', error);
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, screenMessageMs(element.textContent, error));
}

// The device being controlled: empty is the node serving this page. Any other
// id makes every /api call carry node=<id>, which that node relays over its
// pinned link. This is the one place the choice is applied; `home` keeps a
// call (the mesh actions) on the serving node.
let targetNode = '';
let meshInfo = null;
function apiUrl(path, home = false) {
  if (!targetNode || home) return `/api${path}`;
  return `/api${path}${path.includes('?') ? '&' : '?'}node=${encodeURIComponent(targetNode)}`;
}
const monitorKey = () => targetNode ? `ponte-monitor:${targetNode}` : 'ponte-monitor';

async function api(path, options = {}) {
  const {responseJson,...fetchOptions} = options;
  const controller = new AbortController();
  const callerAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort',callerAbort,{once:true});
  }
  const timeout = setTimeout(() => controller.abort(), options.timeout || 15000);
  const requestToken = token;
  const headers = {'Accept-Language':i18n.locale,Authorization: `Bearer ${requestToken}`, ...options.headers};
  try {
    const response = await fetch(apiUrl(path, options.home), { ...fetchOptions, headers, signal: controller.signal, cache: 'no-store' });
    if (!response.ok) {
      let message = t("Não foi possível concluir a ação.");
      let details;
      try { details = await response.json(); message = details.error || message; } catch {}
      if (response.status === 401 && token === requestToken) {
        // The token rotated on the PC. No password to re-enter: drop it and let
        // the tailnet hand us a fresh one.
        connected = false;
        token = '';
        try { localStorage.removeItem(storageKey); } catch {}
        showPairing(); connectOverTailscale();
      }
      throw Object.assign(new Error(message),{status:response.status,errorCode:details?.errorCode,errorParameters:details?.errorParameters});
    }
    // Transcript reads keep their cancellation and timeout through the body,
    // not only until response headers arrive.
    return responseJson ? await response.json() : response;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(t("O PC demorou para responder. Tente novamente."));
    if (error instanceof TypeError) throw new Error(t("Sem resposta do PC. Confira o Tailscale e a conexão."));
    throw error;
  } finally { clearTimeout(timeout); options.signal?.removeEventListener('abort',callerAbort); }
}

// The parsed answer of an action, or false when it failed (already toasted).
async function actionResult(type, payload = {}, feedback = '') {
  if (!connected) { toast(t("Reconecte ao PC para usar este controle."), true); return false; }
  try {
    const response = await api('/action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({type,...payload}) });
    if (feedback) toast(feedback);
    if (!type.startsWith('mouse.')) setTimeout(pollState, 180);
    try { const body = await response.json(); return body && typeof body === 'object' ? body : {}; } catch { return {}; }
  } catch (error) { toast(error, true); return false; }
}
async function action(type, payload = {}, feedback = '') { return !!await actionResult(type, payload, feedback); }

// Sleep, wake and light changes run one OpenRGB call per device group on the PC
// (~20 s). The PC answers within ~11 s; a longer job comes back as pending and
// its outcome arrives with the state poll as lights.last for the same job.
let pendingLights = null;
function lightsOutcome(devices, feedback) {
  const absent = devices.filter(item => item.status === 'absent').map(item => item.device);
  return absent.length ? `${feedback} ${t('Não encontrado (desligado?): {devices}.',{devices:absent.join(', ')})}` : feedback;
}
function settleLights(last) {
  if (!pendingLights || !last || last.job !== pendingLights.job) return;
  const { feedback } = pendingLights;
  pendingLights = null;
  const devices = Array.isArray(last.devices) ? last.devices : [];
  const failed = devices.filter(item => item.status === 'failed').map(item => item.device);
  if (last.ok) toast(lightsOutcome(devices, feedback));
  else toast(t('Estas luzes não responderam: {devices}.',{devices:failed.join(', ') || 'RGB'}), true);
}
async function lightsAction(type, payload = {}, feedback = '') {
  if (!connected) { toast(t("Reconecte ao PC para usar este controle."), true); return false; }
  try {
    const response = await api('/action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({type,...payload}) });
    let result = null;
    try { result = await response.json(); } catch {}
    const lights = result && result.lights;
    if (lights && lights.pending) {
      pendingLights = { job: lights.job, feedback };
      toast(t("As luzes ainda estão mudando no PC. O resultado aparece aqui."));
    } else toast(lightsOutcome(lights && Array.isArray(lights.devices) ? lights.devices : [], feedback));
    setTimeout(pollState, 180);
    return true;
  } catch (error) { toast(error, true); setTimeout(pollState, 180); return false; }
}

// ------------------------------------------------------------------- devices
// "Seus aparelhos" (ADR 0002, slice 4). The home node composes one list of

// A device already on the owner's tailnet is handed the key by the PC, so it
// never sees the pairing screen. The typed key stays as the fallback.
async function autoPair() {
  try {
    const response = await fetch('/api/pair', { headers: { 'Accept-Language': i18n.locale }, cache: 'no-store' });
    if (!response.ok) return false;
    const data = await response.json();
    if (typeof data.token !== 'string' || !/^[a-zA-Z0-9_-]{32,128}$/.test(data.token)) return false;
    token = data.token;
    try { localStorage.setItem(storageKey, token); } catch {}
    return true;
  } catch { return false; }
}

initMeshFleet();
initStateView();
initLiveStream();
initScreenInput();
initAgentsUi();
initTerminalsUi();
initMediaUi();
initDevUi();
initKeyBar();


function enterApp(page) {
  showApp(); setConnection(false,t("Conectando ao seu computador…"));
  const first = page || location.hash.slice(1) || 'tela';
  if (first === 'tela') { navigate('inicio'); navigate('tela'); } else navigate(first);
  agentAlertsSync(); agentOpenFromNative();
  pollState();
}
updateInstalledState();
if (token) enterApp();
else { showPairing(); connectOverTailscale(); }
setInterval(pollState,4000);
// No service worker: a live remote gains nothing from an offline cache and a
// stale one only pinned old code. Register the kill-switch sw once to evict any
// worker a previous build left behind, then rely on the network from then on.
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.getRegistrations?.().then(regs => {
    if (regs && regs.length) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }).catch(() => {});
  try { caches?.keys?.().then(keys => keys.filter(key => key.startsWith('ponte-static-')).forEach(key => caches.delete(key))); } catch {}
}
