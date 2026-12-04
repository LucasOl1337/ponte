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
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const escaped = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const storageKey = 'ponte-pair-token';
// Kept equal to package.json. When the PC reports a different version the page
// reloads once, so a phone left open never runs stale code after an update.
const UI_VERSION = '0.1.0-alpha.55';
let token = '';
let state = null;
let connected = false;
let polling = false;
let currentPage = 'tela';
let liveWanted = true;
let nativePaused = false;
const savedPreference = (key, fallback = '') => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const savePreference = (key,value) => { try { localStorage.setItem(key,value); } catch {} };

// One shortcut model for the three key bars (Dev, Terminals and the screen's
// typing bar). Each shortcut says what it sends to a Ponte terminal (`term`:
// one input body or a sequence) and/or to the PC keyboard (`desk`: a
// keyboard.key name). Names are Portuguese i18n keys; `deskName` when the same
// chord means something else on the PC. Server allowlists:
// backend/terminals.mjs `keys`, backend/desktop.mjs `keyCodes`.
const KEY_CATALOG = [
  {id:'enter', label:'⏎', name:'Enter', group:'base', term:{key:'Enter'}, desk:'Enter'},
  {id:'esc', label:'Esc', name:'Esc', group:'base', term:{key:'Escape'}, desk:'Escape'},
  {id:'ctrl-c', label:'^C', name:'Interromper (Ctrl+C)', deskName:'Copiar (Ctrl+C)', group:'base', term:{key:'Interrupt'}, desk:'Copy'},
  {id:'menu-1', label:'1', name:'Opção 1', group:'agent', term:{text:'1'}},
  {id:'menu-2', label:'2', name:'Opção 2', group:'agent', term:{text:'2'}},
  {id:'menu-3', label:'3', name:'Opção 3', group:'agent', term:{text:'3'}},
  {id:'menu-4', label:'4', name:'Opção 4', group:'agent', term:{text:'4'}},
  {id:'shift-tab', label:'⇧Tab', name:'Trocar o modo (Shift+Tab)', group:'agent', term:{key:'ShiftTab'}, desk:'ShiftTab'},
  {id:'newline', label:'⇧⏎', name:'Nova linha sem enviar', group:'agent', term:{key:'Ctrl+J'}, desk:'ShiftEnter'},
  {id:'esc-esc', label:'Esc Esc', name:'Esc duas vezes (voltar a uma mensagem)', group:'agent', term:[{key:'Escape'},{key:'Escape'}]},
  {id:'ctrl-c-twice', label:'^C ^C', name:'Ctrl+C duas vezes (sair)', group:'agent', term:[{key:'Interrupt'},{key:'Interrupt'}]},
  {id:'ctrl-o', label:'^O', name:'Detalhes (Ctrl+O)', group:'agent', term:{key:'Ctrl+O'}},
  {id:'ctrl-t', label:'^T', name:'Lista de tarefas (Ctrl+T)', group:'agent', term:{key:'Ctrl+T'}},
  {id:'slash', label:'/', name:'Comando (/)', group:'agent', term:{text:'/'}},
  {id:'at', label:'@', name:'Arquivo (@)', group:'agent', term:{text:'@'}},
  {id:'bang', label:'!', name:'Comando de shell (!)', group:'agent', term:{text:'!'}},
  {id:'up', label:'↑', name:'Cima', group:'nav', term:{key:'ArrowUp'}, desk:'ArrowUp'},
  {id:'down', label:'↓', name:'Baixo', group:'nav', term:{key:'ArrowDown'}, desk:'ArrowDown'},
  {id:'left', label:'←', name:'Esquerda', group:'nav', term:{key:'ArrowLeft'}, desk:'ArrowLeft'},
  {id:'right', label:'→', name:'Direita', group:'nav', term:{key:'ArrowRight'}, desk:'ArrowRight'},
  {id:'tab', label:'Tab', name:'Tab', group:'nav', term:{key:'Tab'}, desk:'Tab'},
  {id:'home', label:'Home', name:'Início (Home)', group:'nav', term:{key:'Home'}, desk:'Home'},
  {id:'end', label:'End', name:'Fim (End)', group:'nav', term:{key:'End'}, desk:'End'},
  {id:'pgup', label:'PgUp', name:'Página acima', group:'nav', term:{key:'PageUp'}, desk:'PageUp'},
  {id:'pgdn', label:'PgDn', name:'Página abaixo', group:'nav', term:{key:'PageDown'}, desk:'PageDown'},
  {id:'backspace', label:'⌫', name:'Apagar caractere', group:'edit', term:{key:'BackSpace'}, desk:'BackSpace'},
  {id:'delete', label:'Del', name:'Apagar à frente (Delete)', group:'edit', term:{key:'Delete'}, desk:'Delete'},
  {id:'ctrl-a', label:'^A', name:'Início da linha (Ctrl+A)', group:'edit', term:{key:'Ctrl+A'}},
  {id:'ctrl-e', label:'^E', name:'Fim da linha (Ctrl+E)', group:'edit', term:{key:'Ctrl+E'}},
  {id:'ctrl-u', label:'^U', name:'Apagar a linha (Ctrl+U)', group:'edit', term:{key:'Ctrl+U'}},
  {id:'ctrl-w', label:'^W', name:'Apagar a palavra (Ctrl+W)', group:'edit', term:{key:'Ctrl+W'}},
  {id:'paste', label:'^V', name:'Colar (Ctrl+V)', group:'edit', desk:'Paste'},
  {id:'term-copy', label:'^⇧C', name:'Copiar no terminal (Ctrl+Shift+C)', group:'edit', desk:'Ctrl+Shift+C'},
  {id:'term-paste', label:'^⇧V', name:'Colar no terminal (Ctrl+Shift+V)', group:'edit', desk:'Ctrl+Shift+V'},
  {id:'undo', label:'^Z', name:'Desfazer (Ctrl+Z)', group:'edit', desk:'Undo'},
  {id:'redo', label:'^⇧Z', name:'Refazer (Ctrl+Shift+Z)', group:'edit', desk:'Ctrl+Shift+Z'},
  {id:'select-all', label:'^A', name:'Selecionar tudo (Ctrl+A)', group:'edit', desk:'SelectAll'},
  {id:'repeat', label:'↑⏎', name:'Repetir o último comando', group:'shell', term:[{key:'ArrowUp'},{key:'Enter'}]},
  {id:'ctrl-r', label:'^R', name:'Buscar no histórico (Ctrl+R)', group:'shell', term:{key:'Ctrl+R'}, desk:'Ctrl+R'},
  {id:'ctrl-l', label:'^L', name:'Limpar a tela (Ctrl+L)', group:'shell', term:{key:'Ctrl+L'}, desk:'Ctrl+L'},
  {id:'ctrl-d', label:'^D', name:'Fim da entrada (Ctrl+D)', group:'shell', term:{key:'Ctrl+D'}, desk:'Ctrl+D'},
  {id:'ctrl-z', label:'^Z', name:'Suspender (Ctrl+Z)', group:'shell', term:{key:'Ctrl+Z'}},
  {id:'fg', label:'fg', name:'Voltar o programa suspenso (fg)', group:'shell', term:{text:'fg', enter:true}},
  {id:'alt-tab', label:'Alt+Tab', name:'Trocar de janela (Alt+Tab)', group:'desk', desk:'AltTab'},
  {id:'super', label:'Super', name:'Tecla Super', group:'desk', desk:'Super'},
  {id:'ctrl-tab', label:'^Tab', name:'Próxima aba (Ctrl+Tab)', group:'desk', desk:'Ctrl+Tab'},
  {id:'new-tab', label:'^T', name:'Nova aba (Ctrl+T)', group:'desk', desk:'Ctrl+T'},
  {id:'close-tab', label:'^W', name:'Fechar aba (Ctrl+W)', group:'desk', desk:'Ctrl+W'},
  {id:'find', label:'^F', name:'Buscar (Ctrl+F)', group:'desk', desk:'Ctrl+F'},
  {id:'save', label:'^S', name:'Salvar (Ctrl+S)', group:'desk', desk:'Ctrl+S'},
  {id:'f5', label:'F5', name:'Recarregar (F5)', group:'desk', desk:'F5'},
  {id:'close-window', label:'Alt+F4', name:'Fechar janela (Alt+F4)', group:'desk', desk:'CloseWindow'},
];
const KEY_HEAD = ['enter','esc','ctrl-c'];
// The order of the scrolling part per context, most needed first.
const KEY_ORDER = {
  agent: ['shift-tab','up','down','newline','menu-1','menu-2','menu-3','tab','slash','at','esc-esc','left','right','backspace','pgup','pgdn','ctrl-o','ctrl-t','repeat','ctrl-r','ctrl-l','ctrl-d','bang','ctrl-c-twice'],
  shell: ['up','tab','ctrl-r','repeat','down','left','right','backspace','ctrl-l','ctrl-d','ctrl-z','fg','home','end','ctrl-u','ctrl-w','ctrl-a','ctrl-e','pgup','pgdn','ctrl-c-twice'],
  desk: ['tab','shift-tab','backspace','up','down','left','right','paste','term-paste','term-copy','undo','newline','alt-tab','select-all','delete','home','end','pgup','pgdn','ctrl-l','ctrl-r','ctrl-d','find','save','new-tab','close-tab','ctrl-tab','f5','redo','super','close-window'],
};
const KEY_GROUPS = [['agent','Agente'],['nav','Navegação'],['edit','Edição'],['shell','Terminal'],['desk','Janelas e apps']];
const KEY_SEQUENCE_GAP_MS = 150;
const KEY_PROMOTE_AFTER = 3;
const KEY_COMMAND_LIMIT = 12;
const keyBarState = {dev:{ctx:'',menu:0,sheet:false,pinning:false,ready:false}, term:{ctx:'',menu:0,sheet:false,pinning:false,ready:false}, screen:{ctx:'',menu:0,sheet:false,pinning:false,ready:false}};
const keyById = new Map(KEY_CATALOG.map(item => [item.id, item]));
const keyBarElement = bar => document.querySelector(`[data-key-bar="${bar}"]`);
const keyBarSurface = bar => bar === 'screen' ? 'desk' : 'term';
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
// devices (mesh, tailnet, SSH, adb) and decides what each one can do and why
// not; this page only draws it. The list comes through POST /api/action
// {type:'devices.list'} with home:true, the one route every APK's proxy
// forwards, so it is always the home node's view even while controlling
// another device. state.mesh is only a fallback before the list arrives.
let meshSignature = '';
let deviceList = null, devicesLoadedAt = 0, devicesBusy = false, devicesError = null, devicesMeshKey = '', devicesShowOffline = false;
let devicesRefreshQueued = null;
const devicesOpen = new Set();
const DEVICES_REFRESH_MS = 30000;
let machineSelection = null, machineSelectionError = '';
function homeMachines() {
  return (deviceList?.devices || []).filter(device => device.kind !== 'phone' && (device.can?.screen?.ok || device.can?.pair?.ok || (device.routes || []).some(route => route.via === 'ponte' && ['paired','pending'].includes(route.state))));
}
function renderHomeMachines() {
  const machines = homeMachines();
  $('#home-machines-refresh').disabled = devicesBusy || machineSelection !== null;
  $('#home-machines-list').setAttribute('aria-busy', String(machineSelection !== null));
  const reachable = machines.filter(device => device.status === 'online').length, using = targetName() || t('Conectando…');
  $('#home-machines-status').textContent = machineSelection !== null ? t('Conectando à máquina…') : devicesBusy ? t('Atualizando máquinas…') : machines.length ? t('{online} de {total} online · {name} em uso', {online:reachable,total:machines.length,name:using}) : t('Máquina atual: {name}', {name:using});
  const error = machineSelectionError || (devicesError ? t('Não foi possível atualizar as máquinas. Tente novamente.') : '');
  $('#home-machines-error').hidden = !error;
  $('#home-machines-error').textContent = error;
  $('#home-machines-list').innerHTML = machines.map(device => {
    const current = targetNode ? device.id === targetNode : device.self;
    const available = device.status !== 'offline' && device.can?.screen?.ok;
    const pairable = !available && device.status !== 'offline' && device.can?.pair?.ok;
    const label = available ? t('Ver tela') : device.status === 'offline' ? t('Indisponível') : pairable ? t('Conectar') : t('Aguardando conexão');
    const disabled = machineSelection !== null || (!available && !device.can?.pair?.ok);
    const word = deviceWord('status', device.status);
    const status = current && available ? t('Conectada agora') : device.status === 'offline' ? t('Offline') : word.charAt(0).toLocaleUpperCase(i18n.locale) + word.slice(1);
    return `<button type="button" class="home-machine${current ? ' current' : ''}${available || pairable ? '' : ' off'}" data-home-machine="${escaped(device.id)}" ${disabled ? 'disabled' : ''} ${current ? 'aria-current="true"' : ''} aria-label="${escaped(t('{action}: {name}', {action:label,name:device.name}))}"><i class="device-dot ${escaped(device.status)}" aria-hidden="true"></i><span class="home-machine-info"><strong>${escaped(device.name)}</strong><span>${escaped(status)}</span></span><span class="home-machine-action">${escaped(label)}${available || pairable ? icon('chevron') : ''}</span></button>`;
  }).join('') || `<p class="home-machines-empty">${escaped(devicesBusy || !deviceList ? t('Procurando máquinas…') : t('Nenhuma máquina com tela disponível. Confira as conexões.'))}</p>`;
}
async function selectMachine(id, page = 'tela') {
  if (machineSelection !== null) return false;
  const next = id && id !== homeId() ? id : '';
  const previous = targetNode, requestToken = token;
  machineSelection = next; machineSelectionError = ''; renderHomeMachines();
  try {
    const result = await api(`/state${next ? `?node=${encodeURIComponent(next)}` : ''}`, {home:true, responseJson:true, timeout:10000});
    if (requestToken !== token || previous !== targetNode) return false;
    // The relay identifies its target. A fallback response from home must never
    // be presented as the requested computer, including Windows SSH targets.
    if (!result || typeof result.hostname !== 'string' || (next && result.node?.id !== next)) throw new Error(t('A máquina não confirmou a conexão.'));
    if (next !== targetNode) setTargetNode(next, result);
    else { state = result; setConnection(true); renderState(); }
    if (page) navigate(page);
    return true;
  } catch (error) {
    if (requestToken === token && previous === targetNode) {
      machineSelectionError = t('Não foi possível abrir a máquina. O destino anterior foi mantido.');
      toast(error, true);
    }
    return false;
  } finally { machineSelection = null; renderMesh(); $('#node-select').value = targetNode; }
}
$('#home-machines-list').addEventListener('click', event => {
  const button = event.target.closest('[data-home-machine]');
  if (!button || button.disabled) return;
  const device = deviceById(button.dataset.homeMachine);
  if (device?.can?.screen?.ok && device.status !== 'offline') void selectMachine(device.id);
  else if (device?.can?.pair?.ok) void meshAction('mesh.pair', {peer:device.id});
});
$('#home-machines-refresh').addEventListener('click', () => { machineSelectionError = ''; void loadDevices({force:true, deep:true}); });
$('#home-machines-connect').addEventListener('click', () => { void loadDevices({force:true}); });
const meshSelf = () => deviceList?.home || meshInfo?.self || null;
const meshPeer = id => (meshInfo?.peers || []).find(peer => peer.id === id) || null;
const homeId = () => meshSelf()?.id || '';
const deviceById = id => (deviceList?.devices || []).find(device => device.id === id) || null;
const deviceWord = (group, code) => i18n.deviceWord ? i18n.deviceWord(group, code) : '';
function targetName() {
  if (!targetNode) return meshSelf()?.name || state?.hostname || '';
  return deviceById(targetNode)?.name || meshPeer(targetNode)?.name || state?.node?.name || targetNode;
}
async function loadDevices({ force = false, deep = false } = {}) {
  // A versioned server can have SSH/tailnet devices with mesh disabled.
  // Old unversioned servers without mesh keep their original behaviour.
  if (!token || (!meshSelf() && !state?.version)) return;
  if (devicesBusy) {
    if (force) devicesRefreshQueued = { force:true, deep:deep || !!devicesRefreshQueued?.deep };
    return;
  }
  if (!force && devicesLoadedAt && Date.now() - devicesLoadedAt < DEVICES_REFRESH_MS) return;
  const requestToken = token;
  devicesBusy = true; renderMesh();
  try {
    const body = deep ? { type:'devices.list', deep:true, fresh:true } : { type:'devices.list' };
    const listing = await (await api('/action', { method:'POST', home:true, timeout: deep ? 40000 : 12000, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) })).json();
    if (requestToken !== token) return;
    // Only adopt the versioned device contract, never a generic action reply.
    if (listing?.v === 1 && Array.isArray(listing.devices)) { deviceList = listing; devicesError = null; }
  } catch (error) {
    if (requestToken === token) { devicesError = error; if (deep) toast(error, true); }
  } finally {
    if (requestToken === token) devicesLoadedAt = Date.now();
    devicesBusy = false;
    const queued = devicesRefreshQueued;
    devicesRefreshQueued = null;
    renderMesh();
    if (queued && requestToken === token) await loadDevices(queued);
  }
}
// The selector: this device plus every device the list says can be
// controlled (can.control). The one being controlled stays listed even when
// it drops, so the choice never jumps by itself.
function controlChoices() {
  if (deviceList) {
    const list = deviceList.devices.filter(device => !device.self && device.can?.control?.ok).map(device => ({ id:device.id, name:device.name, offline:false }));
    if (targetNode && !list.some(item => item.id === targetNode)) list.push({ id:targetNode, name:targetName(), offline:true });
    return list;
  }
  return (meshInfo?.peers || []).filter(peer => peer.paired).map(peer => ({ id:peer.id, name:peer.name, offline:!peer.online }));
}
function routeChips(device) {
  const chips = [];
  const chip = (text, tone = '') => chips.push(`<span class="device-chip${tone ? ` ${tone}` : ''}">${escaped(text)}</span>`);
  const routes = device.routes || [];
  for (const route of routes.filter(item => item.via === 'ponte')) {
    if (route.state === 'self') chip('Ponte', 'ok');
    else if (route.state !== 'known' || !route.controlsMe) chip(`Ponte · ${deviceWord('ponte', route.state)}`, route.state === 'paired' && route.online ? 'ok' : route.state === 'denied' ? 'bad' : '');
    if (route.controlsMe) chip(deviceWord('ponte', 'controlsMe'));
  }
  for (const route of routes.filter(item => item.via === 'tailscale')) {
    if (route.online === false) chip(`Tailscale · ${deviceWord('status', 'offline')}`);
    else if (route.link === 'direct') chip(t('Tailscale direto'), 'ok');
    else if (route.link === 'relay' && route.relay) chip(t('Tailscale via relay {relay}', { relay:route.relay }), 'ok');
    else chip('Tailscale', 'ok');
  }
  // One SSH chip: the route the Ponte opens terminals on, else the one checked.
  const ssh = routes.filter(item => item.via === 'ssh');
  const best = ssh.find(item => item.configured) || ssh.find(item => item.check?.ok) || ssh.find(item => item.check) || ssh[0];
  if (best) chip(!best.check ? 'SSH' : best.check.ok ? t('SSH {ms} ms', { ms:best.check.ms ?? '?' }) : t('SSH: {code}', { code:best.check.code || '?' }), !best.check ? '' : best.check.ok ? 'ok' : 'bad');
  for (const route of routes.filter(item => item.via === 'adb')) chip(deviceWord('adb', route.state) ? `ADB · ${deviceWord('adb', route.state)}` : 'ADB', route.state === 'device' ? 'ok' : '');
  const agents = device.summary?.agents || 0;
  if (agents) chip(i18n.plural('{count} agente aberto', '{count} agentes abertos', agents));
  const tools = (device.summary?.tools || []).map(fleetKindLabel);
  if (tools.length) chip(tools.join(', '));
  return chips.join('');
}
// What a row offers, in one order everywhere (ADR 0002): the first is the
// main button. The device on screen gets "Ver tela" instead of "Controlar".
function deviceActions(device) {
  const can = device.can || {};
  const list = [];
  if (device.self || device.id === targetNode) { if (can.screen?.ok) list.push('screen'); }
  else if (can.control?.ok) list.push('control');
  for (const name of ['terminal', 'pair', 'agents', 'sessions']) if (can[name]?.ok) list.push(name);
  return list;
}
// One line of why, only when it says something the row does not: a Ponte
// device that cannot be controlled, or a device with nothing to offer.
function deviceWhy(device, actions) {
  if (device.self || device.status === 'offline') return '';
  const can = device.can || {};
  const ponte = (device.routes || []).find(route => route.via === 'ponte');
  // A device that only controls this one says so in its chip; no why.
  if (ponte?.controlsMe && ponte.state === 'known') return '';
  if (ponte && !can.control?.ok) {
    const text = deviceWord('why', can.control?.why);
    return ponte.code && can.control?.why === 'PAIRING_PENDING' ? `${text} ${t('Código {code}', { code:ponte.code })}` : text;
  }
  return actions.length ? '' : deviceWord('why', can.terminal?.why);
}
function deviceRow(device) {
  const current = targetNode ? device.id === targetNode : device.self;
  const actions = deviceActions(device);
  const why = deviceWhy(device, actions);
  const seen = device.status === 'offline' && device.lastSeen ? agentAgo(Date.parse(device.lastSeen)) : '';
  const tag = device.self ? `<span class="device-tag lime">${h('este aparelho')}</span>`
    : device.id === targetNode ? `<span class="device-tag lime">${h('controlando agora')}</span>`
    : `<span class="device-tag">${escaped(seen ? `${deviceWord('status', device.status)} · ${seen}` : deviceWord('status', device.status))}</span>`;
  const id = escaped(device.id);
  const buttons = actions.map((name, index) => {
    const primary = index === 0 ? ' primary' : '';
    if (name === 'pair') return `<button type="button" class="button small${primary}" data-mesh-pair="${id}">${escaped(deviceWord('action', 'pair'))}</button>`;
    if (name === 'control') return `<button type="button" class="button small${primary}" data-mesh-control="${id}">${escaped(deviceWord('action', 'control'))}</button>`;
    return `<button type="button" class="button small${primary}" data-device-go="${name}" data-device-id="${id}">${escaped(deviceWord('action', name))}</button>`;
  });
  const revoke = device.can?.revoke?.ok;
  if (revoke) buttons.push(`<button type="button" class="button small device-more" data-device-more="${id}" aria-expanded="${devicesOpen.has(device.id)}" aria-label="${escaped(t('Mais ações de {name}', { name:device.name }))}">⋯</button>`);
  const extra = revoke && devicesOpen.has(device.id) ? `<div class="device-actions device-extra"><button type="button" class="button small danger-subtle" data-mesh-revoke="${id}">${escaped(deviceWord('action', 'revoke'))}</button></div>` : '';
  return `<div class="device-row${current ? ' current' : ''}${device.status === 'offline' ? ' offline' : ''}" data-device="${id}">`
    + `<div class="device-head"><i class="device-dot ${escaped(device.status)}"></i><strong class="device-name">${escaped(device.name)}</strong><span class="device-kind">${escaped(deviceWord('kind', device.kind))}</span>${tag}</div>`
    + `<div class="device-routes">${routeChips(device)}</div>`
    + (buttons.length ? `<div class="device-actions">${buttons.join('')}</div>` : '')
    + extra
    + (why ? `<p class="device-why">${escaped(why)}</p>` : '')
    + '</div>';
}
function renderMesh() {
  renderHomeMachines();
  const requests = deviceList?.requests || meshInfo?.requests || [];
  const signature = JSON.stringify([meshInfo, deviceList, targetNode, devicesBusy, !!devicesError, devicesShowOffline, [...devicesOpen], i18n.language]);
  if (signature === meshSignature) return;
  meshSignature = signature;
  const selfName = meshSelf()?.name || '';
  const choices = controlChoices();
  const select = $('#node-select');
  $('#node-choice').hidden = !selfName || (!choices.length && !targetNode);
  if (selfName) {
    select.innerHTML = [`<option value="">${escaped(t('{name} · este aparelho', { name:selfName }))}</option>`]
      .concat(choices.map(item => `<option value="${escaped(item.id)}">${escaped(item.offline ? t('{name} · offline', { name:item.name }) : item.name)}</option>`)).join('');
    select.value = targetNode;
  }
  const badge = $('#node-badge');
  badge.hidden = !targetNode;
  if (targetNode) { badge.textContent = targetName(); badge.setAttribute('aria-label', t('Controlando {name}. Trocar de aparelho', { name:targetName() })); badge.setAttribute('title', t('Controlando {name}', { name:targetName() })); }
  const devices = deviceList?.devices || [];
  const card = $('#devices-card');
  card.hidden = !meshSelf();
  if (card.hidden) return;
  $('#devices-refresh').disabled = devicesBusy;
  $('#devices-requests').innerHTML = requests.map(item => `<div class="mesh-row mesh-request"><div><strong>${escaped(t('{name} pede para controlar este aparelho', { name:item.name }))}</strong><span>${escaped(t('Código {code}', { code:item.code }))}</span></div><div class="mesh-buttons"><button type="button" class="button small primary" data-mesh-approve="${escaped(item.code)}">${escaped(deviceWord('action', 'approve'))}</button><button type="button" class="button small" data-mesh-deny="${escaped(item.code)}">${escaped(deviceWord('action', 'deny'))}</button></div></div>`).join('');
  // Offline devices nobody paired fold into one line; paired ones stay, since
  // "the notebook is off" is worth seeing.
  const folded = device => device.status === 'offline' && device.id !== targetNode && !(device.routes || []).some(route => route.via === 'ponte' && route.state === 'paired');
  const shown = devices.filter(device => devicesShowOffline || !folded(device));
  const hiddenCount = devices.length - shown.length;
  const fold = devices.some(folded) ? `<button type="button" class="text-button devices-fold" data-devices-fold="1" aria-expanded="${devicesShowOffline}">${escaped(devicesShowOffline ? t('Esconder os offline') : i18n.plural('Mostrar {count} aparelho offline', 'Mostrar {count} aparelhos offline', hiddenCount))}</button>` : '';
  $('#devices-list').innerHTML = shown.map(deviceRow).join('') + fold;
  const status = $('#devices-status');
  const message = devicesError || (!deviceList && (devicesBusy || !devicesLoadedAt) ? t('Procurando aparelhos…') : '');
  status.hidden = !message;
  i18n.write(status, message);
}
function setTargetNode(id, confirmedState = null) {
  const next = id && id !== homeId() ? id : '';
  if (next === targetNode) return;
  const restart = !!liveSession || liveWanted;
  resetRemoteInput();
  targetNode = next;
  shortcuts?.refresh();
  // Everything on screen belonged to the other device: start clean there.
  stopLive(); cancelSnapshot(); clearScreenImage(); setScreenStatus('idle');
  monitorSignature = ''; windowSignature = ''; workspaceSignature = ''; screenWorkspaceSignature = ''; renderedAllOnce = false;
  $('#monitor-select').innerHTML = '';
  clearTimeout(terminalTimer); terminalGeneration++; terminalDrafts.clear(); terminalId = ''; terminalSessions = []; terminalText = null;
  clearTimeout(devTimer); devGeneration++; devId = ''; devSessions = []; devHash = ''; devHashId = '';
  liveWanted = restart;
  renderMesh();
  toast(t('Agora controlando {name}.', { name:targetName() }));
  updateTerminalNavigation(); updateDevNavigation();
  if (confirmedState) { state = confirmedState; setConnection(true); renderState(); }
  else pollState();
}
async function meshAction(type, payload) {
  try {
    const response = await api('/action', { method:'POST', home:true, headers:{'Content-Type':'application/json'}, body:JSON.stringify({type,...payload}) });
    const result = await response.json();
    setTimeout(pollState, 150);
    loadDevices({ force:true });
    return result;
  } catch (error) { toast(error, true); return null; }
}
// Terminal on a device: over Ponte it is that device's own Terminals page;
// over SSH it is a new SSH session on this node (ssh.hosts of its config).
async function deviceTerminal(device) {
  const terminal = device.can?.terminal;
  if (!terminal?.ok) return;
  if (terminal.via !== 'ssh') { setTargetNode(device.self ? '' : device.id); navigate('terminais'); return; }
  setTargetNode('');
  const requestToken = token;
  try {
    const session = await (await api('/terminals', { method:'POST', home:true, headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...devSessionSize(), agent:'ssh', host:terminal.host }) })).json();
    if (token !== requestToken || targetNode) return;
    toast(t('Abrindo {title}…', { title:session.title }));
    terminalSessions.push(session); selectTerminal(session.id); terminalPaused = false; navigate('terminais');
  } catch (error) { toast(error, true); }
}
$('#node-select').addEventListener('change', event => { const next = event.target.value; event.target.value = targetNode; void selectMachine(next, null); });
// Opening the selector refreshes the list behind it (from the caches, fast).
for (const type of ['focus', 'pointerdown']) $('#node-select').addEventListener(type, () => loadDevices());
$('#node-badge').addEventListener('click', () => { navigate('inicio'); $('#devices-card').scrollIntoView?.({block:'start'}); });
$('#devices-refresh').addEventListener('click', async () => { await loadDevices({ force:true, deep:true }); loadFleet(); });
document.addEventListener('click', async event => {
  const control = event.target.closest('[data-mesh-control]');
  if (control) { await selectMachine(control.dataset.meshControl); return; }
  const go = event.target.closest('[data-device-go]');
  if (go) {
    const device = deviceById(go.dataset.deviceId);
    if (!device) return;
    const where = go.dataset.deviceGo;
    if (where === 'screen') { await selectMachine(device.self ? '' : device.id); }
    else if (where === 'terminal') deviceTerminal(device);
    else if (where === 'agents') { setTargetNode(device.self ? '' : device.id); navigate('terminais'); $('#agents-heading')?.scrollIntoView?.({block:'start'}); }
    else if (where === 'sessions') {
      fleetSessionMachine = device.can.sessions.machine;
      renderFleet(); loadFleet(); $('#fleet-card').scrollIntoView?.({block:'start'});
    }
    return;
  }
  const more = event.target.closest('[data-device-more]');
  if (more) { const id = more.dataset.deviceMore; if (devicesOpen.has(id)) devicesOpen.delete(id); else devicesOpen.add(id); renderMesh(); return; }
  if (event.target.closest('[data-devices-fold]')) { devicesShowOffline = !devicesShowOffline; renderMesh(); return; }
  const button = event.target.closest('[data-mesh-pair],[data-mesh-approve],[data-mesh-deny],[data-mesh-revoke]');
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    if (button.dataset.meshPair) {
      const peer = deviceById(button.dataset.meshPair) || meshPeer(button.dataset.meshPair);
      const result = await meshAction('mesh.pair', { peer: button.dataset.meshPair });
      if (result?.code) toast(t('Código {code}: aprove no {name}.',{code:result.code,name:result.peer?.name || peer?.name || ''}));
    } else if (button.dataset.meshApprove) {
      const result = await meshAction('mesh.approve', { code: button.dataset.meshApprove });
      if (result?.approved) toast(t('Aprovado: {name} já pode controlar este aparelho.',{name:result.approved.name}));
    } else if (button.dataset.meshDeny) {
      const result = await meshAction('mesh.deny', { code: button.dataset.meshDeny });
      if (result?.denied) toast(t('Pedido de {name} negado.',{name:result.denied.name}));
    } else if (button.dataset.meshRevoke) {
      const id = button.dataset.meshRevoke;
      const result = await meshAction('mesh.revoke', { peer: id });
      if (result?.revoked) { devicesOpen.delete(id); toast(t('Acesso com {name} revogado.',{name:result.revoked.name})); if (targetNode === id) setTargetNode(''); }
    }
  } finally { button.disabled = false; }
});
// The list follows the mesh: a peer that comes online, pairs or asks is
// fetched again (from the caches), at most once per change.
function followMesh() {
  const key = JSON.stringify([(meshInfo?.peers || []).map(peer => [peer.id, peer.online, peer.paired, peer.pairing?.status]), (meshInfo?.controllers || []).map(item => item.id), (meshInfo?.requests || []).map(item => item.code)]);
  const changed = key !== devicesMeshKey;
  devicesMeshKey = key;
  if (!devicesLoadedAt) { loadDevices({ force:devicesBusy && changed }); return; }
  loadDevices({ force:changed });
}

// ------------------------------------------------------------------- fleet
// Agent sessions on the other machines the home node reaches (tailnet,
// ~/.ssh/config), which can continue here.
// Always the home node's view (home:true), through /api/action like the mesh,
// since the phone's proxy only relays /api/state and /api/action.
let fleetInfo = null, fleetLoadedAt = 0, fleetBusy = false, fleetJob = null, fleetSignature = '';
let fleetSessionMachine = '';
const FLEET_REFRESH_MS = 60000;
async function fleetAction(type, payload = {}, timeout = 14000) {
  const response = await api('/action', { method:'POST', home:true, timeout, headers:{'Content-Type':'application/json'}, body:JSON.stringify({type,...payload}) });
  return response.json();
}
async function loadFleet(fresh = false) {
  if (fleetBusy || !meshSelf()) return;
  if (!fresh && fleetInfo && Date.now() - fleetLoadedAt < FLEET_REFRESH_MS) return;
  fleetBusy = true; renderFleet();
  try { fleetInfo = await fleetAction('fleet.list', { deep:true, fresh }); fleetLoadedAt = Date.now(); }
  catch (error) { if (fresh) toast(error, true); }
  finally { fleetBusy = false; renderFleet(); }
}
const fleetKindLabel = kind => ({ claude:'Claude Code', codex:'Codex', jcode:'Jcode' })[kind] || kind;
function fleetRemoteSessions() {
  const here = (fleetInfo?.machines || []).find(machine => machine.id === 'self');
  const tools = here?.probe?.tools || {};
  const items = [];
  for (const machine of fleetInfo?.machines || []) {
    if (machine.id === 'self' || !machine.probe?.ok) continue;
    if (fleetSessionMachine && machine.id !== fleetSessionMachine) continue;
    for (const session of machine.probe.sessions || []) if (tools[session.kind] !== false) items.push({ ...session, machine:machine.id, machineName:machine.name });
  }
  return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12);
}
function renderFleetJob() {
  const box = $('#fleet-job');
  if (!fleetJob) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const job = fleetJob;
  box.classList.toggle('error', job.status === 'failed');
  const steps = { session:t('sessão lida'), project:t('projeto encontrado'), clone:t('projeto clonado'), git:t('código atualizado'), changes:t('mudanças aplicadas'), copy:t('conversa copiada'), resume:t('agente reaberto') };
  const done = (job.steps || []).map(step => steps[step.name]).filter(Boolean).join(' · ');
  if (job.status === 'running') { box.innerHTML = `<strong>${h('Continuando {kind} de {name}…',{kind:fleetKindLabel(job.kind),name:job.fromName || ''})}</strong><br>${escaped(done)}`; return; }
  if (job.status === 'failed') {
    const text = job.error?.text?.[i18n.language === 'pt' ? 'pt' : 'en'] || job.error?.code || t('Não foi possível concluir a ação.');
    const retry = job.error?.code === 'FLEET_SESSION_LIVE' || job.error?.code === 'FLEET_DEST_NEWER';
    box.innerHTML = `${escaped(text)}${retry ? `<div class="mesh-buttons" style="margin-top:8px"><button type="button" class="button small" data-fleet-force="1">${h('Continuar mesmo assim')}</button></div>` : ''}`;
    return;
  }
  const terminal = job.result?.terminal;
  box.innerHTML = `<strong>${h('{kind} continua aqui.',{kind:fleetKindLabel(job.kind)})}</strong><br>${escaped(job.result?.noteText?.[i18n.language === 'pt' ? 'pt' : 'en'] || job.result?.note || '')}${terminal?.id ? `<div class="mesh-buttons" style="margin-top:8px"><button type="button" class="button small primary" data-fleet-open="${escaped(terminal.id)}">${h('Abrir terminal')}</button></div>` : ''}`;
}
function renderFleet() {
  const card = $('#fleet-card');
  card.hidden = !meshSelf();
  if (card.hidden) return;
  $('#fleet-refresh').disabled = fleetBusy;
  renderFleetJob();
  const filter = $('#fleet-session-filter');
  filter.hidden = !fleetSessionMachine;
  const machineName = (fleetInfo?.machines || []).find(item => item.id === fleetSessionMachine)?.name
    || deviceList?.devices.find(item => item.can?.sessions?.machine === fleetSessionMachine)?.name || '';
  filter.textContent = fleetSessionMachine ? t('Sessões de {name} · mostrar todas', { name:machineName }) : '';
  const signature = JSON.stringify([fleetInfo?.checkedAt, fleetBusy, fleetJob?.status, fleetSessionMachine, i18n.language]);
  if (signature === fleetSignature) return;
  fleetSignature = signature;
  // The machines themselves live in "Seus aparelhos"; this card keeps the
  // agent sessions on the others that can continue here.
  const sessions = fleetRemoteSessions();
  const busy = fleetJob?.status === 'running';
  $('#fleet-sessions').innerHTML = sessions.length ? sessions.map(item => {
    const where = [item.machineName, fleetKindLabel(item.kind), item.cwd, agentAgo(item.updatedAt), item.live ? t('aberto lá') : ''].filter(Boolean).join(' · ');
    return `<div class="mesh-row fleet-row"><div><strong>${escaped(item.title || item.last || fleetKindLabel(item.kind))}</strong><span>${escaped(where)}</span></div><div class="mesh-buttons"><button type="button" class="button small primary" data-fleet-continue="${escaped(item.id)}" data-fleet-machine="${escaped(item.machine)}" data-fleet-kind="${escaped(item.kind)}"${busy ? ' disabled' : ''}>${h('Continuar aqui')}</button></div></div>`;
  }).join('') : `<p class="hint">${h(fleetBusy ? 'Procurando sessões…' : 'Nenhuma sessão recente em outro aparelho.')}</p>`;
}
async function fleetContinue(request) {
  const from = (fleetInfo?.machines || []).find(machine => machine.id === request.from);
  try {
    let job = await fleetAction('fleet.handoff', request);
    fleetJob = { ...job, fromName: from?.name || request.from, request };
    renderFleet();
    while (job.status === 'running') {
      job = await fleetAction('fleet.job', { id: job.id, wait: 8 });
      fleetJob = { ...job, fromName: fleetJob.fromName, request };
      renderFleet();
    }
    if (job.status === 'done') { toast(t('{kind} continua aqui.',{kind:fleetKindLabel(job.kind)})); loadFleet(true); }
  } catch (error) {
    fleetJob = null; renderFleet(); toast(error, true);
  }
}
function fleetOpenTerminal(id) {
  if (targetNode) setTargetNode('');
  const title = fleetKindLabel(fleetJob?.kind);
  if (!terminalSessions.some(item => item.id === id)) terminalSessions.push({ id, title });
  selectTerminal(id); terminalPaused = false; navigate('terminais');
}
$('#fleet-refresh').addEventListener('click', () => loadFleet(true));
$('#fleet-session-filter').addEventListener('click', () => { fleetSessionMachine = ''; renderFleet(); });
document.addEventListener('click', event => {
  const go = event.target.closest('[data-fleet-continue]');
  if (go && !go.disabled) { fleetContinue({ from:go.dataset.fleetMachine, to:'self', kind:go.dataset.fleetKind, session:go.dataset.fleetContinue }); return; }
  const force = event.target.closest('[data-fleet-force]');
  if (force && fleetJob?.request) { fleetContinue({ ...fleetJob.request, force:true }); return; }
  const open = event.target.closest('[data-fleet-open]');
  if (open) fleetOpenTerminal(open.dataset.fleetOpen);
});

function showPairing(error = '') {
  leaveScreen(); clearScreenImage(); cancelPendingRecording();
  clearTimeout(terminalTimer); terminalGeneration++; terminalDrafts.clear(); terminalId = ''; terminalSessions = []; terminalText = null;
  $('#terminal-output').textContent = ''; $('#terminal-input').value = ''; terminalControls();
  if (recorder?.state === 'recording') stopRecording();
  $('#pairing').hidden = false;
  $('#paired-app').hidden = true;
  $('#bottom-nav').hidden = true;
  $('#connection-banner').hidden = true;
  i18n.write($('#pair-error'),error);
  $('#pair-error').hidden = !error;
  $('#unpair-button').hidden = true;
  $('#dialog-status').textContent = t("Não conectado");
}

function showApp() {
  $('#pairing').hidden = true;
  $('#paired-app').hidden = false;
  $('#bottom-nav').hidden = false;
  // No password/key to manage, so there is nothing to "unpair".
  $('#unpair-button').hidden = true;
}

function setConnection(isConnected, error = '') {
  connected = isConnected;
  $('#home-status').textContent = isConnected ? t("SEU PC ESTÁ CONECTADO") : t("RECONEXÃO AUTOMÁTICA");
  $('#pc-online').textContent = isConnected ? 'online' : 'offline';
  $('#pc-online').classList.toggle('offline', !isConnected);
  $('#dialog-status').textContent = isConnected ? t("Conexão privada · navegador pareado") : t("Aguardando resposta do computador");
  $('#connection-banner').hidden = isConnected || !token;
  if (!isConnected) i18n.write($('#connection-banner-text'),error || t("Conexão interrompida. Tentando reconectar…"));
  $$('[data-app],[data-action],[data-monitor-toggle],#mute-button,#stop-pc-audio,#btn-poweroff,#btn-unlock,#btn-suspend,#btn-reboot,#terminal-dictate,#screen-dictate,#screen-keyboard').forEach(button => { button.disabled = !isConnected || busyControls.has(button.id); });
  $('#volume').disabled = !isConnected;
  keyBarEnable('screen', isConnected);
  updateScreenButtons();
  if (isConnected && state) updateCapabilities();
  if (!isConnected) { closeScreenComposer(); markTextFocus(false); }
}

function formatUptime(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}d`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.max(0,Math.floor(seconds / 60))}m`;
}

function updateCapabilities() {
  const caps = state.capabilities || {};
  $('#stop-pc-audio').disabled = !connected || !caps.audio;
  updateScreenButtons();
  const labels = {mouse:t("Mouse"), keyboard:t("Teclado"), screenshot:t("Foto do monitor"), live:t("Tela ao vivo"), audio:t("Áudio no PC"), stt:t("Ditado por voz"), lights:t("Luzes RGB"), lock:t("Bloqueio da sessão")};
  $$('#terminal-dictate,#screen-dictate').forEach(button => { button.disabled = !connected || !caps.stt || busyControls.has(button.id); });
  $('#capability-list').innerHTML = Object.entries(labels).map(([key,label]) => `<div class="capability ${caps[key] ? '' : 'unavailable'}">${icon(caps[key] ? 'check' : 'close')}<span>${label}</span></div>`).join('');
  const warnings = state.warnings || [];
  $('#warnings').hidden = !warnings.length;
  $('#warnings').innerHTML = warnings.map((warning,index) => `<p>${escaped(i18n.apiMessage(state.warningCodes?.[index],{},warning))}</p>`).join('');
}

function renderState() {
  $('#hostname').textContent = state.hostname || 'Omarchy';
  $('#dialog-hostname').textContent = state.hostname || 'Omarchy';
  $('#stat-windows').textContent = state.windows?.length ?? 0;
  $('#stat-workspaces').textContent = (state.workspaces || []).filter(ws => Number.isInteger(ws.id) && ws.id >= 1 && ws.id <= 100).length;
  $('#stat-uptime').textContent = formatUptime(state.uptime);
  $('#focus-summary').textContent = state.activeWindow?.title || t("Nenhuma janela em foco");
  if (!volumeEditing) {
    const volume = Math.round((state.volume?.value || 0) * 100);
    $('#volume').value = Math.min(100, Math.max(0, volume));
    $('#volume-value').textContent = `${volume}%`;
    $('#volume').style.setProperty('--volume', `${Math.min(100,volume)}%`);
  }
  const muted = !!state.volume?.muted;
  $('#mute-button').setAttribute('aria-label', muted ? t("Ativar som do PC") : t("Silenciar som do PC"));
  $('#mute-button').setAttribute('aria-pressed', String(muted));
  $('#mute-button').innerHTML = icon(muted ? 'muted' : 'volume');
  const wolSection = $('#power-wol-section');
  if (wolSection) {
    if (state.wakeOnLan?.mac) {
      wolSection.hidden = false;
      $('#wol-mac-address').textContent = state.wakeOnLan.mac;
      $('#wol-interface').textContent = state.wakeOnLan.interface || '';
      $('#wol-enabled').textContent = state.wakeOnLan.enabled === true ? t("ativo na placa de rede") : state.wakeOnLan.enabled === false ? t("desativado na placa de rede") : t("estado desconhecido");
    } else {
      wolSection.hidden = true;
    }
  }
  const monitors = window.PonteScreenContext.monitors(state);
  const nextMonitorSignature = JSON.stringify([monitors,i18n.language]);
  if (monitorSignature !== nextMonitorSignature) {
    monitorSignature = nextMonitorSignature;
    const selected = $('#monitor-select').value || savedPreference(monitorKey());
    $('#monitor-select').innerHTML = monitors.length ? monitors.map(m => `<option value="${escaped(m.name)}">${escaped(window.PonteScreenContext.label(state, m.name))} · ${Number(m.width)} × ${Number(m.height)}${m.focused ? t(" · em foco") : ''}</option>`).join('') : `<option value="">${escaped(t("Nenhum monitor disponível"))}</option>`;
    const next = monitors.find(m => m.name === selected) || (!selected && (monitors.find(m => m.focused) || monitors[0]));
    if (next) { $('#monitor-select').value = next.name; if (!savedPreference(monitorKey())) savePreference(monitorKey(),next.name); }
    else if (monitors.length) { $('#monitor-select').innerHTML = '<option value="">Escolha um monitor</option>' + $('#monitor-select').innerHTML; $('#monitor-select').value = ''; }
    if (selected && next?.name !== selected) { liveWanted = false; stopLive(); cancelSnapshot(); setScreenStatus('paused', 'Monitor desconectado. Escolha um monitor para continuar.'); }
    $('#viewer-monitor-name').textContent = screenImageMonitor || next?.name || t("Nenhum monitor");
    $('#screen-monitor-select').innerHTML = $('#monitor-select').innerHTML;
    $('#screen-monitor-select').value = next?.name || '';
    $('#screen-monitor-select').disabled = !monitors.length;
  }
  renderVisiblePage();
  updateScreenButtons();
  reconcileLive();
}

function renderWorkspaces() {
  const spaces = (state?.workspaces || []).filter(ws => Number.isInteger(ws.id) && ws.id >= 1 && ws.id <= 100);
  if (chosenWorkspace !== 'all' && !spaces.some(ws => String(ws.id) === chosenWorkspace)) chosenWorkspace = 'all';
  const active = state?.activeWindow?.workspace?.id;
  const signature = JSON.stringify([spaces,active,chosenWorkspace,i18n.language]);
  if (workspaceSignature === signature) return;
  workspaceSignature = signature;
  $('#home-workspaces').innerHTML = spaces.length ? spaces.map(ws => `<button class="workspace ${ws.id === active ? 'active' : ''}" data-workspace="${Number(ws.id)}" aria-label="${escaped(i18n.plural('Ir para área {workspace}, {count} janela','Ir para área {workspace}, {count} janelas',Number(ws.windows || 0),{workspace:ws.name || ws.id}))}" ${ws.id === active ? 'aria-current="true"' : ''}>${escaped(ws.name || ws.id)}${ws.windows ? `<i class="workspace-dot" aria-hidden="true"></i>` : ''}</button>`).join('') : `<p class="hint">${h("Nenhuma área de trabalho disponível.")}</p>`;
}

function renderWindowFilters() {
  const spaces = window.PonteScreenContext.workspaces(state, $('#monitor-select').value);
  if (chosenWorkspace !== 'all' && !spaces.some(ws => String(ws.id) === chosenWorkspace)) chosenWorkspace = 'all';
  $('#window-workspaces').innerHTML = `<button class="workspace ${chosenWorkspace === 'all' ? 'active' : ''}" data-filter="all" aria-pressed="${chosenWorkspace === 'all'}"><span class="workspace-label">${h("Todas")}</span></button>` + spaces.map(ws => `<button class="workspace ${String(ws.id) === chosenWorkspace ? 'active' : ''}" data-filter="${Number(ws.id)}" aria-pressed="${String(ws.id) === chosenWorkspace}" aria-label="${escaped(t('Filtrar área {workspace}',{workspace:ws.name || ws.id}))}">${escaped(ws.name || ws.id)}</button>`).join('');
}

function appIcon(className) {
  const name = (className || '').toLowerCase();
  if (/terminal|alacritty|kitty|ghostty|foot/.test(name)) return 'terminal';
  if (/chrom|firefox|browser|brave|edge/.test(name)) return 'browser';
  if (/nautilus|thunar|dolphin|file/.test(name)) return 'folder';
  return 'windows';
}

function renderWindows() {
  if (!state) return;
  const query = $('#window-search').value.trim().toLocaleLowerCase(i18n.locale);
  renderWindowFilters();
  const windows = window.PonteScreenContext.windows(state, $('#monitor-select').value).filter(window => (chosenWorkspace === 'all' || String(window.workspace?.id) === chosenWorkspace) && (!query || `${window.title} ${window.class}`.toLocaleLowerCase(i18n.locale).includes(query)));
  const activeAddress = state.activeWindow?.address;
  const signature = JSON.stringify([windows,activeAddress,query,chosenWorkspace,i18n.language]);
  if (signature === windowSignature) return;
  windowSignature = signature;
  $('#window-count').textContent = i18n.plural('{count} JANELA','{count} JANELAS',windows.length);
  if (!windows.length) {
    $('#window-list').innerHTML = `<div class="empty-state">${icon(query ? 'search' : 'windows')}<strong>${query ? t("Nenhuma janela com esse nome.") : t("Um espaço para começar.")}</strong><p>${query ? t("Tente outro título ou nome de aplicativo.") : t("As janelas abertas no PC aparecerão aqui.")}</p></div>`;
    return;
  }
  $('#window-list').innerHTML = windows.map(window => `<button class="window-card ${window.address === activeAddress ? 'active' : ''}" data-window="${escaped(window.address)}" aria-label="${escaped(t('Focar {title}, área {workspace}',{title:window.title || window.class || t("janela"),workspace:window.workspace?.name || window.workspace?.id || '—'}))}"><span class="window-app-icon">${icon(appIcon(window.class))}</span><span class="window-details"><span>${escaped(window.class || t("Aplicativo"))}</span><strong>${escaped(window.title || t("Janela sem título"))}</strong><small>${escaped(t('Área {workspace}',{workspace:window.workspace?.name || window.workspace?.id || '—'}))}${window.address === activeAddress ? t(" · em foco") : ''}</small></span>${icon(window.address === activeAddress ? 'check' : 'arrow')}</button>`).join('');
}

function renderPowerMonitors() {
  const container = $('#power-monitors');
  if (!container || !state) return;
  const monitors = state.monitors || [];
  if (!monitors.length) {
    container.innerHTML = `<p class="hint">${h("Nenhum monitor disponível.")}</p>`;
    return;
  }
  const disabledAttr = !connected ? ' disabled' : '';
  container.innerHTML = monitors.map(m => {
    const isOn = m.dpmsStatus !== false;
    const actionLabel = isOn ? t("Desligar monitor {name}",{name:m.name}) : t("Ligar monitor {name}",{name:m.name});
    const stateLabel = isOn ? t("Ligado") : t("Desligado");
    const nextState = isOn ? 'off' : 'on';
    const resolution = `${Number(m.width)}×${Number(m.height)}`;
    return `<div class="power-monitor-row"><div class="power-monitor-info"><strong class="power-monitor-name">${escaped(m.name)}</strong><span class="power-monitor-details">${escaped(resolution)}${m.description ? ` · ${escaped(m.description)}` : ''}</span></div><button type="button" class="power-monitor-toggle ${isOn ? 'on' : 'off'}" data-monitor-toggle="${escaped(m.name)}" data-next-state="${nextState}" aria-label="${escaped(actionLabel)}" aria-pressed="${isOn}"${disabledAttr}><span class="toggle-track"><span class="toggle-thumb"></span></span><span class="toggle-label">${escaped(stateLabel)}</span></button></div>`;
  }).join('');
}

async function pollState() {
  // While the Android app is paused its proxy refuses requests; a poll then
  // would only mark the PC offline. Resume polls again.
  if (!token || polling || document.hidden || nativePaused) return;
  const requestToken = token, requestNode = targetNode;
  polling = true;
  try {
    const response = await api('/state', {timeout:10000});
    const nextState = await response.json();
    if (requestToken !== token || requestNode !== targetNode) return;
    state = nextState;
    if (state.mesh) meshInfo = state.mesh;
    followMesh();
    renderMesh();
    if (state.version && state.version !== UI_VERSION && typeof location.reload === 'function') {
      let guard = '';
      try { guard = sessionStorage.getItem('ponte-reloaded-for') || ''; } catch {}
      if (guard !== state.version) { try { sessionStorage.setItem('ponte-reloaded-for', state.version); } catch {} location.reload(); return; }
    }
    showApp();
    setConnection(true);
    renderState();
    if (currentPage === 'voz' && !audioLoaded) loadAudio();
    if (typeof state.textInput?.focused === 'boolean') markTextFocus(state.textInput.focused);
    if (currentPage === 'terminais') renderDesktopTerminals();
  } catch (error) {
    // The link to that device is gone (revoked there, or forgotten here): back home.
    if (targetNode && requestNode === targetNode && ['PEER_REVOKED','MESH_PEER_NOT_FOUND'].includes(error.errorCode)) { setTargetNode(''); toast(error, true); return; }
    if (token && requestToken === token && requestNode === targetNode) setConnection(false, error);
  }
  finally { polling = false; if (requestNode !== targetNode) setTimeout(pollState, 0); }
}

// Each poll used to rebuild every page's lists (windows, workspaces, lights,
// session) even while only the monitor was on screen. Only the visible page
// is rendered per poll; the others catch up when navigated to.
let renderedAllOnce = false;
function renderVisiblePage() {
  if (!state) return;
  settleLights(state.lights && state.lights.last);
  // The first state (and a language change) fills every page so nothing is
  // empty when navigated to; after that only the visible page is refreshed.
  if (!renderedAllOnce) { renderedAllOnce = true; renderWorkspaces(); renderScreenHead(); renderScreenWorkspaces(); renderWindows(); renderPowerMonitors(); renderLights(); renderSession(); return; }
  if (currentPage === 'inicio') { renderWorkspaces(); renderPowerMonitors(); renderLights(); renderSession(); }
  else if (currentPage === 'tela') { renderScreenHead(); renderScreenWorkspaces(); if (!$('#screen-windows-panel').hidden) renderWindows(); }
  if (currentPage === 'inicio') { loadStartProjects(); loadDevices(); renderFleet(); loadFleet(); }
}
// The screen header: which machine, how much is open on it, and one chip per
// monitor in physical order. #screen-monitor-select stays the source of the
// choice: a chip only fires that select's own change event.
let screenHeadSignature = '';
function renderScreenHead() {
  const context = window.PonteScreenContext, monitors = context.monitors(state), selected = $('#monitor-select').value;
  const chips = monitors.map(monitor => ({ name: monitor.name, label: context.label(state, monitor.name).split(' · ')[0], windows: context.windows(state, monitor.name).length }));
  const spaces = monitors.reduce((sum, monitor) => sum + context.workspaces(state, monitor.name).length, 0);
  const windows = chips.reduce((sum, chip) => sum + chip.windows, 0);
  const signature = JSON.stringify([targetName(), connected, chips, spaces, selected, i18n.language]);
  if (signature === screenHeadSignature) return;
  screenHeadSignature = signature;
  $('#screen-machine-name').textContent = targetName() || t('Conectando…');
  $('#screen-machine-dot').className = `device-dot${connected ? ' online' : ''}`;
  $('#screen-totals').textContent = monitors.length ? `${i18n.plural('{count} área','{count} áreas',spaces)} · ${i18n.plural('{count} janela','{count} janelas',windows)}` : '';
  $('#screen-monitors').innerHTML = chips.map(chip => {
    const count = i18n.plural('{count} janela','{count} janelas',chip.windows);
    return `<button type="button" class="screen-monitor" data-screen-monitor="${escaped(chip.name)}" aria-pressed="${chip.name === selected}" aria-label="${escaped(`${t('Monitor {monitor}',{monitor:`${chip.label} · ${chip.name}`})}, ${count}`)}"><strong>${escaped(chip.label)}</strong><small>${escaped(count)}</small></button>`;
  }).join('');
}
$('#screen-monitors').addEventListener('click', event => {
  const chip = event.target.closest('[data-screen-monitor]'), select = $('#screen-monitor-select');
  if (!chip || select.disabled || select.value === chip.dataset.screenMonitor) return;
  select.value = chip.dataset.screenMonitor;
  select.dispatchEvent(new CustomEvent('change'));
});
$('#screen-machine').addEventListener('click', () => navigate('inicio'));
// The windows column follows the window's width: open when there is room for
// it beside the picture, closed again when the window narrows. Opening it would
// close an open shortcut sheet, so a sheet in use keeps the panel as it is.
const screenWide = window.matchMedia?.('(min-width:960px) and (min-height:601px)');
screenWide?.addEventListener?.('change', event => {
  if (currentPage !== 'tela') return;
  if (event.matches && !($('#shortcut-palette')?.hidden ?? true)) return;
  setWindowsPanel(event.matches);
});
// Workspaces come from the compositor's monitor association, never an ID range.
function renderScreenWorkspaces() {
  const monitor = selectedMonitor();
  const active = monitor?.activeWorkspace;
  const spaces = window.PonteScreenContext.workspaces(state, monitor?.name);
  const ids = spaces.map(ws => ws.id);
  const signature = JSON.stringify([monitor?.name, ids, active, spaces.map(ws => [ws.id, ws.windows]), i18n.language]);
  if (screenWorkspaceSignature === signature) return;
  screenWorkspaceSignature = signature;
  $('#screen-workspaces').innerHTML = ids.map(id => {
    const ws = spaces.find(item => Number(item.id) === id);
    const windows = Number(ws?.windows || 0);
    return `<button type="button" class="screen-workspace ${id === active ? 'active' : ''}" data-screen-workspace="${id}" aria-label="${escaped(i18n.plural('Ir para área {workspace}, {count} janela','Ir para área {workspace}, {count} janelas',windows,{workspace:id}))}" ${id === active ? 'aria-current="true"' : ''}>${id}${windows ? '<i aria-hidden="true"></i>' : ''}</button>`;
  }).join('');
  placeScreenStatus();
}
$('#screen-workspaces').addEventListener('click', async event => {
  const chip = event.target.closest('[data-screen-workspace]');
  if (!chip || !connected) return;
  const id = Number(chip.dataset.screenWorkspace);
  const target = (state?.workspaces || []).find(ws => Number(ws.id) === id);
  const select = $('#monitor-select');
  if (!target || target.monitor !== select.value) { toast('A área mudou de monitor. Escolha novamente.', true); pollState(); return; }
  const ok = await action('workspace.focus', { id, monitor: select.value || undefined }, t('Área {workspace} em foco.',{workspace:id}));
  if (ok) renderScreenWorkspaces();
});

function isScreenPage(page) { return page === 'tela'; }

function setPageLocation(page) {
  currentPage = page;
  document.body.setAttribute('data-current-page',page);
  const navPage = page;
  $$('.nav-item').forEach(element => { const active = element.dataset.nav === navPage; element.classList.toggle('active', active); if (active) element.setAttribute('aria-current','page'); else element.removeAttribute('aria-current'); });
  // Each page is a history entry so the Android Back button returns to the
  // previous page instead of closing the app; the first page replaces.
  if (location.hash !== `#${page}`) {
    const url = `${location.pathname}${location.search}#${page}`;
    if (historyReady && typeof history.pushState === 'function') history.pushState(null,'',url);
    else history.replaceState(null,'',url);
  }
  historyReady = true;
}
let historyReady = false;

function navigate(page) {
  if (page === 'controle') page = 'tela';
  if (page === 'janelas') { page = 'tela'; setWindowsPanel(true); }
  if (!['inicio','tela','terminais','dev','voz'].includes(page)) return;
  const wasScreen = isScreenPage(currentPage), nextScreen = isScreenPage(page);
  if (currentPage !== page) resetRemoteInput();
  if (wasScreen && !nextScreen) leaveScreen();
  if (nextScreen && !wasScreen) liveWanted = true;
  setPageLocation(page);
  $$('.page').forEach(element => { element.hidden = element.dataset.page !== page; });
  if (page !== 'tela' && controlLayout?.editing()) controlLayout.cancel();
  // A wide window has a column for the monitor's windows: it opens with them.
  if (nextScreen && !wasScreen && screenWide?.matches) setWindowsPanel(true);
  if (!nextScreen) { closeScreenComposer(); closeShortcuts(); }
  renderVisiblePage();
  // Usage is applied on entry, not while the user is tapping the same row.
  const keyBar = {dev:'dev',terminais:'term',tela:'screen'}[page];
  if (keyBar) renderKeyBar(keyBar);
  window.scrollTo({top:0,behavior:'instant'});
  if (page === 'voz' && connected) loadAudio();
  reconcileLive();
  updateTerminalNavigation();
  updateDevNavigation();
}

function syncRemoteViewport() {
  const width = window.visualViewport?.width || window.innerWidth;
  const height = window.visualViewport?.height || window.innerHeight;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return;
  if (Math.abs(width - viewportBaseline.width) > 100) viewportBaseline = {width,height};
  else viewportBaseline.height = Math.max(viewportBaseline.height,height);
  // The phone keyboard is open when an editable field has focus and the visual
  // viewport shrank. That hides the bottom nav (which would otherwise cover the
  // composer) and lets the immersive screen size itself to the visible area.
  // Only the IME shrinks the viewport this much. Do not require a focused
  // field: the native keyboard request can land while focus is still moving,
  // and a layout computed for "no keyboard" then puts the bar off-screen.
  const keyboardOpen = viewportBaseline.height - height > 100;
  document.body.setAttribute('data-keyboard-open',String(keyboardOpen));
  document.body.setAttribute('data-screen-keyboard',String(keyboardOpen && screenComposerOpen()));
  // The typing bar's height is what the monitor must leave free above it.
  const composer = $('#screen-composer');
  document.documentElement.style.setProperty('--screen-composer-h',`${composer && !composer.hidden ? (composer.offsetHeight || 60) : 0}px`);
  document.documentElement.style.setProperty('--remote-viewport-height',`${height}px`);
  document.documentElement.style.setProperty('--remote-viewport-top',`${window.visualViewport?.offsetTop || 0}px`);
  applyScreenZoom();
  controlLayout?.refresh();
  placeScreenStatus();
}
window.visualViewport?.addEventListener('resize',syncRemoteViewport);
window.visualViewport?.addEventListener('scroll',syncRemoteViewport);
window.addEventListener('resize',syncRemoteViewport);

document.addEventListener('click', event => {
  const nav = event.target.closest('[data-nav]');
  if (nav) navigate(nav.dataset.nav);
  const app = event.target.closest('[data-app]');
  if (app) action('app.launch',{app:app.dataset.app}, t("Abrindo no PC…"));
  const monitorToggle = event.target.closest('[data-monitor-toggle]');
  if (monitorToggle) {
    const monitor = monitorToggle.dataset.monitorToggle;
    const nextState = monitorToggle.dataset.nextState;
    const feedback = nextState === 'on' ? t("Monitor ligado.") : t("Monitor desligado.");
    action('power.dpms', { monitor, state: nextState }, feedback);
  }
  const generic = event.target.closest('[data-action]');
  if (generic) {
    let feedback = '';
    const type = generic.dataset.action;
    const payload = {};
    if (type === 'power.sleep') feedback = t("Dormindo: monitores e luzes apagados.");
    else if (type === 'power.wake') feedback = t("PC acordado: monitores e luzes restaurados.");
    else if (type === 'power.dpms_all') { payload.state = generic.dataset.state; feedback = generic.dataset.state === 'on' ? t("Todos os monitores ligados.") : t("Todos os monitores desligados."); }
    else if (type === 'lights.preset') { payload.preset = generic.dataset.preset; feedback = t('Luzes no preset {preset}.',{preset:generic.dataset.preset}); }
    else if (type === 'lights.sleep') feedback = t("Luzes apagadas.");
    else if (type === 'lights.restore') feedback = t("Luzes restauradas.");
    else if (type === 'lights.screen') { payload.enabled = generic.dataset.enabled === 'true'; feedback = payload.enabled ? t("Telinha do cooler ligada.") : t("Telinha do cooler apagada."); }
    else if (type === 'session.lock') feedback = t("PC bloqueado.");
    const lightsType = /^(power\.(sleep|wake)|lights\.(preset|sleep|restore))$/.test(type);
    runBusy(generic, () => (lightsType ? lightsAction : action)(type, payload, feedback));
  }
  const workspace = event.target.closest('[data-workspace]');
  if (workspace) action('workspace.focus',{id:Number(workspace.dataset.workspace)}, t('Área {workspace} em foco.',{workspace:workspace.textContent.trim()}));
  const filter = event.target.closest('[data-filter]');
  if (filter) { chosenWorkspace = filter.dataset.filter; renderWindows(); }
  const windowButton = event.target.closest('[data-window]');
  if (windowButton) action('window.focus',{address:windowButton.dataset.window, monitor:$('#monitor-select').value}, t("Janela em foco no PC.")).then(ok => { if (ok) { setWindowsPanel(false); $('#screen-windows-toggle').focus(); } });
});

$('.brand').addEventListener('click', event => { event.preventDefault(); if(token) navigate('inicio'); });
// No password, ever. A device on the owner's tailnet is authenticated by the
// Tailscale daemon; the server hands it the token automatically. There is no
// key to type — the only control here is to try connecting again.
async function connectOverTailscale() {
  $('#pair-error').hidden = true;
  $('#pair-retry').hidden = true;
  i18n.write($('#pair-status'), t("Conectando ao seu PC pela rede Tailscale…"));
  if (await autoPair()) { enterApp('tela'); toast(t("Conectado pela sua rede Tailscale.")); return; }
  i18n.write($('#pair-status'), t("Não achei seu PC. Confira que os dois estão no mesmo Tailscale e que o PC está ligado."));
  $('#pair-retry').hidden = false;
}
$('#pair-retry').addEventListener('click', connectOverTailscale);
$('#retry-button').addEventListener('click', pollState);
$('#window-search').addEventListener('input', renderWindows);
$('#mute-button').addEventListener('click', () => action('volume.mute'));
$('#volume').addEventListener('pointerdown', () => { volumeEditing = true; });
$('#volume').addEventListener('input', event => {
  volumeEditing = true;
  $('#volume-value').textContent = `${event.target.value}%`;
  event.target.style.setProperty('--volume', `${event.target.value}%`);
});
$('#volume').addEventListener('change', async event => { await action('volume.set',{value:Number(event.target.value)/100}); volumeEditing = false; });
$('#volume').addEventListener('blur', () => { volumeEditing = false; });
$('#btn-poweroff').addEventListener('click', () => { $('#poweroff-dialog').showModal(); });
$('#poweroff-cancel').addEventListener('click', () => $('#poweroff-dialog').close());
$('#poweroff-dialog-close').addEventListener('click', () => $('#poweroff-dialog').close());
$('#poweroff-confirm').addEventListener('click', async () => {
  $('#poweroff-dialog').close();
  await action('power.poweroff', {}, t("Desligando o PC…"));
});
// Live monitor transport: authenticated MJPEG. A photo is always labelled separately.
let liveSession = null;
let screenMode = 'idle';
let screenStatusMessage = '';
let lastScreenTimestamp = null;
let snapshotRequest = null;
let screenZoomed = false;
// Chrome-Remote-Desktop-style zoom: the whole native frame is streamed and the
// pinch is a continuous CSS transform on the client (no server re-crop, no
// reconnect), so it is smooth and stays sharp up to 1:1 native pixels.
let screenScale = 1;
let screenPanX = 0, screenPanY = 0;
let screenBaseW = 0, screenBaseH = 0;
let screenStyledSize = '', screenImageMonitor = '';
let screenMaxScale = 6;
// Edges of the preview that floating controls cover: `fit` frames the image at
// 1x clear of them, `pan` is the overscroll a zoomed view gets past them.
let screenFitInsets = { top: 0, right: 0, bottom: 0, left: 0 };
let screenPanInsets = { top: 0, right: 0, bottom: 0, left: 0 };
let screenSourceSize = '';
// What shows the monitor: the JPEG frames' <img>, or the canvas the H.264
// video draws on. Zoom, pan and touch mapping read whichever is on screen.
let screenCanvasOn = false;
const screenSurface = () => screenCanvasOn ? $('#screen-video') : $('#screen-image');
function screenNaturalSize() {
  const surface = screenSurface();
  return screenCanvasOn ? { w: surface.width, h: surface.height } : { w: surface.naturalWidth, h: surface.naturalHeight };
}
let liveRegionTimer = 0;
const MAX_FRAME_BYTES = 8 * 1024 * 1024;
const LONG_PRESS_MS = 500;
const REGION_RECONNECT_PX = 8;
// A fingertip never lands as a mathematically fixed point. At phone scale,
// 12 CSS px was small enough for ordinary taps to vanish as fake pans.
const SCREEN_GESTURE_SLOP = 24;
// Hold one finger still this long, then drag another: the wheel scrolls under
// the held finger. A pinch lands both fingers together, well under this.
const ANCHOR_SCROLL_MS = 250;

class MjpegParser {
  constructor(onFrame,boundary = 'ponte-frame') {
    this.onFrame = onFrame;
    this.boundary = boundary;
    this.header = new Uint8Array(8192);
    this.headerLength = 0;
    this.frame = null;
    this.frameOffset = 0;
    this.timestamp = null;
    this.captureMs = null;
  }
  push(chunk) {
    if (!(chunk instanceof Uint8Array)) throw new Error(t("Resposta de vídeo inválida."));
    let offset = 0;
    while (offset < chunk.length) {
      if (this.frame) {
        const count = Math.min(this.frame.length-this.frameOffset,chunk.length-offset);
        this.frame.set(chunk.subarray(offset,offset+count),this.frameOffset);
        this.frameOffset += count; offset += count;
        if (this.frameOffset === this.frame.length) {
          const frame = this.frame;
          this.frame = null; this.frameOffset = 0;
          if (frame[0] !== 255 || frame[1] !== 216 || frame[frame.length-2] !== 255 || frame[frame.length-1] !== 217) throw new Error(t("Quadro JPEG inválido."));
          this.onFrame(frame,this.timestamp,this.captureMs);
        }
        continue;
      }
      if (this.headerLength >= this.header.length) throw new Error(t("Cabeçalho do vídeo inválido."));
      this.header[this.headerLength++] = chunk[offset++];
      const n = this.headerLength;
      if (n < 4 || this.header[n-4] !== 13 || this.header[n-3] !== 10 || this.header[n-2] !== 13 || this.header[n-1] !== 10) continue;
      const header = new TextDecoder().decode(this.header.subarray(0,n-4)).replace(/^(?:\r\n)+/,'');
      if (header.split('\r\n')[0] !== `--${this.boundary}` || !/^Content-Type:\s*image\/jpeg\s*$/mi.test(header)) throw new Error(t("Formato de transmissão não reconhecido."));
      const match = /^Content-Length:\s*(\d+)\s*$/mi.exec(header);
      const length = match ? Number(match[1]) : 0;
      if (!Number.isSafeInteger(length) || length < 4 || length > MAX_FRAME_BYTES) throw new Error(t("Tamanho do quadro inválido."));
      const timestamp = /^X-Frame-Timestamp:\s*(\d+)\s*$/mi.exec(header);
      this.timestamp = timestamp ? Number(timestamp[1]) : Date.now();
      const capture = /^X-Capture-Ms:\s*(\d+)\s*$/mi.exec(header);
      this.captureMs = capture ? Number(capture[1]) : null;
      this.frame = new Uint8Array(length);
      this.frameOffset = 0; this.headerLength = 0;
    }
  }
}

function mapTouchToMonitorPixel(localX, localY, layout) {
  const imageWidth = Number(layout.imageWidth);
  const imageHeight = Number(layout.imageHeight);
  const monitorWidth = Number(layout.monitorWidth);
  const monitorHeight = Number(layout.monitorHeight);
  if (!(imageWidth > 0) || !(imageHeight > 0) || !(monitorWidth > 0) || !(monitorHeight > 0)) return null;
  const fx = localX / imageWidth, fy = localY / imageHeight;
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || fx < 0 || fy < 0 || fx > 1 || fy > 1) return null;
  const source = layout.region && layout.region.w > 0 && layout.region.h > 0 ? layout.region : { x: 0, y: 0, w: monitorWidth, h: monitorHeight };
  return {
    x: Math.max(0, Math.min(monitorWidth - 1, Math.round(source.x + fx * source.w))),
    y: Math.max(0, Math.min(monitorHeight - 1, Math.round(source.y + fy * source.h))),
  };
}

function visibleMonitorRegion(layout) {
  const left = Math.max(0, Number(layout.scrollLeft) || 0);
  const top = Math.max(0, Number(layout.scrollTop) || 0);
  const previewWidth = Number(layout.previewWidth);
  const previewHeight = Number(layout.previewHeight);
  const imageWidth = Number(layout.imageWidth);
  const imageHeight = Number(layout.imageHeight);
  if (!(previewWidth > 0) || !(previewHeight > 0) || !(imageWidth > 0) || !(imageHeight > 0)) return null;
  const right = Math.min(imageWidth, left + previewWidth);
  const bottom = Math.min(imageHeight, top + previewHeight);
  if (right - left < 1 || bottom - top < 1) return null;
  const a = mapTouchToMonitorPixel(left, top, layout);
  const b = mapTouchToMonitorPixel(right, bottom, layout);
  if (!a || !b) return null;
  return { x: a.x, y: a.y, w: Math.max(1, b.x - a.x), h: Math.max(1, b.y - a.y) };
}

function isFullMonitorRegion(region, monitorWidth, monitorHeight) {
  if (!region) return true;
  return region.x <= monitorWidth * 0.02 && region.y <= monitorHeight * 0.02
    && region.w >= monitorWidth * 0.98 && region.h >= monitorHeight * 0.98;
}

// Adaptive quality. The PC paces frames at the requested rate and only slows
// down when the phone cannot drain them, so the rate that actually arrives is
// the link's honest capacity: ~49 Mbit/s for Sharp, ~7 for Balanced, ~2 for
// Light on a 1440p monitor. Auto climbs while frames arrive on time and steps
// down as soon as they lag, holding longer after each fall so the picture does
// not flap on a mobile link. "On time" is against what the PC can capture:
// grim scales on the CPU, so on a 3440×1440 monitor Balanced takes ~140 ms a
// frame and can never reach its 10 fps even on a LAN. That is not the link,
// and it must not keep Auto away from Sharp (18 ms a frame).
const LIVE_LADDER = ['light','balanced','sharp'];
// Where Auto opens. Climbing from Light took ~12 s to reach Sharp, and every
// monitor switch (a workspace on another monitor) or return from the
// background is a new session: the picture was unreadable each time. A slow
// link shows itself in the first 3 s window, so a session opens where the last
// one on this PC settled, or at Sharp when there is none from the last 30 min.
const LIVE_RUNG_TTL_MS = 30 * 60000;
function liveStartRung(saved, at) {
  const [rung, when] = String(saved || '').split('|');
  return LIVE_LADDER.includes(rung) && at - Number(when) >= 0 && at - Number(when) < LIVE_RUNG_TTL_MS ? rung : 'sharp';
}
// Auto with the video: what matters is reading the terminal when zoomed in.
// Below the monitor's own width the video is never readable (a 3440 monitor
// sent at 1920 px is as soft as Balanced), while the JPEG Sharp frame is, even
// at one frame a second. So a video held under the native width for longer
// than the WAN opening needs to climb hands over to JPEG Sharp; back on the
// video only after two JPEG windows showing room for a native step (8 Mbit/s,
// twice W4), and no sooner than a wait that doubles on every hand-over (20 s
// up to 5 min) and resets once the native picture held a minute.
// The JPEG window counts only the time spent sending: a PC whose grim takes
// most of the second would otherwise read as a slow link and never let the
// video back. The capture time comes from X-Capture-Ms and is capped at two
// thirds of the window, so a stale header cannot make a slow link look roomy.
function jpegLinkKbps(bytes, elapsedMs, captureMs) {
  return bytes * 8 / Math.max(elapsedMs - (captureMs || 0), elapsedMs / 3, 1);
}
const AUTO_SOFT_GRACE_MS = 8000, AUTO_RETURN_KBPS = 8000, AUTO_RETURN_WINDOWS = 2;
const AUTO_RETRY_MS = 20000, AUTO_RETRY_MAX_MS = 5 * 60000, AUTO_NATIVE_HELD_MS = 60000;
function createAutoChooser({ now = Date.now } = {}) {
  let mode = 'video', wait = AUTO_RETRY_MS, retryAt = 0, softSince = null, nativeSince = null, good = 0;
  return {
    get mode() { return mode; },
    // A video run starts: its first frames say nothing about the last one.
    start() { softSince = null; nativeSince = null; },
    // Each video frame: native when the encoder sends the monitor's full width.
    video(native) {
      const t = now();
      if (native) {
        softSince = null; if (nativeSince === null) nativeSince = t;
        if (t - nativeSince >= AUTO_NATIVE_HELD_MS) wait = AUTO_RETRY_MS;
        return null;
      }
      nativeSince = null; if (softSince === null) softSince = t;
      if (t - softSince < AUTO_SOFT_GRACE_MS) return null;
      mode = 'jpeg'; softSince = null; good = 0;
      retryAt = t + wait; wait = Math.min(AUTO_RETRY_MAX_MS, wait * 2);
      return 'jpeg';
    },
    // Each JPEG window (about 3 s): the kbps that arrived.
    jpeg(kbps) {
      if (mode !== 'jpeg') return null;
      good = kbps >= AUTO_RETURN_KBPS ? good + 1 : 0;
      if (good < AUTO_RETURN_WINDOWS || now() < retryAt) return null;
      mode = 'video'; good = 0;
      return 'video';
    },
  };
}
function createLiveAdapter({start = 'light', windowMs = 3000, climbAfter = 2, holdMs = 20000, maxHoldMs = 120000, now = Date.now} = {}) {
  let rung = Math.max(0, LIVE_LADDER.indexOf(start));
  let frames = 0, captureTotal = 0, captured = 0, windowStart = now(), healthy = 0, holdUntil = 0, hold = holdMs;
  function drop(at) {
    healthy = 0;
    if (rung === 0) return null;
    rung -= 1;
    holdUntil = at + hold;
    hold = Math.min(maxHoldMs, hold * 2);
    return LIVE_LADDER[rung];
  }
  return {
    get profile() { return LIVE_LADDER[rung]; },
    // captureMs: what the PC said this frame took to capture (older PCs say nothing).
    frame(captureMs) { frames += 1; if (Number.isFinite(captureMs) && captureMs > 0) { captureTotal += captureMs; captured += 1; } },
    // A stream that broke or stalled is treated as one lagging window.
    stall() { return drop(now()); },
    // Called about once a second; answers the new profile key on a change.
    evaluate(requestedFps) {
      const at = now();
      const elapsed = at - windowStart;
      if (elapsed < windowMs) return null;
      const captureFps = captured ? 1000 * captured / captureTotal : Infinity;
      const ratio = frames * 1000 / elapsed / Math.min(requestedFps, captureFps);
      frames = 0; captureTotal = 0; captured = 0; windowStart = at;
      // A window far longer than planned means the page was throttled or
      // paused, not that the link was slow: measure again from here.
      if (elapsed > windowMs * 2) return null;
      if (ratio < 0.6) return drop(at);
      if (ratio < 0.9) { healthy = 0; return null; }
      healthy += 1;
      if (healthy < climbAfter || rung === LIVE_LADDER.length - 1 || at < holdUntil) return null;
      healthy = 0; rung += 1;
      return LIVE_LADDER[rung];
    },
  };
}
const liveRungKey = () => targetNode ? `ponte-live-rung:${targetNode}` : 'ponte-live-rung';
function newLiveAdapter() { return createLiveAdapter({ start: liveStartRung(savedPreference(liveRungKey()), Date.now()) }); }
function applyLiveProfile(session, key) {
  const profile = LIVE_PROFILES[key];
  if (session.adapter) savePreference(liveRungKey(), `${key}|${Date.now()}`);
  session.fps = profile.fps; session.scale = profile.scale; session.quality = profile.quality;
  session.profileLabel = session.adapter ? `${t('Automático')} · ${t(profile.label)}` : profile.label;
}
function liveStreamPath(session) {
  let path = `/stream?monitor=${encodeURIComponent(session.monitor)}&fps=${session.fps}&scale=${session.scale}`;
  if (Number.isInteger(session.quality)) path += `&q=${session.quality}`;
  const region = session.region;
  if (region && [region.x, region.y, region.w, region.h].every(value => Number.isInteger(value))) {
    path += `&x=${region.x}&y=${region.y}&w=${region.w}&h=${region.h}`;
  }
  return path;
}

function regionsClose(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) < REGION_RECONNECT_PX && Math.abs(a.y - b.y) < REGION_RECONNECT_PX
    && Math.abs(a.w - b.w) < REGION_RECONNECT_PX && Math.abs(a.h - b.h) < REGION_RECONNECT_PX;
}

function classifyScreenGesture({ pointerCount, moved, durationMs }) {
  if (pointerCount >= 2) return 'pinch';
  if (moved) return 'pan';
  if (durationMs >= LONG_PRESS_MS) return 'longpress';
  return 'tap';
}

function workspaceDropTargetIds(workspaces, currentId) {
  // Only actual workspaces on the selected monitor are offered.
  const ids = new Set();
  for (const item of workspaces || []) {
    const id = Number(item?.id);
    if (Number.isInteger(id) && id >= 1 && id <= 100) ids.add(id);
  }
  if (Number.isInteger(currentId) && currentId >= 1 && currentId <= 100) ids.add(currentId);
  return [...ids].sort((a, b) => a - b);
}

function scaleMonitorRegion(region, factor, origin, monitorWidth, monitorHeight) {
  const source = region && region.w > 0 && region.h > 0 ? region : { x: 0, y: 0, w: monitorWidth, h: monitorHeight };
  const ox = origin?.x ?? source.x + source.w / 2;
  const oy = origin?.y ?? source.y + source.h / 2;
  const w = Math.max(8, Math.min(monitorWidth, source.w * factor));
  const h = Math.max(8, Math.min(monitorHeight, source.h * factor));
  const x = Math.max(0, Math.min(monitorWidth - w, ox - (ox - source.x) * (w / source.w)));
  const y = Math.max(0, Math.min(monitorHeight - h, oy - (oy - source.y) * (h / source.h)));
  const next = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  return isFullMonitorRegion(next, monitorWidth, monitorHeight) ? null : next;
}

function nativePreviewRegion(previewWidth, previewHeight, monitorWidth, monitorHeight, origin) {
  const pw = Math.round(Number(previewWidth));
  const ph = Math.round(Number(previewHeight));
  if (!(pw > 0) || !(ph > 0) || !(monitorWidth > 0) || !(monitorHeight > 0)) return null;
  const previewRatio = pw / ph;
  let w = Math.min(monitorWidth, Math.max(8, pw));
  let h = Math.max(8, Math.round(w / previewRatio));
  if (h > monitorHeight) {
    h = monitorHeight;
    w = Math.min(monitorWidth, Math.max(8, Math.round(h * previewRatio)));
  }
  const ox = origin && Number.isFinite(Number(origin.x)) ? Number(origin.x) : w / 2;
  const oy = origin && Number.isFinite(Number(origin.y)) ? Number(origin.y) : h / 2;
  const x = Math.max(0, Math.min(monitorWidth - w, Math.round(ox - w / 2)));
  const y = Math.max(0, Math.min(monitorHeight - h, Math.round(oy - h / 2)));
  const next = { x: x, y: y, w: w, h: h };
  return isFullMonitorRegion(next, monitorWidth, monitorHeight) ? null : next;
}

// ---- The free area: the part of the preview no control sits on.
// Controls that stay over the monitor (the button rail, the workspace strip)
// each hug one edge of the preview. Whatever they cover is taken off that
// edge, so the image is fitted inside what is left and a zoomed view can be
// panned until any PC pixel sits inside it. Nothing on the PC is ever stuck
// under a button: move it into the free area and tap it.
function screenControlInsets(preview, boxes) {
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const pw = Number(preview?.width) || 0, ph = Number(preview?.height) || 0;
  if (!(pw > 0) || !(ph > 0)) return insets;
  const px = Number(preview.left) || 0, py = Number(preview.top) || 0;
  const MARGIN = 6;
  for (const box of boxes || []) {
    if (!box || !(box.width > 0) || !(box.height > 0)) continue;
    const left = Math.max(0, box.left - px), top = Math.max(0, box.top - py);
    const right = Math.max(0, px + pw - (box.left + box.width)), bottom = Math.max(0, py + ph - (box.top + box.height));
    // Off the preview entirely: nothing to clear.
    if (box.left >= px + pw || box.left + box.width <= px || box.top >= py + ph || box.top + box.height <= py) continue;
    // The edge it hugs is the nearest one; a long bar picks its long side.
    const wide = box.width >= box.height;
    const side = wide ? (top <= bottom ? 'top' : 'bottom') : (left <= right ? 'left' : 'right');
    const reach = side === 'top' ? top + box.height : side === 'bottom' ? bottom + box.height : side === 'left' ? left + box.width : right + box.width;
    insets[side] = Math.max(insets[side], Math.round(reach + MARGIN));
  }
  // Never let controls eat more than 45% of either axis: a huge inset would
  // shrink the monitor to nothing. The overscroll still covers the rest.
  const cap = (a, b, size) => { const total = insets[a] + insets[b], max = size * 0.45; if (total > max) { const k = max / total; insets[a] = Math.floor(insets[a] * k); insets[b] = Math.floor(insets[b] * k); } };
  cap('left', 'right', pw); cap('top', 'bottom', ph);
  return insets;
}
function fitScreenBase(preview, natural, insets) {
  const pw = Number(preview?.width) || 0, ph = Number(preview?.height) || 0;
  const freeW = Math.max(1, pw - (insets?.left || 0) - (insets?.right || 0));
  const freeH = Math.max(1, ph - (insets?.top || 0) - (insets?.bottom || 0));
  const ratio = (natural?.w || 16) / (natural?.h || 9);
  let w = freeW, h = freeW / ratio;
  if (h > freeH) { h = freeH; w = freeH * ratio; }
  return { w, h };
}
// Pan limits for an image of size sw x sh. At 1x (it fits the free area) it is
// centred in the free area. Zoomed, each image edge may travel to the matching
// free-area edge, past the preview edge by exactly the control inset: that
// overscroll is what lets the corner of the PC come out from under the rail.
function screenPanBounds(preview, insets, sw, sh) {
  const pw = Number(preview?.width) || 0, ph = Number(preview?.height) || 0;
  const t = insets?.top || 0, r = insets?.right || 0, b = insets?.bottom || 0, l = insets?.left || 0;
  const freeW = pw - l - r, freeH = ph - t - b;
  // Smaller than the free area: it moves freely inside it (no jump when a
  // pinch starts). Larger: its edges travel to the free area's edges.
  const axis = (size, free, start, end, full) => size <= free + 0.5
    ? { min: start, max: Math.max(start, full - end - size) }
    : { min: Math.min(full - end - size, start), max: start };
  return { x: axis(sw, freeW, l, r, pw), y: axis(sh, freeH, t, b, ph) };
}
function clampPan(value, bounds) { return Math.min(bounds.max, Math.max(bounds.min, value)); }
const centerPan = bounds => (bounds.min + bounds.max) / 2;
// The 1x frame: the biggest fitted image that touches no control. Leftover
// letterbox often has room for the controls already (an ultrawide in portrait
// leaves most of the height empty), so only the edges that collide give up
// space. Zoomed, every control edge is honoured for the overscroll.
function screenFrame(preview, natural, boxes) {
  const all = screenControlInsets(preview, boxes);
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const live = (boxes || []).filter(box => box && box.width > 0 && box.height > 0);
  const hits = rect => live.some(box => rect.left < box.left + box.width - 0.5 && box.left < rect.left + rect.width - 0.5 && rect.top < box.top + box.height - 0.5 && box.top < rect.top + rect.height - 0.5);
  let best = null;
  for (const insets of [zero, { ...zero, left: all.left, right: all.right }, { ...zero, top: all.top, bottom: all.bottom }, all]) {
    const base = fitScreenBase(preview, natural, insets);
    const bounds = screenPanBounds(preview, insets, base.w, base.h);
    const rect = { left: (Number(preview?.left) || 0) + centerPan(bounds.x), top: (Number(preview?.top) || 0) + centerPan(bounds.y), width: base.w, height: base.h };
    if (hits(rect)) continue;
    if (!best || base.w > best.w + 0.5) best = { w: base.w, h: base.h, fit: insets };
  }
  if (!best) { const base = fitScreenBase(preview, natural, all); best = { w: base.w, h: base.h, fit: all }; }
  return { ...best, pan: all };
}
// The state HUD (top left: monitor, "No new frames", RECONNECTING) and the
// status note (bottom: "Connection interrupted. Retrying in 4s.") are text the
// owner must read, so no control may sit on them. The workspace strip hugs the
// top right and the button rail the bottom right; either can reach across a
// phone, and the owner can move buttons anywhere (Organize). Each label keeps
// its spot when it is clear, else tries the alternatives in order and takes
// the first one that touches no control and stays on the preview:
//   HUD:  its spot, then narrowed (wrapping) to the room left of the strip,
//         so it stays in the top band, then under whatever covers it;
//   note: its spot, then narrowed (wrapping) to the room left of the rail,
//         then raised above the rail;
//   both: on a short preview (360 px phone, keyboard and typing bar open)
//         none of that fits, so the HUD goes compact (one row, without the
//         "No new frames" line the RECONNECTING badge already says) and the
//         note is tried again in the room that frees under it.
// measure(width) is the label's height at that width (it wraps);
// measureHudCompact(maxWidth) is the compact HUD's {width, height}. Boxes are
// page coordinates. The result says where each label's box goes, or null to
// leave it as it is.
function screenStatusPlacement({ area, hud, note, blockers, measureHud, measureNote, measureHudCompact, gap = 6, minWidth = 120 }) {
  const live = (blockers || []).filter(box => box && box.width > 0 && box.height > 0);
  const hits = (rect, list) => list.some(box => rect.left < box.left + box.width - 0.5 && box.left < rect.left + rect.width - 0.5 && rect.top < box.top + box.height - 0.5 && box.top < rect.top + rect.height - 0.5);
  const onArea = rect => !area || (rect.left >= area.left - 0.5 && rect.top >= area.top - 0.5 && rect.left + rect.width <= area.left + area.width + 0.5 && rect.top + rect.height <= area.top + area.height + 0.5);
  const free = (rect, list) => !hits(rect, list) && onArea(rect);
  // The nearest control edge to the right of `left` inside the band [top, top+height].
  const roomRight = (left, top, height, fallback) => live
    .filter(box => box.top < top + height && top < box.top + box.height && box.left + box.width > left && box.left > left)
    .reduce((edge, box) => Math.min(edge, box.left - gap), fallback);
  const pick = (candidates, list) => candidates.find(rect => rect && free(rect, list)) || null;
  let hudBox = null, hudPlace = null;
  if (hud && hud.width > 0 && hud.height > 0) {
    let below = { ...hud };
    for (let i = 0; i < 4; i++) {
      const over = live.filter(box => hits(below, [box]));
      if (!over.length) break;
      below = { ...below, top: Math.max(...over.map(box => box.top + box.height)) + gap };
    }
    const width = roomRight(hud.left, hud.top, hud.height, hud.left + hud.width) - hud.left;
    const narrow = width >= minWidth && width < hud.width && measureHud ? { left: hud.left, top: hud.top, width, height: measureHud(width) } : null;
    const chosen = pick([hud, narrow, below], live);
    hudBox = chosen || hud;
    hudPlace = chosen && chosen !== hud ? { top: chosen.top, width: chosen.width < hud.width ? chosen.width : null } : null;
  }
  let notePlace = null;
  if (note && note.width > 0 && note.height > 0) {
    const bottom = note.top + note.height;
    let narrow = null;
    const width = roomRight(note.left, note.top, note.height, note.left + note.width) - note.left;
    if (width >= minWidth && width < note.width && measureNote) {
      const height = measureNote(width);
      // Taller once it wraps: check the room again over the new band.
      const room = roomRight(note.left, bottom - height, height, note.left + note.width) - note.left;
      if (room >= width - 0.5) narrow = { left: note.left, top: bottom - height, width, height };
    }
    const noteSpot = others => {
      let above = { ...note };
      for (let i = 0; i < 4; i++) {
        const over = others.filter(box => hits(above, [box]));
        if (!over.length) break;
        above = { ...above, top: Math.min(...over.map(box => box.top)) - gap - note.height };
      }
      return pick([note, narrow, above], others);
    };
    let chosen = noteSpot(hudBox ? [...live, hudBox] : live);
    if (!chosen && hud && hud.width > 0 && hud.height > 0 && measureHudCompact) {
      // Up to the next control itself: free() below still keeps it off it.
      const room = roomRight(hud.left, hud.top, hud.height, area ? area.left + area.width : hud.left + hud.width + gap) + gap - hud.left;
      const size = room > 0 ? measureHudCompact(room) : null;
      const compact = size && size.width <= room + 0.5 ? { left: hud.left, top: hud.top, width: size.width, height: size.height } : null;
      const spot = compact && free(compact, live) ? noteSpot([...live, compact]) : null;
      if (spot) { chosen = spot; hudPlace = { top: hud.top, width: null, compact: true }; }
    }
    notePlace = chosen && chosen !== note ? { bottom: chosen.top + chosen.height, width: chosen.width < note.width ? chosen.width : null } : null;
  }
  return { hud: hudPlace, note: notePlace };
}

function screenIsVisible() { return isScreenPage(currentPage) && !document.hidden && !nativePaused && !!token; }
function selectedMonitor() {
  const name = $('#monitor-select').value;
  return state?.monitors?.find(item => item.name === name) || null;
}
function previewLayout() {
  const preview = $('#screen-preview');
  const image = screenSurface();
  const natural = screenNaturalSize();
  // The image carries a CSS transform, so its on-screen box (getBoundingClientRect)
  // already includes zoom and pan; touch mapping uses those real dimensions.
  const rect = image.getBoundingClientRect?.() || { width: 0, height: 0 };
  return {
    previewWidth: preview.clientWidth || 390,
    previewHeight: preview.clientHeight || 300,
    scrollLeft: 0,
    scrollTop: 0,
    imageWidth: rect.width || screenBaseW * screenScale || natural.w || 0,
    imageHeight: rect.height || screenBaseH * screenScale || natural.h || 0,
  };
}
function mappingLayout() {
  const monitor = selectedMonitor();
  if (!monitor) return null;
  return { ...previewLayout(), monitorWidth: monitor.width, monitorHeight: monitor.height, region: null };
}
// The whole monitor is always streamed; zoom is client-side, so these are inert.
function currentViewRegion() { return null; }
function applyLiveRegion() {}
function syncLiveRegion() { clearTimeout(liveRegionTimer); liveRegionTimer = 0; }
function scheduleLiveRegion() {}
// --- client-side zoom/pan (CSS transform on the frame) ---
function screenPreviewSize() {
  const preview = $('#screen-preview');
  return { w: preview.clientWidth || 390, h: preview.clientHeight || 220 };
}
function computeScreenBase() {
  const natural = screenNaturalSize();
  const { w: pw, h: ph } = screenPreviewSize();
  const nw = natural.w || 16, nh = natural.h || 9;
  const frame = screenFrame(screenPreviewBox(), { w: nw, h: nh }, screenControlBoxes());
  screenFitInsets = frame.fit; screenPanInsets = frame.pan;
  const w = frame.w || pw, h = frame.h || ph;
  screenBaseW = w; screenBaseH = h;
  // Allow zooming a little past native 1:1 so text stays legible. A lighter
  // stream profile still gets 4x: blurry is fine when the point is to land a
  // finger on a small target, and the auto profile sharpens the frame in place.
  screenMaxScale = Math.max(4, Math.min(8, (nw / (w || 1)) * 1.3));
}
// The preview in page coordinates, and the controls that float over it.
function screenPreviewBox() {
  const preview = $('#screen-preview');
  const rect = preview.getBoundingClientRect?.() || { left: 0, top: 0 };
  const { w, h } = screenPreviewSize();
  return { left: rect.left || 0, top: rect.top || 0, width: w, height: h };
}
function screenControlBoxes() {
  const own = ['.screen-fabs', '#screen-workspaces', '#node-badge'].map(selector => {
    const element = $(selector);
    if (!element || element.hidden) return null;
    const rect = element.getBoundingClientRect?.();
    return rect && rect.width > 0 && rect.height > 0 ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
  }).filter(Boolean);
  // Buttons the owner moved are position:fixed on their own, outside the rail.
  return [...own, ...(controlLayout?.boxes() || []).map(({ left, top, width, height }) => ({ left, top, width, height }))];
}
// Omarchy Super shortcuts and the "Abrir terminal com Pi" preset
// (public/mobile-shortcuts.js). Each combo is one keyboard.combo action: the
// server presses and releases it in a single call, so nothing stays held.
const shortcuts = window.PonteShortcuts && $('#shortcut-host') ? window.PonteShortcuts.mountShortcuts($('#shortcut-host'), {
  send: async request => { if (!selectedMonitor()) throw new Error('Escolha um monitor antes.'); if (!await actionResult(request.type, { combo: request.combo, monitor: selectedMonitor().name })) throw new Error(t('Não foi possível concluir a ação.')); },
  openPreset: async request => {
    if ((request.node || '') !== targetNode) throw new Error('TARGET_CHANGED');
    const session = await (await api(request.path, { method: request.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request.body, ...devSessionSize() }) })).json();
    toast(t('Abrindo {title}…', { title: session.title }));
    terminalSessions.push(session); selectTerminal(session.id); terminalPaused = false; navigate('terminais');
  },
  target: () => connected && token ? { id: targetNode, name: targetName() || t('Este PC') } : null,
  storage: (() => { try { return localStorage; } catch { return null; } })(),
  onStatus: () => { const open = !($('#shortcut-palette')?.hidden ?? true); document.body.setAttribute('data-shortcuts-open', String(open)); if (open && !$('#screen-windows-panel').hidden) setWindowsPanel(false); },
}) : null;
$('#shortcut-host')?.addEventListener('click', () => document.body.setAttribute('data-shortcuts-open', String(!($('#shortcut-palette')?.hidden ?? true))));
function closeShortcuts() { if (!($('#shortcut-palette')?.hidden ?? true)) shortcuts?.close(); document.body.setAttribute('data-shortcuts-open', 'false'); }
// Editable spots of the phone's floating controls (public/mobile-control-layout.js).
const controlLayout = window.PonteControlLayout?.mount({
  layoutId: 'screen',
  t,
  window,
  document,
  floats: [
    { id: 'screen.scroll', element: $('#screen-scroll') },
    { id: 'screen.monitor', element: $('#screen-switch-monitor') },
    { id: 'screen.rotate', element: $('#screen-rotate') },
    { id: 'screen.keyboard', element: $('#screen-keyboard') },
    { id: 'screen.shortcuts', element: $('#shortcut-host'), label: () => `⌘ ${t("Atalhos")}` },
    { id: 'screen.dictate', element: $('#screen-dictate') },
  ].filter(item => item.element),
  lists: [{
    id: 'screen.keys',
    element: () => $('#screen-key-row .key-tail'),
    locked: KEY_HEAD,
    catalog: () => keyTailIds('screen', keyBarState.screen.ctx || 'desk', keyBarState.screen.menu || 0),
  }],
  avoid: () => [$('#bottom-nav'), $('#screen-composer:not([hidden])'), $('#screen-workspaces'), $('#node-badge')].filter(Boolean),
  onChange: ({ reason }) => {
    if (['save', 'cancel', 'reset'].includes(reason)) renderKeyBar('screen');
    requestAnimationFrame(applyScreenZoom);
  },
});
function centerScreenPan() {
  const bounds = screenPanBounds(screenPreviewBox(), screenScale > 1.001 ? screenPanInsets : screenFitInsets, screenBaseW * screenScale, screenBaseH * screenScale);
  screenPanX = centerPan(bounds.x);
  screenPanY = centerPan(bounds.y);
}
function clampScreenPan() {
  const bounds = screenPanBounds(screenPreviewBox(), screenPanInsets, screenBaseW * screenScale, screenBaseH * screenScale);
  screenPanX = clampPan(screenPanX, bounds.x);
  screenPanY = clampPan(screenPanY, bounds.y);
}
function applyScreenTransform() {
  const image = screenSurface();
  if (!screenBaseW) computeScreenBase();
  // Size styles trigger layout; only rewrite them when the fitted size changed.
  // The transform alone is handled by the compositor.
  const sizeKey = `${Math.round(screenBaseW)}x${Math.round(screenBaseH)}`;
  if (screenStyledSize !== sizeKey) {
    screenStyledSize = sizeKey;
    image.style.position = 'absolute'; image.style.left = '0'; image.style.top = '0';
    image.style.maxWidth = 'none'; image.style.maxHeight = 'none';
    image.style.width = `${Math.round(screenBaseW)}px`;
    image.style.height = `${Math.round(screenBaseH)}px`;
    image.style.transformOrigin = '0 0';
  }
  image.style.transform = `translate(${screenPanX}px, ${screenPanY}px) scale(${screenScale})`;
  screenZoomed = screenScale > 1.001;
  $('#screen-stage').classList.toggle('zoomed', screenZoomed);
}
function zoomScreenAround(nextScale, clientX, clientY) {
  const preview = $('#screen-preview');
  const rect = preview.getBoundingClientRect?.() || { left: 0, top: 0 };
  const { w: pw, h: ph } = screenPreviewSize();
  const px = (Number.isFinite(clientX) ? clientX - rect.left : pw / 2);
  const py = (Number.isFinite(clientY) ? clientY - rect.top : ph / 2);
  const s0 = screenScale || 1;
  const s1 = Math.max(1, Math.min(screenMaxScale, nextScale));
  if (s1 === s0) return;
  // Keep the point under the fingers fixed on screen: T1 = P - (P - T0)*(s1/s0).
  screenPanX = px - (px - screenPanX) * (s1 / s0);
  screenPanY = py - (py - screenPanY) * (s1 / s0);
  screenScale = s1;
  if (screenScale <= 1.001) { screenScale = 1; centerScreenPan(); }
  else clampScreenPan();
  applyScreenTransform();
}
function panScreen(dx, dy) {
  if (screenScale <= 1.001) return false;
  screenPanX += dx; screenPanY += dy;
  clampScreenPan(); applyScreenTransform();
  return true;
}
function sourceAspect(size) {
  const [w, h] = String(size || '').split('x').map(Number);
  return w > 0 && h > 0 ? w / h : 0;
}
function nativeScreenScale() {
  return (screenNaturalSize().w || screenBaseW) / (screenBaseW || 1);
}
function sendMonitorClick(pixel, button) {
  const monitor = selectedMonitor();
  if (!pixel || !monitor || !connected || !state?.capabilities?.mouse) return false;
  return action('mouse.clickAt', { monitor: monitor.name, x: pixel.x, y: pixel.y, button });
}
// A left tap also asks for the text-input baseline: the input context focused
// on the PC right before the click, and whether the click changed the active
// window. Resolves to { before, windowChanged } (before undefined when the PC
// could not tell: older server, no fcitx), or false when the click failed.
async function sendMonitorTap(pixel) {
  const monitor = selectedMonitor();
  if (!pixel || !monitor || !connected || !state?.capabilities?.mouse) return false;
  const result = await actionResult('mouse.clickAt', { monitor: monitor.name, x: pixel.x, y: pixel.y, button: 'left', textBaseline: true });
  if (!result) return false;
  const known = Object.prototype.hasOwnProperty.call(result, 'textBefore');
  return { before: known ? result.textBefore : undefined, windowChanged: known ? result.windowChanged !== false : true };
}
function reconcileLive() { if (liveWanted && !liveSession && screenIsVisible() && connected && state?.capabilities?.live && $('#monitor-select').value) startLive(); }
function sessionIsCurrent(session) { return liveSession === session && screenIsVisible(); }
function updateScreenButtons() {}
function setScreenStatus(mode,message = '') {
  screenMode = mode; screenStatusMessage = message;
  $('#screen-stage').setAttribute('data-screen-mode', mode);
  const labels = {idle:t("PRONTO"),connecting:t("CONECTANDO"),live:t("AO VIVO"),reconnecting:t("RECONECTANDO"),paused:t("PAUSADO"),snapshot:t("FOTO")};
  $('#live-badge').textContent = labels[mode] || t("PAUSADO");
  $('#live-badge').classList.toggle('live',mode === 'live');
  $('#live-dot').classList.toggle('active',mode === 'live');
  $('#live-overlay').hidden = !['connecting','reconnecting'].includes(mode);
  $('#live-overlay-text').textContent = mode === 'reconnecting' ? t("Reconectando ao monitor…") : t("Conectando ao monitor…");
  if (mode === 'live') $('#capture-time').textContent = t('Quadro às {time}',{time:new Date(lastScreenTimestamp).toLocaleTimeString(i18n.locale)});
  else if (mode === 'snapshot') $('#capture-time').textContent = t('Foto às {time} · imagem parada',{time:new Date(lastScreenTimestamp).toLocaleTimeString(i18n.locale)});
  else if (mode === 'paused') $('#capture-time').textContent = screenshotURL ? t("Último quadro · imagem parada") : t("Transmissão pausada");
  else if (mode === 'reconnecting') $('#capture-time').textContent = t("Sem novos quadros");
  else if (mode === 'connecting') $('#capture-time').textContent = t("Aguardando primeiro quadro");
  else $('#capture-time').textContent = t("Pronto para iniciar");
  i18n.write($('#live-note'),message || (mode === 'live' ? t('Ao vivo · {profile}. O ritmo depende da conexão e do monitor.',{profile:t(liveSession?.profileLabel || 'Equilibrado')}) : mode === 'paused' ? t("Transmissão pausada. Toque em iniciar para acompanhar novamente.") : mode === 'snapshot' ? t("Esta é uma foto. Inicie ao vivo para ver as mudanças do monitor.") : t("Veja as mudanças do monitor enquanto esta tela estiver aberta.")));
  $('#live-note').classList.toggle('error',mode === 'reconnecting');
  $('#live-note').hidden = mode === 'live' || mode === 'idle';
  if (mode !== 'live' && screenImageMonitor && screenImageMonitor !== $('#monitor-select').value) {
    $('#live-note').textContent = `Último quadro de ${screenImageMonitor}. ${message || ($('#monitor-select').value ? `Aguardando ${$('#monitor-select').value}.` : 'Escolha um monitor.')}`;
    $('#live-note').hidden = false;
  }
  updateScreenButtons();
  placeScreenStatus();
}
// Puts the HUD and the note where screenStatusPlacement says: inline styles
// only, reset first so each pass measures the labels at their CSS spot.
function placeScreenStatus() {
  const stage = $('#screen-stage'), hud = $('#screen-hud'), note = $('#live-note');
  if (!stage?.getBoundingClientRect || !hud || !note) return;
  for (const [element, names] of [[hud, ['top', 'width']], [note, ['bottom', 'right', 'width']]]) for (const name of names) element.style[name] = '';
  hud.removeAttribute('data-compact');
  const box = element => {
    if (!element || element.hidden || element.closest?.('[hidden]')) return null;
    if (window.getComputedStyle?.(element)?.display === 'none') return null;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
  };
  const hudBox = box(hud), noteBox = box(note);
  if (!hudBox && !noteBox) return;
  const rail = [...($('.screen-fabs')?.children || [])].map(box);
  const blockers = [...rail, box($('#screen-workspaces')), box($('#node-badge')), ...(controlLayout?.boxes() || [])].filter(Boolean);
  const measure = (element, names) => width => {
    element.style.width = `${Math.floor(width)}px`;
    if (names.includes('right')) element.style.right = 'auto';
    const height = element.getBoundingClientRect().height;
    for (const name of names) element.style[name] = '';
    return height;
  };
  // Compact: one row (styles.css), as wide as it needs up to maxWidth.
  const measureHudCompact = maxWidth => {
    hud.setAttribute('data-compact', '');
    hud.style.width = 'max-content';
    const rect = hud.getBoundingClientRect();
    hud.style.width = ''; hud.removeAttribute('data-compact');
    return rect.width <= maxWidth + 0.5 ? { width: rect.width, height: rect.height } : null;
  };
  const place = screenStatusPlacement({ area: box(stage), hud: hudBox, note: noteBox, blockers, measureHud: measure(hud, ['width']), measureNote: measure(note, ['width', 'right']), measureHudCompact });
  // Both are position:absolute: their offsets count from the offset parent's
  // padding box (inside its border).
  const parentBox = element => {
    const parent = element.offsetParent || element.parentElement;
    const rect = parent?.getBoundingClientRect?.() || { top: 0, height: 0 };
    const inner = Number(parent?.clientTop) || 0;
    return { top: rect.top + inner, height: Number(parent?.clientHeight) || Math.max(0, rect.height - 2 * inner) };
  };
  if (place.hud) {
    if (place.hud.compact) hud.setAttribute('data-compact', '');
    hud.style.top = `${Math.round(place.hud.top - parentBox(hud).top)}px`;
    if (place.hud.width) hud.style.width = `${Math.floor(place.hud.width)}px`;
  }
  if (place.note) {
    const frame = parentBox(note);
    note.style.bottom = `${Math.round(frame.top + frame.height - place.note.bottom)}px`;
    if (place.note.width) { note.style.width = `${Math.floor(place.note.width)}px`; note.style.right = 'auto'; }
  }
}
function applyScreenZoom() {
  placeScreenStatus();
  computeScreenBase();
  screenScale = Math.max(1, Math.min(screenMaxScale, screenScale));
  if (screenScale <= 1.001) { screenScale = 1; centerScreenPan(); } else clampScreenPan();
  applyScreenTransform();
}
// Kept for the snapshot 1:1 path: set an absolute scale around the preview centre.
function setScreenZoom(value, point) {
  computeScreenBase();
  zoomScreenAround(value, point && Number.isFinite(point.x) ? ($('#screen-preview').getBoundingClientRect?.().left || 0) + point.x : undefined,
                          point && Number.isFinite(point.y) ? ($('#screen-preview').getBoundingClientRect?.().top || 0) + point.y : undefined);
}
function showScreenImage(url,timestamp,monitor) {
  const oldURL = screenshotURL;
  screenshotURL = url; lastScreenTimestamp = timestamp;
  const image = $('#screen-image');
  image.src = url;
  // Per-frame DOM work stays at the src swap: labels only change with the
  // monitor, and geometry is handled by the load handler when the size changes.
  if (screenImageMonitor !== monitor) { screenImageMonitor = monitor; image.alt = t('Monitor {monitor}',{monitor}); $('#viewer-monitor-name').textContent = monitor; }
  if (image.hidden) { image.hidden = false; $('#screen-empty').hidden = true; }
  if (oldURL) URL.revokeObjectURL(oldURL);
}
function clearScreenImage() {
  if (screenshotURL) URL.revokeObjectURL(screenshotURL);
  showVideoCanvas(false); $('#screen-video').hidden = true;
  screenshotURL = null; lastScreenTimestamp = null; screenZoomed = false; screenScale = 1; screenPanX = screenPanY = 0; screenBaseW = screenBaseH = 0; screenImageMonitor = '';
  // Also forget the tracked source/styled sizes: otherwise switching to a
  // different monitor of the SAME resolution string skips the load-handler
  // recompute and draws the new frame at the previous fit.
  screenSourceSize = ''; screenStyledSize = '';
  $('#screen-image').removeAttribute('src'); $('#screen-image').hidden = true; $('#screen-empty').hidden = false;
  $('#screen-stage').classList.remove('zoomed'); updateScreenButtons();
}
function stopLive(message = '') {
  const session = liveSession;
  liveSession = null;
  if (session) {
    session.receiving = false; session.pendingFrame = null;
    session.controller?.abort();
    clearInterval(session.watchdog); clearTimeout(session.retryTimer);
    session.cancelRetry?.();
  }
  if (session || ['connecting','live','reconnecting'].includes(screenMode)) setScreenStatus(screenshotURL ? 'paused' : 'idle',message);
}
function cancelSnapshot() { snapshotRequest = null; }
function exitScreenFullscreen() {}
function leaveScreen() { resetRemoteInput(); stopLive(); cancelSnapshot(); closeScreenComposer(); markTextFocus(false); if (landscapeForced) requestOrientation('auto'); }
async function screenResponse(path,controller) {
  const requestToken = token;
  let response;
  try { response = await fetch(apiUrl(path),{headers:{'Accept-Language':i18n.locale,Authorization:`Bearer ${requestToken}`},signal:controller.signal,cache:'no-store'}); }
  catch (error) { if (error instanceof TypeError) throw new Error(t('Sem resposta do PC. Confira o Tailscale e a conexão.')); throw error; }
  if (!response.ok) {
    let message = t("Não foi possível abrir o monitor.");
    let details;
    try { details = await response.json(); message = details.error || message; } catch {}
    if (response.status === 401 && token === requestToken) {
      stopLive(); token = ''; connected = false;
      try { localStorage.removeItem(storageKey); } catch {}
      showPairing(); connectOverTailscale();
    }
    throw Object.assign(new Error(message),{status:response.status,errorCode:details?.errorCode,errorParameters:details?.errorParameters});
  }
  return response;
}
async function renderLiveFrames(session,attempt) {
  if (session.rendering) return;
  session.rendering = true;
  try {
    while (session.pendingFrame && sessionIsCurrent(session) && session.attempt === attempt && session.receiving) {
      const frame = session.pendingFrame; session.pendingFrame = null;
      const url = URL.createObjectURL(new Blob([frame.bytes],{type:'image/jpeg'}));
      const decoded = new Image(); decoded.src = url;
      try { await decoded.decode(); }
      catch { URL.revokeObjectURL(url); throw new Error(t("Não foi possível decodificar a imagem do monitor.")); }
      if (!sessionIsCurrent(session) || session.attempt !== attempt || !session.receiving) { URL.revokeObjectURL(url); return; }
      showScreenImage(url,frame.timestamp,session.monitor);
      session.hasFrame = true; session.failures = 0;
      // The status pass rewrites a dozen nodes; once live it only matters on change.
      if (screenMode !== 'live') setScreenStatus('live');
    }
  } catch(error) {
    if (sessionIsCurrent(session) && session.attempt === attempt) { session.error = error; session.controller?.abort(); }
  } finally { session.rendering = false; }
}
async function runLiveSession(session) {
  while (sessionIsCurrent(session)) {
    session.attempt += 1;
    const attempt = session.attempt;
    const refreshing = session.refreshing;
    session.refreshing = false;
    session.controller = new AbortController(); session.error = null; session.receiving = false;
    session.pendingFrame = null; session.lastReceived = Date.now();
    if (!refreshing || !session.hasFrame) setScreenStatus(session.attempt > 1 ? 'reconnecting' : 'connecting');
    session.watchdog = setInterval(() => {
      if (sessionIsCurrent(session) && Date.now()-session.lastReceived > 6000 && screenMode === 'live') setScreenStatus('reconnecting',t("Aguardando novos quadros do monitor…"));
      if (sessionIsCurrent(session) && Date.now()-session.lastReceived > 18000) { session.error = new Error(t("O monitor ficou sem enviar imagens.")); session.controller.abort(); }
      // Switching profile is a refresh: the stream reopens with new parameters
      // and keeps the last frame on screen instead of showing "reconnecting".
      const next = sessionIsCurrent(session) && session.receiving && session.attempt === attempt ? session.adapter?.evaluate(session.fps) : null;
      if (next) { applyLiveProfile(session, next); session.refreshing = true; session.controller.abort(); }
      // Handed over from the video: back to it once the JPEG frames show the link has room.
      if (session.legible && sessionIsCurrent(session) && session.receiving && session.attempt === attempt && Date.now() - session.windowAt >= 3000) {
        const kbps = jpegLinkKbps(session.windowBytes, Date.now() - session.windowAt, session.windowCapture);
        session.windowAt = Date.now(); session.windowBytes = 0; session.windowCapture = 0;
        if (autoChooser.jpeg(kbps) === 'video') setTimeout(() => { if (sessionIsCurrent(session)) startLive(); }, 0);
      }
    },1000);
    try {
      const response = await screenResponse(liveStreamPath(session),session.controller);
      if (!sessionIsCurrent(session)) return;
      const contentType = response.headers.get('content-type') || '';
      if (!/^multipart\/x-mixed-replace\b/i.test(contentType)) throw Object.assign(new Error(t("O PC não ofereceu uma transmissão compatível.")),{status:415});
      const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
      if (!boundary || !response.body) throw new Error(t("Resposta de transmissão incompleta."));
      session.receiving = true;
      session.windowAt = Date.now(); session.windowBytes = 0; session.windowCapture = 0;
      const parser = new MjpegParser((bytes,timestamp,captureMs) => {
        if (!sessionIsCurrent(session) || session.attempt !== attempt) return;
        session.windowBytes += bytes.length;
        if (Number.isFinite(captureMs) && captureMs > 0) session.windowCapture += captureMs;
        session.adapter?.frame(captureMs);
        session.lastReceived = Date.now(); session.pendingFrame = {bytes,timestamp};
        renderLiveFrames(session,attempt);
      },boundary[1] || boundary[2]);
      const reader = response.body.getReader();
      try {
        while (sessionIsCurrent(session)) {
          const {done,value} = await reader.read();
          if (done) break;
          parser.push(value);
        }
      } finally { session.receiving = false; reader.cancel().catch(() => {}); }
      if (sessionIsCurrent(session)) throw new Error(t("A transmissão foi interrompida."));
    } catch(error) {
      if (!sessionIsCurrent(session)) return;
      session.receiving = false; session.pendingFrame = null;
      if (session.refreshing || refreshing) { session.refreshing = false; session.failures = 0; continue; }
      if ([400,401,403,404,415].includes(error.status)) { liveWanted = false; stopLive(error); toast(error,true); return; }
      session.failures += 1;
      // The PC restarting or a mobile hand-over used to end the stream after
      // five misses, leaving a still frame with no way back but leaving the
      // page. While the screen is open, keep trying at a gentle pace instead.
      const lighter = session.adapter?.stall();
      if (lighter) applyLiveProfile(session, lighter);
      const delay = Math.min(5000,1000*2**Math.min(session.failures-1,3));
      session.retryDelay = delay;
      setScreenStatus('reconnecting',t('{message} Tentando novamente em {seconds}s.',{message:t(session.error?.message || 'Conexão interrompida.'),seconds:delay/1000}));
      await new Promise(resolve => { session.cancelRetry = resolve; session.retryTimer = setTimeout(resolve,delay); });
      session.cancelRetry = null;
    } finally { clearInterval(session.watchdog); }
  }
}
// ---- native video: H.264 over /api/rd -------------------------------------
// The PC encodes the monitor at its own resolution, up to 60 fps, on the GPU
// (the same stream the computers get); the phone decodes it in hardware with
// WebCodecs and draws it on a canvas that zooms and pans like the JPEG frames.
// Touches still go through the desktop actions. JPEG stays the fallback: no
// WebCodecs, a PC without the video, or another device holding it.
const VIDEO_HEADER_BYTES = 16;
// A socket that has not even opened in VIDEO_OPEN_MS is a link that does not
// carry it (a proxy holding the upgrade): the JPEG frames should not wait the
// full VIDEO_FIRST_FRAME_MS, which is for an encoder that is starting.
const VIDEO_ACK_MS = 50, VIDEO_KEYFRAME_ASK_MS = 3000, VIDEO_OPEN_MS = 3000, VIDEO_FIRST_FRAME_MS = 9000, VIDEO_RETRIES = 3;
let videoBlockedUntil = 0;
const autoChooser = createAutoChooser();
const videoSupported = () => typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function' && typeof WebSocket === 'function';
function videoSocketUrl() {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${apiUrl('/rd')}`;
}
function parseVideoUnit(buffer, littleEndian) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength <= VIDEO_HEADER_BYTES) return null;
  const view = new DataView(buffer);
  if (view.getUint8(0) !== 1) return null;
  return { key: (view.getUint8(1) & 1) === 1, seq: view.getUint32(4, littleEndian), data: new Uint8Array(buffer, VIDEO_HEADER_BYTES) };
}
// The header's byte order is not fixed: a send time that is only a plausible epoch in little endian says so.
function videoLittleEndian(buffer) {
  const view = new DataView(buffer), now = Date.now();
  const plausible = ms => Number.isFinite(ms) && Math.abs(ms - now) < 864e5;
  return !plausible(view.getFloat64(8, false)) && plausible(view.getFloat64(8, true));
}
function showVideoCanvas(on) {
  if (screenCanvasOn === on) return;
  screenCanvasOn = on;
  $('#screen-video').hidden = !on;
  $('#screen-image').hidden = on || !$('#screen-image').getAttribute('src');
  if (on) $('#screen-empty').hidden = true;
  screenSourceSize = ''; screenStyledSize = '';
}
function startVideoLive(session) {
  session.kind = 'video';
  session.controller = new AbortController();
  const video = { socket: null, opened: false, decoder: null, config: null, littleEndian: null, waitingKey: true, link: 'lan', fps: 60,
    ackSeq: 0, ackSent: 0, ackTimer: 0, lastAckAt: -Infinity, keyAskedAt: -Infinity, drawn: 0, bytes: 0, drops: 0, rtt: null, statsAt: performance.now(), retries: 0 };
  session.video = video;
  // Only Auto trades the video for a sharper JPEG; Native is the person's choice.
  const auto = !!LIVE_PROFILES[$('#live-quality').value]?.auto;
  if (auto) autoChooser.start();
  const current = () => sessionIsCurrent(session) && session.video === video;
  const send = message => { if (video.socket?.readyState === 1) video.socket.send(JSON.stringify(message)); };
  const fallBack = (reason, blockMs = 0) => {
    if (!current()) return;
    if (blockMs) videoBlockedUntil = Date.now() + blockMs;
    teardown();
    session.video = null;
    if (reason) toast(reason);
    startJpegLive(session);
  };
  // The video stayed under the monitor's width: JPEG Sharp until the link shows room.
  const handOver = () => {
    if (!current()) return;
    teardown();
    session.video = null;
    startJpegLive(session, true);
  };
  function teardown() {
    clearTimeout(video.ackTimer); clearInterval(session.watchdog); clearTimeout(session.retryTimer);
    const socket = video.socket; video.socket = null;
    if (socket) { try { socket.close(1000); } catch {} }
    if (video.decoder && video.decoder.state !== 'closed') { try { video.decoder.close(); } catch {} }
    video.decoder = null;
  }
  session.controller.signal.addEventListener('abort', teardown, { once: true });
  function sendAck() {
    video.ackTimer = 0;
    if (video.ackSeq === video.ackSent) return;
    video.lastAckAt = performance.now(); video.ackSent = video.ackSeq;
    send({ t: 'ack', seq: video.ackSeq, rx: video.ackRx });
  }
  // The arrival time rides along in the page's own clock: the server reads the
  // link's capacity from the gradient between consecutive arrivals, where the
  // offset between the two clocks cancels.
  function acknowledge(seq, rx) {
    if (!(seq > video.ackSeq)) return;
    video.ackSeq = seq; video.ackRx = rx;
    if (video.ackTimer) return;
    const wait = video.lastAckAt + VIDEO_ACK_MS - performance.now();
    if (wait <= 0) sendAck(); else video.ackTimer = setTimeout(sendAck, wait);
  }
  function askKeyframe() {
    const now = performance.now();
    if (now - video.keyAskedAt < VIDEO_KEYFRAME_ASK_MS) return;
    video.keyAskedAt = now;
    send({ t: 'keyframe' });
  }
  async function configure(codec) {
    const base = { codec, optimizeForLatency: true };
    let config = { ...base, hardwareAcceleration: 'prefer-hardware' };
    try { if (!(await VideoDecoder.isConfigSupported(config)).supported) config = { ...base, hardwareAcceleration: 'no-preference' }; }
    catch { config = { ...base, hardwareAcceleration: 'no-preference' }; }
    try { if (!(await VideoDecoder.isConfigSupported(config)).supported) { fallBack(t('Este aparelho não decodifica o vídeo do PC. Usando imagens.'), 10 * 60000); return; } }
    catch { fallBack(t('Este aparelho não decodifica o vídeo do PC. Usando imagens.'), 10 * 60000); return; }
    if (!current()) return;
    if (video.decoder && video.decoder.state !== 'closed') { try { video.decoder.close(); } catch {} }
    const decoder = new VideoDecoder({
      output: frame => { if (current() && video.decoder === decoder) draw(frame); else frame.close(); },
      error: () => { if (video.decoder !== decoder) return; video.decoder = null; video.waitingKey = true; askKeyframe(); if (current() && video.config) configure(video.config.codec); },
    });
    decoder.configure(config);
    video.decoder = decoder; video.config = config; video.waitingKey = true;
  }
  function draw(frame) {
    const canvas = $('#screen-video');
    const width = frame.displayWidth, height = frame.displayHeight;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; video.context = null; }
    if (!video.context) video.context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    video.context.drawImage(frame, 0, 0, width, height);
    frame.close();
    video.drawn++;
    const first = !screenCanvasOn;
    showVideoCanvas(true);
    if (first || screenSourceSize !== `${width}x${height}`) screenSourceResized(`${width}x${height}`);
    lastScreenTimestamp = Date.now();
    session.lastReceived = Date.now(); session.hasFrame = true; session.failures = 0; video.retries = 0;
    if (screenImageMonitor !== session.monitor) { screenImageMonitor = session.monitor; $('#viewer-monitor-name').textContent = session.monitor; }
    if (screenMode !== 'live') setScreenStatus('live');
    if (auto && autoChooser.video(video.native) === 'jpeg') setTimeout(handOver, 0);
  }
  function unit(buffer) {
    if (video.littleEndian === null && buffer.byteLength > VIDEO_HEADER_BYTES) video.littleEndian = videoLittleEndian(buffer);
    const chunk = parseVideoUnit(buffer, video.littleEndian);
    if (!chunk) return;
    video.bytes += buffer.byteLength;
    acknowledge(chunk.seq, Date.now());
    const decoder = video.decoder;
    if (!decoder || decoder.state !== 'configured') { video.waitingKey = true; if (!chunk.key) { video.drops++; askKeyframe(); } return; }
    // A late frame is dropped until the next keyframe; outside the LAN frames arrive in bursts, so only a second of them is late.
    const limit = video.link === 'wan' ? Math.max(2, Math.round(video.fps)) : 2;
    const late = decoder.decodeQueueSize > limit;
    if (!chunk.key) {
      if (video.waitingKey || late) { video.waitingKey = true; video.drops++; askKeyframe(); return; }
    } else if (late) {
      video.drops += decoder.decodeQueueSize;
      decoder.reset(); decoder.configure(video.config);
    }
    video.waitingKey = false;
    decoder.decode(new EncodedVideoChunk({ type: chunk.key ? 'key' : 'delta', timestamp: chunk.seq, data: chunk.data }));
  }
  function message(text) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'ready') {
      video.fps = Number(m.fps) || video.fps;
      const resized = video.readyWidth !== m.width || video.readyHeight !== m.height;
      video.readyWidth = m.width; video.readyHeight = m.height;
      const monitor = Array.isArray(m.monitors) ? m.monitors.find(item => item && item.name === m.monitor) : null;
      video.native = !(Number(monitor?.width) > Number(m.width));
      if (!video.decoder || !video.config || video.config.codec !== m.codec || resized) configure(m.codec || 'avc1.640034');
      else video.waitingKey = true;
    } else if (m.t === 'link') video.link = m.mode === 'wan' ? 'wan' : 'lan';
    else if (m.t === 'pong' && typeof m.c === 'number') video.rtt = Date.now() - m.c;
    // Another device took the video (the notebook's remote desktop): leave it there.
    else if (m.t === 'taken') fallBack(t('Outro aparelho está com o vídeo deste PC. Usando imagens.'), 60000);
    else if (m.t === 'error') fallBack('', 5 * 60000);
  }
  function connect() {
    const socket = new WebSocket(videoSocketUrl());
    socket.binaryType = 'arraybuffer';
    video.socket = socket;
    video.littleEndian = null; video.ackSeq = 0; video.ackSent = 0; video.waitingKey = true;
    socket.addEventListener('open', () => {
      if (video.socket !== socket) return;
      video.opened = true;
      send({ t: 'hello', v: 1, token, maxFps: 60, caps: { ack: true, key: true }, monitor: session.monitor, input: false });
      send({ t: 'ping', c: Date.now() });
    });
    socket.addEventListener('message', event => { if (video.socket !== socket || !current()) return; if (typeof event.data === 'string') message(event.data); else unit(event.data); });
    socket.addEventListener('close', () => {
      if (video.socket !== socket || !current()) return;
      video.socket = null;
      // Never drew: this PC or this link does not carry the video; the JPEG frames do.
      if (!video.drawn) { fallBack('', 5 * 60000); return; }
      if (++video.retries > VIDEO_RETRIES) { fallBack(''); return; }
      const delay = 1000 * video.retries;
      session.retryDelay = delay;
      setScreenStatus('reconnecting', t('{message} Tentando novamente em {seconds}s.', { message: t('Conexão interrompida.'), seconds: delay / 1000 }));
      session.retryTimer = setTimeout(() => { if (current()) connect(); }, delay);
    });
  }
  session.lastReceived = Date.now();
  const startedAt = Date.now();
  setScreenStatus('connecting');
  session.watchdog = setInterval(() => {
    if (!current()) return;
    const now = performance.now(), elapsed = (now - video.statsAt) / 1000;
    video.statsAt = now;
    send({ t: 'ping', c: Date.now() });
    send({ t: 'stats', fps: Math.round(video.drawn / elapsed), kbps: Math.round(video.bytes * 8 / 1000 / elapsed), rtt: video.rtt, queue: video.decoder?.decodeQueueSize || 0, drops: video.drops });
    video.drawn = 0; video.bytes = 0; video.drops = 0;
    if (!session.hasFrame && Date.now() - startedAt > (video.opened ? VIDEO_FIRST_FRAME_MS : VIDEO_OPEN_MS)) { fallBack('', 5 * 60000); return; }
    if (session.hasFrame && Date.now() - session.lastReceived > 6000 && screenMode === 'live') setScreenStatus('reconnecting', t("Aguardando novos quadros do monitor…"));
  }, 1000);
  connect();
}
// sharp: Auto handed over from a video under the native width (or is still
// waiting to go back to it): JPEG Sharp at whatever rate the link carries.
function startJpegLive(session, sharp = false) {
  session.kind = 'jpeg';
  showVideoCanvas(false);
  const choice = LIVE_PROFILES[$('#live-quality').value] ? $('#live-quality').value : 'auto';
  if (sharp) { session.adapter = null; session.legible = true; applyLiveProfile(session, 'sharp'); session.profileLabel = `${t('Automático')} · ${t(LIVE_PROFILES.sharp.label)}`; }
  else if (LIVE_PROFILES[choice].auto || LIVE_PROFILES[choice].video) { session.adapter = newLiveAdapter(); applyLiveProfile(session, session.adapter.profile); }
  else applyLiveProfile(session, choice);
  runLiveSession(session);
}
function startLive() {
  if (!screenIsVisible() || !connected || !state?.capabilities?.live) { toast(t("Transmissão indisponível. Confira a conexão com o PC."),true); return; }
  const monitor = $('#monitor-select').value;
  if (!monitor) return;
  stopLive(); cancelSnapshot();
  const choice = LIVE_PROFILES[$('#live-quality').value] ? $('#live-quality').value : 'auto';
  // A Windows machine (backend/windows.mjs) only sends JPEG frames.
  const wantsVideo = (LIVE_PROFILES[choice].auto || LIVE_PROFILES[choice].video) && state?.os !== 'windows' && videoSupported() && Date.now() >= videoBlockedUntil;
  if (wantsVideo && LIVE_PROFILES[choice].auto && autoChooser.mode === 'jpeg') {
    const session = {monitor,attempt:0,failures:0,hasFrame:false,rendering:false,pendingFrame:null,region:null,refreshing:false,adapter:null};
    liveSession = session;
    startJpegLive(session, true);
    return;
  }
  if (wantsVideo) {
    const session = {monitor,attempt:0,failures:0,hasFrame:false,rendering:false,pendingFrame:null,region:null,refreshing:false,adapter:null,profileLabel:'Nativo · vídeo até 60 quadros/s'};
    liveSession = session;
    startVideoLive(session);
    return;
  }
  const session = {monitor,attempt:0,failures:0,hasFrame:false,rendering:false,pendingFrame:null,region:null,refreshing:false,adapter:null};
  if (LIVE_PROFILES[choice].auto) { session.adapter = newLiveAdapter(); applyLiveProfile(session, session.adapter.profile); }
  else applyLiveProfile(session, choice);
  liveSession = session;
  runLiveSession(session);
}
$('#monitor-select').addEventListener('change',() => {
  const restart = !!liveSession || liveWanted || screenIsVisible();
  savePreference(monitorKey(),$('#monitor-select').value);
  screenScale = 1; screenPanX = screenPanY = 0;
  stopLive(); cancelSnapshot();
  $('#viewer-monitor-name').textContent = screenImageMonitor || $('#monitor-select').value || t("Monitor do PC");
  $('#screen-monitor-select').value = $('#monitor-select').value;
  chosenWorkspace = 'all';
  renderScreenHead(); renderScreenWorkspaces(); renderWindows();
  setScreenStatus('idle');
  if (restart) startLive();
});
// grim scales on the CPU, so the sharp profile streams native pixels at a
// lower JPEG quality and is both faster and crisper than a downscaled frame.
// q40 is ~10% smaller than q50 on a desktop with the same look (PSNR -1 dB).
const LIVE_PROFILES = {
  auto:{auto:true,label:'Automático'},
  native:{video:true,label:'Nativo · vídeo até 60 quadros/s'},
  sharp:{fps:15,scale:1,quality:40,label:'Nítido · até 15 quadros/s'},
  balanced:{fps:10,scale:0.5,quality:65,label:'Equilibrado · até 10 quadros/s'},
  light:{fps:8,scale:0.35,quality:55,label:'Leve · até 8 quadros/s'},
};
$('#live-quality').value = LIVE_PROFILES[savedPreference('ponte-quality','auto')] ? savedPreference('ponte-quality','auto') : 'auto';
$('#live-quality').addEventListener('change',() => { savePreference('ponte-quality',$('#live-quality').value); if (liveSession) startLive(); });
$('#screen-image').addEventListener('load',() => {
  const image = $('#screen-image');
  if (!screenCanvasOn) screenSourceResized(`${image.naturalWidth}x${image.naturalHeight}`);
});
function screenSourceResized(size) {
  // A new monitor/source resets zoom; live frames keep the current zoom & pan.
  // Measuring layout on every frame is what made the phone stutter, so the
  // base size is only recomputed when the source changed (viewport changes
  // arrive through syncRemoteViewport → applyScreenZoom).
  if (size !== screenSourceSize) {
    // The auto quality profile changes the frame resolution while the aspect
    // stays the same: that is the same monitor, so a pinch the user just made
    // must survive it. Only a different shape (another monitor) resets.
    const sameShape = sourceAspect(screenSourceSize) > 0 && Math.abs(sourceAspect(screenSourceSize) - sourceAspect(size)) < 0.01;
    screenSourceSize = size;
    computeScreenBase();
    if (sameShape) { screenScale = Math.max(1, Math.min(screenMaxScale, screenScale)); if (screenScale <= 1.001) { screenScale = 1; centerScreenPan(); } else clampScreenPan(); }
    else { screenScale = 1; screenPanX = screenPanY = 0; centerScreenPan(); }
    applyScreenTransform();
  }
  else if (!screenBaseW) applyScreenZoom();
}
window.addEventListener('resize',applyScreenZoom);
if (window.ResizeObserver) {
  const observer = new window.ResizeObserver(applyScreenZoom);
  // The controls too: the free area changes when buttons hide (typing bar),
  // the workspace strip fills in, or the rail turns into a row.
  for (const selector of ['#screen-preview', '.screen-fabs', '#screen-workspaces']) { const element = $(selector); if (element) observer.observe(element); }
}
const screenPointers = new Map();
const screenPreview = $('#screen-preview');
let pinchDistance = 0;
let pinchMid = null;
let scrollAt = null;
let screenGesture = { pinch: false, panned: false, twoFinger: false, moved: false, anchor: null };
const pointerDistance = () => { const [a,b] = [...screenPointers.values()]; return a && b ? Math.hypot(a.x-b.x,a.y-b.y) : 0; };
function imageLocalPoint(clientX, clientY) {
  const rect = screenSurface().getBoundingClientRect?.() || { left: 0, top: 0 };
  return { x: clientX - rect.left, y: clientY - rect.top };
}
function monitorPixelAt(clientX, clientY) {
  const layout = mappingLayout();
  if (!layout) return null;
  const local = imageLocalPoint(clientX, clientY);
  return mapTouchToMonitorPixel(local.x, local.y, layout);
}
// Quiet variant of action(): no toast, no state poll. Used for keystrokes and
// drag movement, which are frequent and self-evident on the PC screen.
async function quietAction(type, payload = {}) {
  return !!await quietActionResult(type, payload);
}
async function quietActionResult(type, payload = {}) {
  if (!connected) return false;
  try {
    const response = await api('/action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({type,...payload}) });
    return await response.json();
  }
  catch { return false; }
}

// ---- Direct touch: the image is the monitor. One mode, phone gestures only.
// Tap = click. Long press then lift = right click. Long press then move = drag
// with the button held. Pinch = zoom. One finger while zoomed = pan. Two
// fingers together = scroll the PC (pan while zoomed). Hold one finger still,
// then drag another = scroll under the held finger, zoomed or not; it never
// clicks or drags.
const hold = { timer: null, held: false, dragging: false, semantic: false, lastMove: 0, lastLease: 0, generation: 0, windowAddress: '', capturePromise: null, workspaceId: null };
function clearHold() { clearTimeout(hold.timer); hold.timer = null; hold.held = false; }
function renderWorkspaceDropShelf(currentId) {
  const shelf = $('#workspace-drop-shelf');
  const ids = workspaceDropTargetIds(window.PonteScreenContext.workspaces(state, selectedMonitor()?.name), currentId);
  $('#workspace-drop-targets').innerHTML = ids.map(id => `<button type="button" role="option" class="workspace-drop-target ${id === currentId ? 'current' : ''}" data-drop-workspace="${id}" aria-selected="false" aria-label="${escaped(t('Mover janela para área {workspace}',{workspace:id}))}">${id}</button>`).join('');
  shelf.hidden = false;
  $('#screen-preview').classList.add('workspace-drop-active');
}
function hideWorkspaceDropShelf() {
  $('#workspace-drop-shelf').hidden = true;
  $('#screen-preview').classList.remove('workspace-drop-active');
  hold.workspaceId = null;
}
function workspaceDropTargetAt(clientX, clientY) {
  let selected = null;
  for (const target of $$('[data-drop-workspace]', $('#workspace-drop-targets'))) {
    const rect = target.getBoundingClientRect?.();
    const inside = rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
    target.classList.toggle('active', inside);
    target.setAttribute('aria-selected', String(inside));
    if (inside && !target.classList.contains('current')) selected = Number(target.dataset.dropWorkspace);
  }
  hold.workspaceId = selected;
  return selected;
}
async function beginHoldDrag(pixel, semantic = true) {
  const monitor = selectedMonitor();
  if (hold.dragging || !monitor || !pixel || !connected || !state?.capabilities?.mouse) return;
  const generation = ++hold.generation;
  hold.dragging = true; hold.semantic = semantic; hold.lastLease = Date.now(); hold.windowAddress = '';
  $('#drag-indicator').hidden = false;
  if (semantic) renderWorkspaceDropShelf(state?.activeWindow?.workspace?.id);
  // Long-press drag = move the window (Super+drag in Hyprland); a plain
  // one-finger drag stays a mouse drag inside the window's contents.
  const capture = quietActionResult('mouse.dragStartAt', { monitor: monitor.name, x: pixel.x, y: pixel.y, ...(semantic ? { modifier: 'super' } : {}) });
  hold.capturePromise = capture;
  const result = await capture;
  if (generation !== hold.generation || !hold.dragging) return;
  if (!result) { endHoldDrag(); return; }
  if (semantic) {
    hold.windowAddress = result.window?.address || '';
    renderWorkspaceDropShelf(result.window?.workspace?.id);
  }
}
function moveHoldDrag(pixel) {
  const monitor = selectedMonitor();
  if (!hold.dragging || !monitor || !pixel) return;
  const now = Date.now();
  if (now - hold.lastMove < 35) return;
  hold.lastMove = now;
  quietAction('mouse.moveTo', { monitor: monitor.name, x: pixel.x, y: pixel.y });
  // The server auto-releases a held button after 1.8 s; renew while dragging.
  if (now - hold.lastLease > 600) { hold.lastLease = now; quietAction('mouse.drag', { pressed: true }); }
}
function endHoldDrag() {
  if (!hold.dragging) { hideWorkspaceDropShelf(); return Promise.resolve(false); }
  hold.dragging = false; hold.semantic = false; hold.generation++;
  $('#drag-indicator').hidden = true;
  hideWorkspaceDropShelf();
  return connected ? quietAction('mouse.drag', { pressed: false }) : Promise.resolve(false);
}
// A brief ring where the finger landed, so the user sees which point became
// the click (the fingertip hides it) without looking for the PC cursor.
let tapMarkerTimer = 0;
function showTapMarker(clientX, clientY, kind) {
  const marker = $('#tap-marker');
  const rect = screenPreview.getBoundingClientRect?.() || { left: 0, top: 0 };
  marker.style.left = `${clientX - rect.left}px`; marker.style.top = `${clientY - rect.top}px`;
  marker.setAttribute('data-kind', kind);
  marker.hidden = false; marker.classList.remove('show'); void marker.offsetWidth; marker.classList.add('show');
  clearTimeout(tapMarkerTimer); tapMarkerTimer = setTimeout(() => { marker.hidden = true; marker.classList.remove('show'); }, 450);
}
function resetScreenGesture() {
  clearHold();
  const ids = [...screenPointers.keys()];
  screenPointers.clear();
  for (const id of ids) { if (screenPreview.hasPointerCapture?.(id)) screenPreview.releasePointerCapture(id); }
  screenGesture = { pinch: false, panned: false, twoFinger: false, moved: false, anchor: null };
  pinchMid = null; pinchDistance = 0; scrollAt = null;
  endHoldDrag();
}
// The next scroll request carries this point once, so the PC moves its pointer
// there and the wheel reaches the window under the finger.
function anchorScroll(pixel) {
  const monitor = selectedMonitor();
  scrollAt = monitor && pixel ? { monitor: monitor.name, x: pixel.x, y: pixel.y } : null;
}
function queueScroll(dy) {
  if (!connected || !state?.capabilities?.mouse) return;
  // Direct touch: the content follows the finger. A finger moving up shows
  // later text (wheel down, negative REL_WHEEL through ydotool).
  moveQueue.scroll += dy / 7;
  if (!movementTimer) movementTimer = setInterval(flushMovement,35);
}
function stopPointerMoves() {
  clearInterval(movementTimer); movementTimer = null;
  flushMovement();
}
screenPreview.addEventListener('pointerdown',event => {
  // A live video session may never have shown a JPEG frame: the canvas is the picture then.
  if (!(screenshotURL || screenCanvasOn) || event.target.closest('button')) return;
  if (event.button > 0) return;
  dismissScreenMessages();
  // A still frame is not the PC: clicking on it would land on whatever the
  // desktop shows now. Use the tap to bring the stream back instead.
  if (screenMode !== 'live') {
    event.preventDefault?.();
    if (!liveSession) { liveWanted = true; startLive(); }
    toast(t("A imagem está parada. Reconectando ao monitor…"));
    return;
  }
  // Keeping default focus behaviour off means the phone keyboard, once open
  // for a text field, stays open while you tap around the screen.
  event.preventDefault?.();
  screenPreview.setPointerCapture?.(event.pointerId);
  screenPointers.set(event.pointerId,{x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY,started:Date.now(),moved:false});
  const touched = monitorPixelAt(event.clientX, event.clientY), touchedMonitor = selectedMonitor();
  if (touched && touchedMonitor) lastScreenTouch = { monitor: touchedMonitor.name, x: touched.x, y: touched.y };
  if (screenPointers.size === 1) {
    screenGesture = { pinch: false, panned: false, twoFinger: false, moved: false, anchor: null };
    pinchMid = null; pinchDistance = 0;
    clearHold();
    hold.timer = setTimeout(() => {
      hold.timer = null;
      const pointer = screenPointers.get(event.pointerId);
      if (pointer && !pointer.moved && screenPointers.size === 1) { hold.held = true; try { navigator.vibrate?.(12); } catch {} }
    },LONG_PRESS_MS);
  } else {
    const [firstId, first] = screenPointers.entries().next().value;
    const anchored = screenGesture.anchor === firstId || (!screenGesture.twoFinger && !first.moved && Date.now() - first.started >= ANCHOR_SCROLL_MS);
    screenGesture.twoFinger = true;
    clearHold(); endHoldDrag();
    if (anchored && !screenGesture.pinch && screenGesture.anchor !== firstId) {
      screenGesture.anchor = firstId;
      anchorScroll(monitorPixelAt(first.startX, first.startY));
      showTapMarker(first.startX, first.startY, 'scroll');
    }
    const [a,b] = [...screenPointers.values()];
    pinchMid = { x: (a.x+b.x)/2, y: (a.y+b.y)/2 };
    pinchDistance = pointerDistance();
  }
});
screenPreview.addEventListener('pointermove',event => {
  const before = screenPointers.get(event.pointerId);
  if (!before) return;
  const dx = event.clientX-before.x, dy = event.clientY-before.y;
  if (Math.hypot(event.clientX-before.startX,event.clientY-before.startY) > SCREEN_GESTURE_SLOP) { before.moved = true; screenGesture.moved = true; }
  screenPointers.set(event.pointerId,{...before,x:event.clientX,y:event.clientY});
  if (screenGesture.anchor !== null && screenPointers.has(screenGesture.anchor)) {
    screenGesture.panned = true;
    if (screenPointers.size >= 2 && event.pointerId !== screenGesture.anchor) queueScroll(dy);
  } else if (screenPointers.size >= 2) {
    const [a,b] = [...screenPointers.values()];
    const midX = (a.x+b.x)/2, midY = (a.y+b.y)/2;
    const distance = pointerDistance();
    const factor = pinchDistance > 0 ? distance/pinchDistance : 1;
    const prevMid = pinchMid || { x: midX, y: midY };
    if (screenGesture.pinch || Math.abs(factor-1) > 0.02) {
      screenGesture.pinch = true;
      if (screenZoomed) panScreen(midX-prevMid.x, midY-prevMid.y);
      zoomScreenAround(screenScale*factor, midX, midY);
    } else if (screenZoomed) {
      screenGesture.panned = true;
      panScreen(midX-prevMid.x, midY-prevMid.y);
    } else {
      if (!screenGesture.panned) anchorScroll(monitorPixelAt(prevMid.x, prevMid.y));
      screenGesture.panned = true;
      queueScroll(midY - prevMid.y);
    }
    pinchMid = { x: midX, y: midY };
    pinchDistance = distance;
  } else if (!screenGesture.twoFinger) {
    if (hold.held || hold.dragging) {
      if (!hold.dragging && before.moved) { beginHoldDrag(monitorPixelAt(before.startX, before.startY)); event.preventDefault?.(); return; }
      if (hold.dragging) {
        const workspaceId = hold.semantic ? workspaceDropTargetAt(event.clientX, event.clientY) : null;
        if (!workspaceId) moveHoldDrag(monitorPixelAt(event.clientX, event.clientY));
      }
    } else if (before.moved) {
      if (hold.timer) clearHold();
      if (screenZoomed) { screenGesture.panned = true; panScreen(dx, dy); }
      else { beginHoldDrag(monitorPixelAt(before.startX, before.startY), false); event.preventDefault?.(); return; }
    }
  }
  event.preventDefault?.();
});
async function finishScreenPointer(event) {
  const pointer = screenPointers.get(event.pointerId);
  screenPointers.delete(event.pointerId);
  if (!pointer) return;
  if (screenPointers.size > 0) { pinchDistance = 0; pinchMid = null; return; }
  pinchMid = null;
  stopPointerMoves();
  const wasHeld = hold.held, wasDragging = hold.dragging, wasSemantic = hold.semantic;
  // Cancellation/lost capture must only release the held button. It can never
  // become a semantic drop, even if its last coordinates crossed the shelf.
  const workspaceId = wasDragging && wasSemantic && event.type === 'pointerup' ? workspaceDropTargetAt(event.clientX, event.clientY) : null;
  const capturedAddress = hold.windowAddress;
  const capturePromise = hold.capturePromise;
  clearHold();
  if (wasDragging) {
    await endHoldDrag();
    if (!wasSemantic) { hold.capturePromise = null; hold.windowAddress = ''; return; }
    const captured = capturePromise ? await capturePromise : null;
    const address = capturedAddress || captured?.window?.address || '';
    hold.capturePromise = null; hold.windowAddress = '';
    if (workspaceId && address) await action('window.moveToWorkspace', { address, id: workspaceId }, t('Janela movida para a área {workspace}.',{workspace:workspaceId}));
    else if (workspaceId) toast(t("Não foi possível identificar a janela arrastada."), true);
    return;
  }
  if (event.type === 'pointercancel') return;
  const moved = screenGesture.moved || pointer.moved || screenGesture.panned || screenGesture.pinch || screenGesture.twoFinger;
  if (moved) return;
  const pixel = monitorPixelAt(pointer.startX, pointer.startY);
  if (!pixel) return;
  if (wasHeld) { showTapMarker(pointer.startX, pointer.startY, 'right'); sendMonitorClick(pixel, 'right'); return; }
  if (Date.now() - pointer.started < 500) {
    showTapMarker(pointer.startX, pointer.startY, 'left');
    Promise.resolve(sendMonitorTap(pixel)).then(tap => { if (tap) scheduleKeyboardCheck(220, 0, tap); });
  }
}
for (const name of ['pointerup','pointercancel','lostpointercapture']) screenPreview.addEventListener(name,finishScreenPointer);
screenPreview.addEventListener('contextmenu', event => { event.preventDefault(); });
// Scroll buttons: a press is one step of wheel notches, holding repeats. The
// wheel lands where the last touch was on this monitor, else at the centre of
// what the phone shows, so reading a terminal needs neither the keyboard nor
// a second finger.
const SCROLL_BUTTON_NOTCHES = 3;
let lastScreenTouch = null;
let scrollButtonTimer = 0;
function scrollButtonPixel() {
  const monitor = selectedMonitor();
  if (!monitor) return null;
  if (lastScreenTouch && lastScreenTouch.monitor === monitor.name) return { x: lastScreenTouch.x, y: lastScreenTouch.y };
  const rect = screenPreview.getBoundingClientRect?.() || { left: 0, top: 0, width: screenPreview.clientWidth, height: screenPreview.clientHeight };
  return monitorPixelAt(rect.left + (rect.width || screenPreview.clientWidth) / 2, rect.top + (rect.height || screenPreview.clientHeight) / 2);
}
function scrollButtonStep(direction) {
  if (!connected || !state?.capabilities?.mouse) return;
  moveQueue.scroll += direction * SCROLL_BUTTON_NOTCHES;
  flushMovement();
}
function stopScrollButton() { clearTimeout(scrollButtonTimer); scrollButtonTimer = 0; }
for (const button of $$('[data-scroll-step]')) {
  const direction = Number(button.dataset.scrollStep);
  button.addEventListener('pointerdown', event => {
    event.preventDefault?.();
    stopScrollButton();
    anchorScroll(scrollButtonPixel());
    scrollButtonStep(direction);
    const repeat = delay => { scrollButtonTimer = setTimeout(() => { scrollButtonStep(direction); repeat(110); }, delay); };
    repeat(400);
  });
  for (const name of ['pointerup','pointercancel','pointerleave']) button.addEventListener(name, stopScrollButton);
  // Keyboard and accessibility activation arrive as a click without a pointer.
  button.addEventListener('click', event => { if (event.detail === 0) { anchorScroll(scrollButtonPixel()); scrollButtonStep(direction); } });
}
screenPreview.addEventListener('keydown',event => {
  if (event.key === '+' || event.key === '=') zoomScreenAround(screenScale*1.4);
  else if (event.key === '-') zoomScreenAround(screenScale/1.4);
  else if (event.key === '0') { screenScale = 1; applyScreenZoom(); }
  else return;
  event.preventDefault();
});

// ---- Phone keyboard for the PC. After a tap-click, the PC reports which fcitx5
// input context (IC) is focused. The phone keyboard opens by itself only when
// the tap *caused* that focus: no IC before -> one now, or a different IC/cap.
// A window that keeps its IC focused all along (Maestri's canvas, a terminal,
// a page with a field focused elsewhere) reports focus:1 whatever was tapped,
// so "some IC is focused" alone never opens it. A tap that also activated
// another window is not proof either (Maestri focuses its hidden textarea on
// any click), so it stays closed; the keyboard button always works.
// Some apps publish their IC a little after the click: a bounded sequence of
// probes, no key injected, taps on non-text UI stay silent.
let keyboardCheckTimer = 0;
const TEXT_FOCUS_RETRY_MS = [180, 360, 700, 1100];
const AUTO_KEYBOARD_KEY = 'ponte-auto-keyboard';
let autoKeyboard = savedPreference(AUTO_KEYBOARD_KEY, 'on') !== 'off';
let keyQueue = Promise.resolve();
function sendKeys(work) { keyQueue = keyQueue.then(work).catch(() => {}); return keyQueue; }
// tap: { before, windowChanged } from the click, or undefined (no tap baseline).
function scheduleKeyboardCheck(delay = 220, attempt = 0, tap) {
  clearTimeout(keyboardCheckTimer);
  keyboardCheckTimer = setTimeout(() => checkTextInput(attempt, tap), delay);
}
function markTextFocus(focused) {
  $('#screen-keyboard').setAttribute('data-text-focused', String(focused === true));
}
// Mirrors backend/textinput.mjs tapFocusedText.
function tapCausedTextFocus(tap, context) {
  if (!tap || tap.before === undefined || tap.windowChanged !== false) return false;
  if (!context || context.typeable === false) return false;
  if (!tap.before) return true;
  return !sameTextContext(tap.before, context);
}
function sameTextContext(a, b) { return Boolean(a && b && a.id === b.id && a.cap === b.cap); }
// The IC an automatically opened bar belongs to: a later tap that leaves it
// (another window, another kind of field, nothing) closes that bar. A bar the
// user opened with the keyboard button is never closed by focus.
let autoComposerContext = null;
async function checkTextInput(attempt = 0, tap) {
  keyboardCheckTimer = 0;
  if (!connected || !screenIsVisible()) return;
  let info;
  try { info = await (await api('/textinput',{timeout:3000})).json(); } catch { return; }
  if (!screenIsVisible()) return;
  if (typeof info.focused === 'boolean') {
    markTextFocus(info.focused);
    // WebView cannot raise Android's keyboard from an asynchronous JavaScript
    // callback by itself. The native shell can, so a field tap opens the
    // typing bar and asks the Activity to show the IME. Plain browsers retain
    // the highlighted keyboard button as their explicit, user-gesture path.
    if (navigator.userAgent.includes('PonteAndroid/')) {
      const caused = autoKeyboard && tapCausedTextFocus(tap, info.context);
      if (caused && !screenComposerOpen()) { openScreenComposer({ automatic: true, requestNativeKeyboard: true }); autoComposerContext = info.context; }
      else if (screenComposerAutomatic && (!info.focused || (tap && !sameTextContext(autoComposerContext, info.context)))) closeScreenComposer();
      else if (!info.focused && autoKeyboard && tap && tap.before !== undefined && tap.windowChanged === false && info.available && attempt < TEXT_FOCUS_RETRY_MS.length) {
        scheduleKeyboardCheck(TEXT_FOCUS_RETRY_MS[attempt], attempt + 1, tap);
      }
    }
  }
}
function setAutoKeyboard(on) {
  autoKeyboard = on === true;
  savePreference(AUTO_KEYBOARD_KEY, autoKeyboard ? 'on' : 'off');
  $('#screen-auto-keyboard').setAttribute('aria-pressed', String(autoKeyboard));
}
$('#screen-auto-keyboard').setAttribute('aria-pressed', String(autoKeyboard));
$('#screen-auto-keyboard').addEventListener('click', () => {
  setAutoKeyboard(!autoKeyboard);
  toast(autoKeyboard ? t("Teclado automático ligado: abre ao tocar num campo de texto.") : t("Teclado automático desligado: use o botão do teclado."));
});
function setWindowsPanel(open) {
  $('#screen-windows-panel').hidden = !open;
  $('#screen-windows-toggle').setAttribute('aria-expanded', String(open));
  if (open) { closeShortcuts(); renderWindows(); }
  (window.requestAnimationFrame || (callback => setTimeout(callback, 0)))(() => { applyScreenZoom(); placeScreenStatus(); });
}
$('#screen-windows-panel').append(...$('#page-janelas').children);
$('#page-janelas').remove();
$('#screen-windows-toggle').addEventListener('click', () => setWindowsPanel($('#screen-windows-panel').hidden));
$('#screen-monitor-select').addEventListener('change', event => {
  $('#monitor-select').value = event.target.value;
  $('#monitor-select').dispatchEvent(new CustomEvent('change'));
});
$('#screen-switch-monitor').addEventListener('click', () => {
  const select = $('#screen-monitor-select');
  select.focus();
  try { select.showPicker(); } catch {}
});
// Force landscape through the native activity (ponte://orientation/…); a
// second tap hands orientation back to the sensor. Browsers try the
// Screen Orientation API instead.
let landscapeForced = false;
function requestOrientation(mode) {
  const button = $('#screen-rotate');
  landscapeForced = mode === 'landscape';
  button.setAttribute('aria-pressed', String(landscapeForced));
  button.setAttribute('aria-label', landscapeForced ? t("Soltar orientação") : t("Forçar paisagem"));
  if (navigator.userAgent.includes('PonteAndroid/')) { try { location.href = `ponte://orientation/${mode}`; } catch {} return; }
  try {
    if (landscapeForced) { const lock = screen.orientation?.lock?.('landscape'); if (lock?.catch) lock.catch(() => toast(t("Este navegador não permite girar a tela."), true)); }
    else screen.orientation?.unlock?.();
  } catch { toast(t("Este navegador não permite girar a tela."), true); }
}
$('#screen-rotate').addEventListener('click', () => requestOrientation(landscapeForced ? 'auto' : 'landscape'));
$('#screen-dictate').addEventListener('click', () => {
  toggleDictation($('#screen-dictate'), $('#screen-dictate-status'), async blob => {
    const text = await uploadDictation('/dictate', blob);
    // What was heard lands in the draft to review: it may be half a password
    // or a line for a form, so it never types or presses Enter by itself.
    if (text) {
      if (!screenComposerOpen()) openScreenComposer();
      if (screenComposerOpen()) { screenInput.value = screenInput.value ? `${screenInput.value} ${text}` : text; growScreenInput(); screenHint("Revise o texto e toque em Preencher ou Enviar."); }
    }
    return text;
  });
});
// Single-mode has no toolbar Start button, so tapping the idle screen begins the
// stream. This is the way back when the stream stopped (a monitor was
// unplugged, the saved monitor vanished, or too many views hit the cap).
$('#screen-empty').addEventListener('click', () => {
  if (!connected || !state?.capabilities?.live) return;
  const select = $('#monitor-select');
  if (!select.value && state?.monitors?.length) { select.value = (state.monitors.find(m => m.focused) || state.monitors[0]).name; }
  if (!select.value) { toast(t("Nenhum monitor disponível.")); return; }
  liveWanted = true;
  startLive();
});

// These sessions use Ponte's tmux socket. They never inject desktop input.
let terminalId = '';
let terminalSessions = [];
let terminalAvailable = false;
let terminalBusy = false;
let terminalPaused = false;
let terminalTimer;
let terminalGeneration = 0;
let terminalText = null;
let terminalClosingId = '';
let aiSuggestBusy = false;
let aiSuggestion = null;
const terminalDrafts = new Map();
function terminalVisible() { return currentPage === 'terminais' && !!token && !document.hidden && !nativePaused; }
function terminalControls() {
  const mission = terminalSessions.find(s => s.id === terminalId)?.mission;
  const ready = connected && terminalAvailable && !!terminalId && !terminalBusy;
  $('#terminal-new').disabled = !connected || !terminalAvailable || terminalBusy || terminalSessions.filter(s => s.mission?.status !== 'ended').length >= 4;
  $('#terminal-session').hidden = !terminalId;
  $('#terminal-select').disabled = terminalBusy || !terminalSessions.length;
  $('#terminal-pause').disabled = !terminalId;
  $('#terminal-pause').setAttribute('aria-pressed',String(terminalPaused));
  $('#terminal-pause').textContent = terminalPaused ? t('Retomar leitura') : t('Pausar leitura');
  $$('#terminal-send,#terminal-paste,#terminal-clear,#terminal-input,#terminal-close,#terminal-size,#terminal-ai-toggle,#terminal-ai-intent,#terminal-ai-ask,#terminal-ai-confirm,#terminal-ai-insert').forEach(element => { element.disabled = !ready; });
  if (mission) $$('#terminal-paste,#terminal-input,#terminal-size,#terminal-ai-toggle,#terminal-ai-intent,#terminal-ai-ask,#terminal-ai-confirm,#terminal-ai-insert').forEach(element => { element.disabled = true; });
  if (aiSuggestBusy) $$('#terminal-ai-ask,#terminal-ai-confirm,#terminal-ai-insert').forEach(element => { element.disabled = true; });
  $('#terminal-send').textContent = t(mission ? 'Continuar no Dev' : 'Enviar');
  $('#terminal-close').disabled = !ready || mission?.status === 'ended';
  keyBarEnable('term', ready && !mission);
}
// Agents and terminals: one list for the agents running on the PC (from
// /api/agents), plain terminal windows and this phone's Ponte sessions.
// Reading never touches the desktop; only the reply button types, and says so.
let agentItems = null;
let agentTimer;
let agentOpenId = '';
let agentTranscriptTimer;
let agentTranscriptRequest = null;
let agentTranscriptEpoch = 0;
let agentTranscriptCursor = '';
let agentTranscriptMessages = [];
let agentTranscriptLive = false;
let agentReplyBusy = false;
let agentListHtml = '';
let agentTranscriptHtml = '';
// Automated agents (codex exec, claude -p) are hidden unless asked for, and a
// working agent that starts waiting or finishes raises a small notice. Outside
// Terminals the list is read every AGENT_WATCH_MS only while the app is in
// front and notices are on; Terminals keeps its own faster read.
const AGENT_WATCH_MS = 10000;
let agentShowAuto = savedPreference('ponte-agents-auto') === 'show';
let agentNoticesOn = savedPreference('ponte-agent-notices') !== 'off';
let agentWatchTimer;
let agentLastStates = null;
let agentLastStatesAt = 0;
const agentRepliedAt = {};
let agentNoticeId = '';
let agentNoticeTimer;
const agentKinds = {claude:'Claude',codex:'Codex',jcode:'JCode',grok:'Grok',hermes:'Hermes',opencode:'OpenCode',gemini:'Gemini',pi:'Pi',omp:'OMP',aider:'Aider',crush:'Crush',goose:'Goose',amp:'Amp',qwen:'Qwen','cursor-agent':'Cursor',devin:'Devin',copilot:'Copilot',agy:'Antigravity',droid:'Droid'};
function agentKindLabel(kind) { return agentKinds[kind] || t('Terminal'); }
function agentStateLabel(item) {
  if (item.state === 'working') return t('Trabalhando');
  if (item.state === 'waiting') return t('Esperando você');
  if (item.state === 'ready') return t('Pronto');
  if (item.state === 'idle') return t('Parado');
  return t('Aberto');
}
function agentAgo(ms) {
  if (!ms) return '';
  const minutes = Math.floor(Math.max(0, Date.now() - ms) / 60000);
  if (minutes < 1) return t('agora');
  if (minutes < 60) return t('há {count} min',{count:minutes});
  if (minutes < 1440) return t('há {count} h',{count:Math.floor(minutes / 60)});
  return t('há {count} d',{count:Math.floor(minutes / 1440)});
}
function agentWhere(item) {
  const where = item.where || {};
  if (where.type === 'ponte') { const session = terminalSessions.filter(item => item.id === where.session)[0]; return session && session.title ? `${t('Sessão do Ponte')} · ${session.title}` : t('Sessão do Ponte'); }
  if (where.type === 'terminal') return where.workspace && where.workspace.id > 0 ? t('Janela no workspace {workspace}',{workspace:where.workspace.name || where.workspace.id}) : t('Janela no PC');
  if (where.type === 'maestri') return item.maestri && item.maestri.workspace ? `Maestri · ${item.maestri.workspace}` : t('Maestri');
  if (where.type === 'app') return t('Dentro de {app}',{app:where.app || where.class || ''});
  return item.headless ? t('Sem janela (automático)') : t('Sem janela');
}
function agentSummary(item) { return [agentWhere(item), agentAgo(item.since), item.cwd, item.branch].filter(Boolean).join(' · '); }
function agentRole(item) {
  const canvas = item.maestri;
  if (!canvas) return '';
  return [canvas.lead ? t('Regente (conexões do canvas)') : canvas.reportsTo ? t('Equipe de {name}',{name:canvas.reportsTo}) : '', canvas.role || ''].filter(Boolean).join(' · ');
}
function agentModel(item) {
  const model = item.model;
  return model ? [model.provider,model.name,model.effort].filter(Boolean).join(' · ') : '';
}
function agentCard(attributes, kind, title, state, stateLabel, detail, extra) {
  return `<button class="agent-card" ${attributes} data-state="${escaped(state)}"><span><span class="agent-kind">${escaped(kind)}</span><strong>${escaped(title)}</strong><small>${escaped(detail)}</small>${(extra || []).filter(Boolean).map(text => `<small title="${escaped(text)}">${escaped(text)}</small>`).join('')}</span><span class="agent-state" data-state="${escaped(state)}">${escaped(stateLabel)}</span></button>`;
}
function renderDesktopTerminals() {
  const list = $('#agent-list');
  if (!list) return;
  const cards = [];
  const linked = {};
  const automated = (agentItems || []).filter(item => item.headless).length;
  const shown = agentVisibleItems();
  if (agentItems) {
    const groups = new Map();
    shown.forEach(item => {
      const key = item.maestri && item.maestri.workspaceId || '';
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(item);
    });
    groups.forEach((items, key) => {
      if (key) {
        const agents = items.filter(item => item.kind !== 'terminal').length;
        cards.push(`<h3 class="small-label">${escaped(items[0].maestri.workspace || t('Maestri'))} · ${escaped(t('{count} agentes',{count:agents}))}</h3>`);
        items.sort((a,b) => Number(!!b.maestri.lead) - Number(!!a.maestri.lead));
      }
      items.forEach(item => {
      if (item.where && item.where.type === 'ponte') linked[item.where.session] = true;
      if (item.kind === 'terminal' && item.where.address) cards.push(agentCard(`data-preview-window="${escaped(item.where.address)}"`, t('Terminal'), item.title, 'terminal', t('Aberto'), `${agentWhere(item)} · ${t('Focar e ver no monitor')}`));
      else cards.push(agentCard(`data-agent-id="${escaped(item.id)}"`, agentKindLabel(item.kind), item.title, item.state, agentStateLabel(item), agentSummary(item),[agentRole(item),agentModel(item),item.activity && item.activity.text]));
      });
    });
  } else {
    // A phone whose native shell predates the agent routes still lists windows.
    (state && state.windows || []).filter(w => appIcon(w.class) === 'terminal').forEach(w => cards.push(agentCard(`data-preview-window="${escaped(w.address)}"`, t('Terminal'), w.title || w.class, 'terminal', t('Aberto'), t('Focar e ver no monitor'))));
  }
  terminalSessions.forEach(session => {
    if (!linked[session.id]) cards.push(agentCard(`data-ponte-session="${escaped(session.id)}"`, t('Terminal'), session.title || t('Terminal'), 'terminal', t('Aberto'), t('Sessão do Ponte')));
  });
  const interactive = (agentItems || []).filter(item => item.kind !== 'terminal' && !item.headless);
  const working = interactive.filter(item => item.state === 'working' || item.state === 'waiting').length;
  $('#agent-count').textContent = agentItems ? t('{count} AGENTES · {busy} EM AÇÃO',{count:interactive.length,busy:working}) : '';
  const autoButton = $('#agent-show-auto');
  autoButton.hidden = !agentItems;
  autoButton.textContent = t('Mostrar automáticos ({count})',{count:automated});
  autoButton.setAttribute('aria-pressed',String(agentShowAuto));
  agentNoticesRender();
  const html = cards.length ? cards.join('') : `<p class="hint">${h('Nenhum agente ou terminal aberto.')}</p>`;
  if (agentListHtml !== html) { list.innerHTML = html; agentListHtml = html; }
  if (agentOpenId) renderAgentHeader();
}
async function readAgents(generation) {
  clearTimeout(agentTimer);
  if (!terminalVisible() || generation !== terminalGeneration) return;
  try {
    const listing = await (await api('/agents',{timeout:8000})).json();
    if (generation !== terminalGeneration) return;
    agentItems = Array.isArray(listing.items) ? listing.items : [];
    agentNoticeCheck(agentItems);
  } catch (error) {
    if (generation !== terminalGeneration) return;
    agentItems = null;
  }
  renderDesktopTerminals();
  if (generation === terminalGeneration && terminalVisible()) agentTimer = setTimeout(() => readAgents(generation), 3000);
}
function agentVisibleItems() { return (agentItems || []).filter(item => agentShowAuto || !item.headless); }
function agentNoticesRender() {
  $('#agent-notices').setAttribute('aria-pressed',String(agentNoticesOn));
  const hint = $('#agent-notices-hint');
  hint.hidden = !(agentNoticesOn && agentAlertsNative === 'blocked');
  hint.textContent = hint.hidden ? '' : t('Permita notificações do Ponte nas configurações pra avisar com o app fechado');
}
// Compares with the previous read. The first read, or one after a long gap
// (app paused, reads failing), only sets the baseline, so a change that
// happened while nobody was looking never pops up late.
function agentNoticeCheck(items) {
  const now = Date.now();
  const previous = agentLastStates && now - agentLastStatesAt < 60000 ? agentLastStates : null;
  const next = {};
  let notice = null;
  items.forEach(item => {
    next[item.id] = item.state;
    if (notice || !previous || item.headless || previous[item.id] !== 'working') return;
    if (item.state !== 'waiting' && item.state !== 'ready') return;
    if (now - (agentRepliedAt[item.id] || 0) < 5000) return;
    notice = item;
  });
  agentLastStates = next; agentLastStatesAt = now;
  if (notice && agentNoticesOn) agentNotify(notice);
}
function agentNotify(item) {
  // Already reading that agent: the open conversation shows the change.
  if (agentOpenId === item.id && $('#agent-dialog').open) return;
  agentNoticeId = item.id;
  $('#agent-notice-title').textContent = item.state === 'waiting' ? t('{title} precisa de você',{title:item.title}) : t('{title} terminou',{title:item.title});
  $('#agent-notice-detail').textContent = item.state === 'waiting' && item.waitingFor ? item.waitingFor : '';
  $('#agent-notice').hidden = false;
  clearTimeout(agentNoticeTimer);
  agentNoticeTimer = setTimeout(agentNoticeHide, 12000);
  try { if (navigator.vibrate) navigator.vibrate(60); } catch (error) {}
  if (currentPage !== 'terminais') $('#nav-agent-dot').hidden = false;
}
function agentNoticeHide() { clearTimeout(agentNoticeTimer); $('#agent-notice').hidden = true; }
function agentWatchVisible() { return !!token && !document.hidden && !nativePaused && agentNoticesOn && !terminalVisible(); }
function agentWatchSchedule(generation) {
  clearTimeout(agentWatchTimer);
  if (!agentWatchVisible() || generation !== terminalGeneration) return;
  agentWatchTimer = setTimeout(() => agentWatch(generation), Math.max(0, AGENT_WATCH_MS - (Date.now() - agentLastStatesAt)));
}
async function agentWatch(generation) {
  clearTimeout(agentWatchTimer);
  if (!agentWatchVisible() || generation !== terminalGeneration) return;
  let failed = false;
  try {
    const listing = await (await api('/agents',{timeout:8000})).json();
    if (generation !== terminalGeneration) return;
    agentItems = Array.isArray(listing.items) ? listing.items : [];
    agentNoticeCheck(agentItems);
    if (agentOpenId) renderAgentHeader();
  } catch (error) { failed = true; }
  // An older native shell blocks this route: ask again rarely.
  if (generation === terminalGeneration && agentWatchVisible()) agentWatchTimer = setTimeout(() => agentWatch(generation), failed ? 60000 : AGENT_WATCH_MS);
}
$('#agent-notice').addEventListener('click', () => {
  const id = agentNoticeId;
  agentNoticeHide();
  if (id && (agentItems || []).some(item => item.id === id)) openAgent(id);
});
$('#agent-show-auto').addEventListener('click', () => {
  agentShowAuto = !agentShowAuto;
  savePreference('ponte-agents-auto',agentShowAuto ? 'show' : 'hide');
  renderDesktopTerminals();
});
$('#agent-notices').addEventListener('click', () => {
  agentNoticesOn = !agentNoticesOn;
  savePreference('ponte-agent-notices',agentNoticesOn ? 'on' : 'off');
  agentAlertsSet(agentNoticesOn,agentNoticesOn);
  agentNoticesRender();
  if (!agentNoticesOn) agentNoticeHide();
});
// In the Android app the same switch runs a native service that keeps one
// long-poll to the PC and raises a system notification with the app closed.
// The shell's own record wins on load ("Turn off" on that notification sets
// it), so the page and the service never disagree. A browser has no bridge
// and keeps only the in-app notice.
let agentAlertsNative = '';
function agentAlertsBridge() { return window.PonteNative && typeof window.PonteNative.setAgentAlerts === 'function' ? window.PonteNative : null; }
function agentAlertsSet(on, ask) {
  const bridge = agentAlertsBridge();
  if (!bridge || (on && !token)) return;
  try { bridge.setAgentAlerts(!!on, on ? token : '', !!ask); } catch (error) {}
}
function agentAlertsSync() {
  const bridge = agentAlertsBridge();
  if (!bridge || !token) return;
  let native = '';
  try { native = String(bridge.agentAlerts()); } catch (error) { return; }
  agentAlertsNative = native;
  if (native === 'off' && agentNoticesOn) { agentNoticesOn = false; savePreference('ponte-agent-notices','off'); agentNoticeHide(); }
  else if ((native === 'on' || native === 'blocked') && !agentNoticesOn) { agentNoticesOn = true; savePreference('ponte-agent-notices','on'); }
  // Android asks for the notification permission once, the first time the
  // shell learns the switch is on; after that only a tap on the switch asks.
  if (agentNoticesOn) agentAlertsSet(true, native === 'unset');
  else if (native === 'unset') agentAlertsSet(false, false);
  agentNoticesRender();
}
function agentAlertsForget() {
  agentAlertsNative = '';
  try { if (window.PonteNative && typeof window.PonteNative.forgetAgentAlerts === 'function') window.PonteNative.forgetAgentAlerts(); } catch (error) {}
}
// A tapped system alert: the shell holds the agent's id until the page takes it.
function agentOpenFromNative() {
  if (!token || !window.PonteNative || typeof window.PonteNative.takeAgentToOpen !== 'function') return;
  let id = '';
  try { id = String(window.PonteNative.takeAgentToOpen() || ''); } catch (error) { return; }
  if (!/^(p-\d{1,10}-\d{1,20}|w-[0-9a-f]{1,32})$/.test(id)) return;
  agentNoticeHide();
  navigate('terminais');
  openAgent(id);
}
window.addEventListener('ponte-native-alerts', event => { agentAlertsNative = String(event.detail || ''); agentNoticesRender(); });
window.addEventListener('ponte-native-agent', agentOpenFromNative);
window.addEventListener('ponte-native-resume', () => { agentAlertsSync(); agentOpenFromNative(); });
agentNoticesRender();
function agentOpenItem() { return (agentItems || []).filter(item => item.id === agentOpenId)[0] || null; }
function renderAgentHeader() {
  const item = agentOpenItem();
  if (!item) { $('#agent-dialog-meta').textContent = t('Este agente não está mais rodando.'); $('#agent-reply-form').hidden = true; return; }
  $('#agent-dialog-kind').textContent = `${agentKindLabel(item.kind)} · ${agentStateLabel(item)}${item.waitingFor ? ` (${item.waitingFor})` : ''}${agentTranscriptLive ? ` · ${t('Ao vivo')}` : ''}`;
  $('#agent-dialog-title').textContent = item.title;
  $('#agent-dialog-meta').textContent = [agentSummary(item),agentRole(item),agentModel(item),item.activity && item.activity.text].filter(Boolean).join('\n');
  const where = item.where || {};
  $('#agent-view').hidden = !(where.type === 'terminal' && where.address);
  $('#agent-open-session').hidden = where.type !== 'ponte';
  $('#agent-reply-form').hidden = !item.canReply;
  $('#agent-readonly').hidden = !!item.canReply;
  $('#agent-readonly').textContent = where.type === 'maestri' ? t('Só leitura por enquanto. Envio pelo Maestri precisa de uma ponte autorizada e conectada a este agente.') : t('Só leitura: este agente não tem janela de terminal nem sessão do Ponte para digitar.');
  $('#agent-reply-send').textContent = where.type === 'ponte' ? t('Enviar para a sessão') : t('Responder no PC');
  $('#agent-reply-hint').textContent = where.type === 'ponte' ? t('Digita na sessão do Ponte e aperta Enter, sem mudar o foco do PC.') : t('Atenção: traz esta janela para a frente no PC e digita o texto + Enter nela.');
  $('#agent-reply-send').disabled = agentReplyBusy;
}
function renderAgentTranscript(view) {
  const box = $('#agent-transcript');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const who = {user:t('Você'),assistant:t('Agente'),tool:t('Ação')};
  const html = view.available && view.messages.length ? view.messages.map(message => `<div class="agent-msg" data-role="${escaped(message.role)}">${message.role === 'tool' ? '' : `<b>${escaped(who[message.role] || '')}</b>`}${escaped(message.text)}</div>`).join('') : `<p class="hint">${h(view.available ? 'Nada escrito ainda.' : 'Sem conversa legível para este agente.')}</p>`;
  if (agentTranscriptHtml !== html) { const first = !agentTranscriptHtml; box.innerHTML = html; agentTranscriptHtml = html; if (nearBottom || first) box.scrollTop = box.scrollHeight; }
}
async function readAgentTranscript(id) {
  clearTimeout(agentTranscriptTimer);
  if (agentOpenId !== id || !agentTranscriptVisible()) return;
  agentTranscriptRequest?.abort();
  const controller = new AbortController();
  agentTranscriptRequest = controller;
  const epoch = ++agentTranscriptEpoch;
  let failed = false;
  try {
    const query = agentTranscriptCursor ? `?since=${encodeURIComponent(agentTranscriptCursor)}&wait=10` : '';
    const view = await api(`/agents/${encodeURIComponent(id)}/transcript${query}`,{timeout:14000,signal:controller.signal,responseJson:true});
    if (epoch !== agentTranscriptEpoch || agentOpenId !== id || !agentTranscriptVisible()) return;
    if (!view.unchanged) {
      agentTranscriptMessages = view.reset !== false ? (view.messages || []) : agentTranscriptMessages.concat(view.messages || []);
      // Keep a bounded window on the phone too. A reconnect/rotation resets
      // from the server; an ordinary append keeps the line being read.
      agentTranscriptMessages = agentTranscriptMessages.slice(-80);
      renderAgentTranscript({...view,messages:agentTranscriptMessages});
    }
    agentTranscriptCursor = typeof view.cursor === 'string' ? view.cursor : '';
    agentTranscriptLive = !!view.available;
    renderAgentHeader();
  } catch (error) {
    if (controller.signal.aborted || epoch !== agentTranscriptEpoch) return;
    failed = true; agentTranscriptLive = false;
    if (agentOpenId === id) { renderAgentHeader(); i18n.write($('#agent-dialog-meta'),error); }
  } finally {
    if (agentTranscriptRequest === controller) agentTranscriptRequest = null;
  }
  if (epoch === agentTranscriptEpoch && agentOpenId === id && agentTranscriptVisible()) agentTranscriptTimer = setTimeout(() => readAgentTranscript(id), failed || !agentTranscriptCursor ? 3000 : 150);
}
function agentTranscriptVisible() { return !!agentOpenId && $('#agent-dialog').open && !!token && !document.hidden && !nativePaused; }
function stopAgentTranscript() {
  clearTimeout(agentTranscriptTimer);
  agentTranscriptEpoch++;
  agentTranscriptRequest?.abort(); agentTranscriptRequest = null;
  agentTranscriptLive = false;
}
function updateAgentTranscript() {
  stopAgentTranscript();
  if (agentTranscriptVisible()) readAgentTranscript(agentOpenId);
}
function openAgent(id) {
  stopAgentTranscript();
  agentOpenId = id;
  agentTranscriptCursor = ''; agentTranscriptMessages = [];
  const box = $('#agent-transcript');
  box.innerHTML = `<p class="hint">${h('Carregando conversa…')}</p>`; agentTranscriptHtml = '';
  $('#agent-reply-text').value = ''; $('#agent-reply-status').textContent = '';
  renderAgentHeader();
  if (!$('#agent-dialog').open) $('#agent-dialog').showModal();
  readAgentTranscript(id);
}
function agentShowSession() { const panel = $('#terminal-session'); if (panel.scrollIntoView) panel.scrollIntoView({block:'start',behavior:'smooth'}); }
function closeAgent() {
  stopAgentTranscript(); agentOpenId = '';
  if ($('#agent-dialog').open) $('#agent-dialog').close();
}
$('#agent-list').addEventListener('click', event => {
  const agent = event.target.closest('[data-agent-id]');
  if (agent) { openAgent(agent.dataset.agentId); return; }
  const session = event.target.closest('[data-ponte-session]');
  if (session) { selectTerminal(session.dataset.ponteSession); terminalPaused = false; updateTerminalNavigation(); agentShowSession(); }
});
$('#agent-dialog-close').addEventListener('click', closeAgent);
$('#agent-dialog').addEventListener('close', () => { stopAgentTranscript(); agentOpenId = ''; });
document.addEventListener('visibilitychange',updateAgentTranscript);
window.addEventListener('ponte-native-pause',stopAgentTranscript);
window.addEventListener('ponte-native-resume',() => { nativePaused = false; updateAgentTranscript(); });
$('#agent-view').addEventListener('click', async () => {
  const item = agentOpenItem();
  if (!item || !item.where.address) return;
  closeAgent();
  if (await action('window.focus',{address:item.where.address})) {
    const monitor = (state && state.monitors || []).filter(m => m.id === item.where.monitor)[0];
    if (monitor) { $('#monitor-select').value = monitor.name; savePreference(monitorKey(),monitor.name); }
    navigate('tela');
  }
});
$('#agent-open-session').addEventListener('click', () => {
  const item = agentOpenItem();
  if (!item || !item.where.session) return;
  closeAgent();
  selectTerminal(item.where.session); terminalPaused = false; updateTerminalNavigation(); agentShowSession();
});
$('#agent-reply-form').addEventListener('submit', async event => {
  event.preventDefault();
  const id = agentOpenId, box = $('#agent-reply-text');
  // Newlines would press Enter early in a terminal agent; the reply is one line.
  const text = box.value.replace(/[\r\n\t]+/g, ' ').trim();
  if (!id || !text || agentReplyBusy || !connected) return;
  agentReplyBusy = true; renderAgentHeader();
  agentRepliedAt[id] = Date.now();
  try {
    await api(`/agents/${encodeURIComponent(id)}/reply`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});
    agentRepliedAt[id] = Date.now();
    if (box.value.replace(/[\r\n\t]+/g, ' ').trim() === text) box.value = '';
    $('#agent-reply-status').textContent = t('Enviado para o agente.');
    setTimeout(() => readAgentTranscript(id), 1200);
  } catch (error) { i18n.write($('#agent-reply-status'),error); }
  finally { agentReplyBusy = false; if (agentOpenId) renderAgentHeader(); }
});
function terminalSessionOptions() {
  const select = $('#terminal-select');
  const signature = JSON.stringify([terminalSessions,i18n.language]);
  if (select.dataset.signature !== signature) {
    select.innerHTML = terminalSessions.length ? terminalSessions.map(session => `<option value="${escaped(session.id)}">${escaped(session.title || t('Terminal'))} · ${escaped(session.id.slice(-6))}</option>`).join('') : `<option value="">${h('Escolha ou crie uma sessão')}</option>`;
    select.setAttribute('data-signature',signature);
  }
  select.value = terminalId;
  terminalControls();
}
function selectTerminal(id) {
  if (terminalId) terminalDrafts.set(terminalId,$('#terminal-input').value);
  terminalId = id; terminalText = null;
  $('#terminal-output').textContent = '';
  $('#terminal-input').value = terminalDrafts.get(id) || '';
  growComposer();
  savePreference('ponte-terminal',id);
  const session = terminalSessions.find(item => item.id === id);
  terminalSizeOptions(session?.cols || 40);
  terminalSessionOptions();
  keyBarUpdate('term', sessionContext(session), '');
  renderKeyBar('term');
}
// Reading back in the session: a finger on the output, a fling still running
// or a text selection keeps the text as it is until the next read, and new
// output that pushes old lines off the top keeps the line being read in place.
let terminalTouching = false, terminalScrolledAt = 0, terminalOwnScrollTop = -1;
const TERMINAL_SCROLL_SETTLE_MS = 700;
function terminalReaderBusy(output) {
  if (terminalTouching || Date.now() - terminalScrolledAt < TERMINAL_SCROLL_SETTLE_MS) return true;
  const selection = window.getSelection?.();
  return !!(selection && !selection.isCollapsed && output.contains?.(selection.anchorNode));
}
// The first line may be cut by the byte cap, so the match starts one line in.
function terminalLinesDropped(before, after) {
  if (!before || !after) return 0;
  const old = before.split('\n'), next = after.split('\n');
  for (let line = 1; line < old.length; line++) {
    const count = Math.min(3, old.length - line, next.length - 1);
    if (count < Math.min(2, next.length - 1)) break;
    let same = true;
    for (let i = 0; i < count && same; i++) same = old[line + i] === next[1 + i];
    if (same) return line - 1;
  }
  return 0;
}
{
  const output = $('#terminal-output');
  output.addEventListener('touchstart', () => { terminalTouching = true; }, { passive: true });
  for (const name of ['touchend','touchcancel']) output.addEventListener(name, () => { terminalTouching = false; terminalScrolledAt = Date.now(); }, { passive: true });
  output.addEventListener('scroll', () => { if (Math.abs(output.scrollTop - terminalOwnScrollTop) > 1) terminalScrolledAt = Date.now(); }, { passive: true });
}
// Polling cost: the session list refreshes every 5 s (and on every visit or
// action), the output is asked with the hash of what is shown so an idle pane
// answers without its text, and an idle pane is polled less and less often.
const TERMINAL_LIST_MS = 5000;
const TERMINAL_POLL_MS = [800, 800, 1200, 1600, 2400, 3000];
let terminalListedAt = 0, terminalListedGeneration = -1, terminalQuietTicks = 0, terminalHash = '', terminalHashId = '';
async function readTerminals(generation) {
  if (!terminalVisible() || generation !== terminalGeneration) return;
  const requestToken = token;
  try {
    const listDue = terminalListedGeneration !== generation || Date.now() - terminalListedAt >= TERMINAL_LIST_MS;
    if (terminalListedGeneration !== generation) terminalQuietTicks = 0;
    const response = listDue ? await api('/terminals',{timeout:8000}) : null;
    const listing = response ? await response.json() : { available: terminalAvailable, sessions: terminalSessions };
    if (response) { terminalListedAt = Date.now(); terminalListedGeneration = generation; }
    if (generation !== terminalGeneration || requestToken !== token || !terminalVisible()) return;
    terminalAvailable = listing.available === true;
    terminalSessions = listing.sessions || [];
    if (!terminalSessions.some(item => item.id === terminalId)) selectTerminal(terminalSessions.find(item => item.id === savedPreference('ponte-terminal'))?.id || terminalSessions[0]?.id || '');
    terminalSessionOptions();
    const active = terminalSessions.find(session => session.id === terminalId);
    $('#terminal-attach').value = active?.attachCommand || '';
    $('#terminal-mode').hidden = !active?.inMode;
    $('#terminal-status').textContent = terminalAvailable ? terminalId ? t('Conectado à sessão de texto.') : t('Crie uma sessão para começar.') : t('Instale tmux no PC para usar sessões de texto.');
    if (terminalId && !terminalPaused) {
      const requestedId = terminalId;
      const since = terminalText !== null && terminalHashId === requestedId && terminalHash ? `?since=${encodeURIComponent(terminalHash)}` : '';
      const view = await (await api(`/terminals/${encodeURIComponent(requestedId)}${since}`,{timeout:8000})).json();
      if (generation !== terminalGeneration || requestedId !== terminalId || requestToken !== token || !terminalVisible()) return;
      $('#terminal-mode').hidden = !view.inMode;
      const output = $('#terminal-output');
      const followsTail = output.scrollHeight-output.scrollTop-output.clientHeight < 48;
      const text = view.unchanged === true || typeof view.text !== 'string' ? terminalText : view.text.replace(/\n+$/,'');
      terminalQuietTicks = terminalText === text ? terminalQuietTicks + 1 : 0;
      if (terminalText === text && view.hash) { terminalHash = view.hash; terminalHashId = requestedId; }
      // The hash is kept only for text actually on screen: text held back
      // under a finger comes again on the next read.
      if (terminalText !== text && !terminalReaderBusy(output)) {
        terminalHash = view.hash || ''; terminalHashId = requestedId;
        const before = terminalText, lineHeight = before ? output.scrollHeight / before.split('\n').length : 0;
        const dropped = followsTail ? 0 : terminalLinesDropped(before, text);
        const top = output.scrollTop;
        terminalText = text;
        output.textContent = text;
        keyBarUpdate('term', sessionContext(terminalSessions.find(session => session.id === requestedId)), text);
        if (followsTail) output.scrollTop = output.scrollHeight;
        else if (dropped) output.scrollTop = Math.max(0, top - dropped * lineHeight);
        terminalOwnScrollTop = output.scrollTop;
      }
    }
  } catch (error) {
    if (generation === terminalGeneration && requestToken === token && terminalVisible()) i18n.write($('#terminal-status'),error);
  } finally {
    if (generation === terminalGeneration && terminalVisible()) terminalTimer = setTimeout(() => readTerminals(generation),terminalPaused ? 2000 : TERMINAL_POLL_MS[Math.min(terminalQuietTicks, TERMINAL_POLL_MS.length - 1)]);
  }
}
function updateTerminalNavigation() {
  clearTimeout(terminalTimer);
  const generation = ++terminalGeneration;
  terminalControls();
  if (terminalVisible()) { $('#nav-agent-dot').hidden = true; renderDesktopTerminals(); readTerminals(generation); readAgents(generation); }
  agentWatchSchedule(generation);
}
async function terminalMutation(path,body,method = 'POST') {
  if (terminalBusy || !connected || !token) return null;
  terminalBusy = true; terminalControls();
  const requestToken = token;
  try {
    const result = await (await api(path,{method,headers:{'Content-Type':'application/json'},...(body === undefined ? {} : {body:JSON.stringify(body)})})).json();
    return token === requestToken ? result : null;
  } catch(error) { if (token === requestToken) toast(error,true); return null; }
  finally { terminalBusy = false; terminalControls(); }
}
$('#terminal-new').addEventListener('click',async () => {
  const session = await terminalMutation('/terminals',devSessionSize());
  if (session) { terminalSessions.push(session); selectTerminal(session.id); terminalPaused = false; updateTerminalNavigation(); }
});
$('#terminal-select').addEventListener('change',event => { selectTerminal(event.target.value); terminalPaused = false; updateTerminalNavigation(); });
$('#terminal-pause').addEventListener('click',() => { terminalPaused = !terminalPaused; updateTerminalNavigation(); });
// Command composer: build a command with the full phone keyboard, then Send
// (type + Enter in one atomic call) or Paste (type without running). Every sent
// command joins a reusable history that survives across sessions.
const CMD_HISTORY_KEY = 'ponte-cmd-history';
let cmdHistory = [];
try { const saved = JSON.parse(localStorage.getItem(CMD_HISTORY_KEY) || '[]'); if (Array.isArray(saved)) cmdHistory = saved.filter(item => typeof item === 'string').slice(0, 40); } catch {}
// A line typed at a password prompt is a secret, not a command: never keep it.
const SECRET_PROMPT = /(pass(word|phrase)?|senha|contraseña|\bpin\b|token|otp|verification code|código)[^\n]{0,40}[:?]\s*$/i;
function terminalAsksSecret() {
  const tail = String(terminalText || '').split('\n').filter(line => line.trim()).slice(-1)[0] || '';
  return SECRET_PROMPT.test(tail);
}
function rememberCommand(text) {
  const trimmed = text.trim();
  if (!trimmed || terminalAsksSecret()) return;
  cmdHistory = [trimmed, ...cmdHistory.filter(item => item !== trimmed)].slice(0, 40);
  try { localStorage.setItem(CMD_HISTORY_KEY, JSON.stringify(cmdHistory)); } catch {}
  renderCmdHistory();
}
function renderCmdHistory() {
  // History belongs to the terminal composer only. The screen typing bar types
  // into arbitrary PC fields (passwords included), so it never saves anything.
  const box = $('#cmd-history');
  if (!box) return;
  box.hidden = cmdHistory.length === 0;
  box.innerHTML = cmdHistory.map((cmd, index) => `<button type="button" class="cmd-chip" data-cmd-index="${index}" title="${escaped(cmd)}"><span>${escaped(cmd)}</span></button>`).join('');
}
function growComposer() {
  const box = $('#terminal-input');
  box.style.height = 'auto';
  box.style.height = `${Math.min(140, box.scrollHeight)}px`;
}
async function sendCommand(withEnter) {
  if (terminalSessions.find(s => s.id === terminalId)?.mission) { savePreference(devPreference('session'), terminalId); savePreference(devPreference('mode'), 'session'); devId = terminalId; navigate('dev'); return; }
  const id = terminalId, box = $('#terminal-input'), text = box.value;
  if (!id || !text.trim() || terminalBusy) return;
  const result = await terminalMutation(`/terminals/${encodeURIComponent(id)}/input`, withEnter ? { text, enter: true } : { text });
  if (result) {
    if (withEnter) rememberCommand(text);
    terminalDrafts.delete(id);
    if (terminalId === id && box.value === text) { box.value = ''; growComposer(); }
    updateTerminalNavigation();
  } else if (result === null && connected) {
    toast(t("O comando não entrou. Tente de novo."), true);
  }
}
$('#terminal-send').addEventListener('click', () => sendCommand(true));
$('#terminal-paste').addEventListener('click', () => sendCommand(false));
$('#terminal-clear').addEventListener('click', () => { $('#terminal-input').value = ''; growComposer(); $('#terminal-input').focus(); });
$('#terminal-input').addEventListener('input', growComposer);
$('#terminal-input').addEventListener('focus', () => { setTimeout(syncRemoteViewport, 60); setTimeout(() => $('#terminal-input').scrollIntoView({block:'center',behavior:'smooth'}), 250); });
$('#terminal-input').addEventListener('blur', () => setTimeout(syncRemoteViewport, 60));
$('#terminal-input').addEventListener('keydown', event => {
  // Enter runs the command; Shift+Enter inserts a newline for multi-line input.
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendCommand(true); }
});
$('#cmd-history').addEventListener('click', event => {
  const chip = event.target.closest('[data-cmd-index]');
  if (!chip) return;
  const cmd = cmdHistory[Number(chip.dataset.cmdIndex)];
  if (cmd === undefined) return;
  const box = $('#terminal-input');
  box.value = cmd; growComposer(); box.focus();
  try { box.setSelectionRange(cmd.length, cmd.length); } catch {}
});
renderCmdHistory();

// Optional AI command suggestion: called only on explicit user request,
// displays proposed command + explanation + risk level, and NEVER runs
// automatically — the user must explicitly confirm or insert.
function aiRiskLabel(level) {
  if (level === 'high') return t('Risco alto');
  if (level === 'medium') return t('Risco médio');
  return t('Risco baixo');
}
function setAiStatus(value, isError) {
  const el = $('#terminal-ai-status');
  if (!el) return;
  if (!value) {
    el.hidden = true;
    el.classList.remove('error');
    el.removeAttribute('data-api-code');
    el.removeAttribute('data-api-parameters');
    el.textContent = '';
    return;
  }
  i18n.write(el, value);
  el.classList.toggle('error', !!isError);
  el.hidden = false;
}
function renderAiSuggestion() {
  const card = $('#terminal-ai-card');
  if (!card) return;
  if (!aiSuggestion || !aiSuggestion.command) {
    card.hidden = true;
    return;
  }
  const risk = aiSuggestion.risk_level === 'high' || aiSuggestion.risk_level === 'medium' ? aiSuggestion.risk_level : 'low';
  const riskEl = $('#terminal-ai-risk');
  if (riskEl) {
    riskEl.setAttribute('data-risk', risk);
    riskEl.textContent = aiRiskLabel(risk);
  }
  const cmdEl = $('#terminal-ai-command');
  if (cmdEl) cmdEl.textContent = aiSuggestion.command;
  const expEl = $('#terminal-ai-explanation');
  if (expEl) expEl.textContent = aiSuggestion.explanation || '';
  card.hidden = false;
}
function clearAiSuggestion() {
  aiSuggestion = null;
  renderAiSuggestion();
}
async function requestAiSuggestion() {
  const intentInput = $('#terminal-ai-intent');
  if (!intentInput || aiSuggestBusy) return;
  const intent = intentInput.value.trim();
  if (!intent) {
    setAiStatus(t('Descreva o que você quer fazer primeiro.'), true);
    intentInput.focus();
    return;
  }
  aiSuggestBusy = true;
  clearAiSuggestion();
  setAiStatus(t('Consultando IA…'), false);
  terminalControls();
  try {
    const result = await api('/ai/suggest-command', {
      method: 'POST',
      responseJson: true,
      home: true,
      timeout: 25000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent, lang: i18n.language }),
    });
    if (result && result.ok && typeof result.command === 'string' && result.command.trim()) {
      // Q14 invariant: always require explicit confirmation; never auto-execute.
      aiSuggestion = {
        command: result.command.trim(),
        explanation: typeof result.explanation === 'string' ? result.explanation.trim() : '',
        risk_level: result.risk_level === 'high' || result.risk_level === 'medium' ? result.risk_level : 'low',
        requires_confirmation: true,
      };
      setAiStatus('', false);
      renderAiSuggestion();
    } else {
      clearAiSuggestion();
      setAiStatus({ errorCode: (result && result.errorCode) || 'AI_UNAVAILABLE', message: (result && result.error) || i18n.apiMessage('AI_UNAVAILABLE') }, true);
    }
  } catch (error) {
    clearAiSuggestion();
    setAiStatus(error && error.errorCode ? error : { errorCode: 'AI_UNAVAILABLE', message: i18n.apiMessage('AI_UNAVAILABLE') }, true);
  } finally {
    aiSuggestBusy = false;
    terminalControls();
  }
}
async function confirmAiSuggestion() {
  if (!aiSuggestion || !aiSuggestion.command || !terminalId || terminalBusy || aiSuggestBusy) return;
  const id = terminalId;
  const command = aiSuggestion.command;
  const result = await terminalMutation(`/terminals/${encodeURIComponent(id)}/input`, { text: command, enter: true });
  if (result) {
    rememberCommand(command);
    clearAiSuggestion();
    setAiStatus('', false);
    const intentInput = $('#terminal-ai-intent');
    if (intentInput) intentInput.value = '';
    updateTerminalNavigation();
  } else if (result === null && connected) {
    toast(t('O comando não entrou. Tente de novo.'), true);
  }
}
if ($('#terminal-ai-toggle')) {
  $('#terminal-ai-toggle').addEventListener('click', () => {
    const panel = $('#terminal-ai-panel');
    if (!panel) return;
    const opening = panel.hidden;
    panel.hidden = !opening;
    $('#terminal-ai-toggle').setAttribute('aria-expanded', String(opening));
    if (opening) {
      const input = $('#terminal-ai-intent');
      if (input) input.focus();
    } else {
      clearAiSuggestion();
      setAiStatus('', false);
    }
  });
}
if ($('#terminal-ai-ask')) {
  $('#terminal-ai-ask').addEventListener('click', requestAiSuggestion);
}
if ($('#terminal-ai-intent')) {
  $('#terminal-ai-intent').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      requestAiSuggestion();
    }
  });
}
if ($('#terminal-ai-insert')) {
  $('#terminal-ai-insert').addEventListener('click', () => {
    if (!aiSuggestion || !aiSuggestion.command) return;
    const box = $('#terminal-input');
    if (box) {
      box.value = aiSuggestion.command;
      growComposer();
      box.focus();
    }
    clearAiSuggestion();
    setAiStatus(t('Comando inserido no campo. Revise antes de enviar.'), false);
  });
}
if ($('#terminal-ai-confirm')) {
  $('#terminal-ai-confirm').addEventListener('click', confirmAiSuggestion);
}
if ($('#terminal-ai-cancel')) {
  $('#terminal-ai-cancel').addEventListener('click', () => {
    clearAiSuggestion();
    setAiStatus(t('Sugestão descartada.'), false);
  });
}

// Screen typing bar. The keyboard button opens a thin bar and focuses its
// field inside the same tap (the only way Android shows the soft keyboard).
// The draft stays on the phone until one of two explicit buttons: Fill types
// it on the PC and stops there, Send types it and presses Enter. Nothing else
// presses Enter on the PC: the phone keyboard's action key is Fill, so a login
// form gets its user name, Tab, its password and only then an Enter the user
// chose. The bar types into arbitrary fields, passwords included, so nothing
// typed here is ever saved.
const screenInput = $('#screen-input');
let screenComposing = false;
// The last line that left the phone. `sending` blocks a second tap until the
// PC answers, so a double tap never types twice. `uncertain`: no answer came
// back (timeout, lost link, server error), so the PC may already have typed
// it; the draft stays and repeating it takes a second, deliberate tap.
let screenDelivery = null;
let screenComposerH = -1;
let screenComposerAutomatic = false;
function screenComposerOpen() { return !$('#screen-composer').hidden; }
function screenKeyboardAvailable() { return connected && state?.capabilities?.keyboard !== false; }
// The bar's height is what the monitor must leave free above it. Recompute it
// (and re-fit the stream) only when the textarea actually changed height.
function growScreenInput() {
  screenInput.style.height = 'auto';
  screenInput.style.height = `${Math.min(96, screenInput.scrollHeight)}px`;
  const h = screenComposerOpen() ? ($('#screen-composer').offsetHeight || 0) : 0;
  if (h !== screenComposerH) { screenComposerH = h; syncRemoteViewport(); }
}
function measureScreenComposer() { screenComposerH = -1; growScreenInput(); setTimeout(() => { screenComposerH = -1; growScreenInput(); }, 80); }
// Asking the shell for the IME re-focuses the WebView, which drops the DOM
// focus onto the screen preview (measured on the Redmi): the keyboard opens
// with no field behind it. Put the focus back as the keyboard settles.
let screenFocusTimers = [];
function keepScreenInputFocused() {
  for (const timer of screenFocusTimers) clearTimeout(timer);
  screenFocusTimers = [50, 150, 300, 600].map(ms => setTimeout(() => {
    if (screenComposerOpen() && document.activeElement !== screenInput) screenInput.focus({ preventScroll: true });
  }, ms));
}
function requestNativeScreenKeyboard() {
  if (!navigator.userAgent.includes('PonteAndroid/')) return;
  try {
    if (window.PonteNative && typeof window.PonteNative.showKeyboard === 'function') window.PonteNative.showKeyboard();
    else location.href = 'ponte://keyboard/show';
  } catch { try { location.href = 'ponte://keyboard/show'; } catch {} }
  keepScreenInputFocused();
}
function openScreenComposer({ automatic = false, requestNativeKeyboard = false } = {}) {
  // A general keyboard that silently drops keys is worse than none: only open
  // when the PC can actually accept typed input (wtype present, connected).
  if (!screenKeyboardAvailable()) { toast(connected ? t("Digitação indisponível neste PC.") : t("Reconecte ao PC para usar este controle."), true); return; }
  screenComposing = false;
  screenComposerAutomatic = automatic;
  $('#screen-composer').hidden = false;
  document.body.setAttribute('data-screen-composer', 'true');
  $('#screen-keyboard').setAttribute('aria-pressed', 'true');
  screenInput.focus({ preventScroll: true });
  if (requestNativeKeyboard) requestNativeScreenKeyboard();
  measureScreenComposer();
  controlLayout?.refresh();
  placeScreenStatus();
}
function closeScreenComposer() {
  clearTimeout(keyboardCheckTimer);
  if (!screenComposerOpen()) return;
  if (controlLayout?.editing()) controlLayout.cancel();
  $('#screen-composer').hidden = true;
  $('#screen-composer-tools').hidden = true;
  $('#screen-input-more').setAttribute('aria-pressed', 'false');
  document.body.setAttribute('data-screen-composer', 'false');
  $('#screen-keyboard').setAttribute('aria-pressed', 'false');
  screenInput.value = ''; screenComposing = false; screenComposerH = -1; screenComposerAutomatic = false;
  screenDelivery = null; screenHint();
  for (const timer of screenFocusTimers) clearTimeout(timer);
  screenInput.blur();
  // Blurring the field does not always lower the IME inside the WebView; ask
  // the shell, otherwise an open keyboard types into nothing.
  try { if (navigator.userAgent.includes('PonteAndroid/') && window.PonteNative && typeof window.PonteNative.hideKeyboard === 'function') window.PonteNative.hideKeyboard(); } catch {}
  syncRemoteViewport();
}
// A key that did not reach the PC: keep the draft so it can be sent again.
function failScreenInput() { toast(t("O texto não entrou. Tente de novo."), true); }
function screenHint(message = "Preencher só digita. Enter só com Enviar ou ⏎.", warn = false) {
  const hint = $('#screen-input-hint');
  if (!hint) return;
  hint.setAttribute('data-i18n', message);
  hint.textContent = t(message);
  hint.classList.toggle('warn', warn);
}
function screenTypeBody(text, enter) {
  if (text) return { type: 'keyboard.text', ...(enter ? { text, enter: true } : { text }) };
  return enter ? { type: 'keyboard.key', key: 'Enter' } : null;
}
// 'ok', 'refused' (the PC answered no: nothing typed) or 'uncertain'.
async function screenTypeOutcome({ type, ...payload }) {
  if (!connected) return 'refused';
  try { await api('/action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({type, ...payload}) }); return 'ok'; }
  catch (error) { return error?.status >= 400 && error.status < 500 ? 'refused' : 'uncertain'; }
}
// Fill (enter false) types the draft and stops; Send (enter true) types it
// and presses Enter in the same server action, so the Enter cannot be lost
// between two requests on a relayed link.
function sendScreenText({ enter = false } = {}) {
  if (screenComposing || !screenKeyboardAvailable()) return;
  if (screenDelivery?.state === 'sending') return;
  const text = screenInput.value;
  // A line break is typed as Return by the PC: Fill would hide an Enter in it.
  if (!enter && /[\r\n]/.test(text)) { screenHint("O texto tem quebra de linha, que vira Enter no PC. Tire a quebra ou use Enviar.", true); return; }
  const body = screenTypeBody(text, enter);
  if (!body) { screenHint("Nada para preencher. Digite o texto primeiro.", true); return; }
  const key = `${enter}:${text}`;
  if (screenDelivery?.state === 'uncertain' && screenDelivery.key === key && !screenDelivery.armed) {
    screenDelivery.armed = true;
    screenHint("O PC pode já ter recebido este texto. Confira a tela e toque de novo para repetir.", true);
    return;
  }
  screenDelivery = { state: 'sending', key };
  sendKeys(async () => {
    const outcome = await screenTypeOutcome(body);
    if (outcome !== 'ok') {
      screenDelivery = outcome === 'uncertain' ? { state: 'uncertain', key, armed: false } : null;
      if (outcome === 'uncertain') screenHint("Sem confirmação do PC: o texto pode ter entrado. Confira a tela antes de repetir.", true);
      else failScreenInput();
      return;
    }
    screenDelivery = null;
    screenHint();
    if (screenInput.value !== text) return; // typed more meanwhile: keep the bar
    screenInput.value = ''; growScreenInput();
    if (enter && text) closeScreenComposer(); else screenInput.focus({ preventScroll: true });
  });
}
function fillScreenText() { sendScreenText({ enter: false }); }
function sendScreenEnter() { sendScreenText({ enter: true }); }
// A button tap must not steal focus from the field: that would close the
// keyboard, shift the bar under the finger and lose the tap itself.
for (const name of ['pointerdown','mousedown']) {
  $$('#screen-input-fill,#screen-input-send,#screen-input-more,#screen-input-clear').forEach(element => element.addEventListener(name, event => event.preventDefault()));
}
$('#screen-keyboard').addEventListener('click', () => {
  if (!screenComposerOpen()) { openScreenComposer({ automatic: false, requestNativeKeyboard: true }); return; }
  // The bar is open but the phone keyboard is not (MIUI sometimes ignores the
  // first request, or the user dismissed it with Back): the natural tap is
  // "give me the keyboard", not "close the bar".
  if (document.body.getAttribute('data-screen-keyboard') !== 'true' && navigator.userAgent.includes('PonteAndroid/')) {
    screenComposerAutomatic = false;
    screenInput.focus({ preventScroll: true });
    requestNativeScreenKeyboard();
    return;
  }
  closeScreenComposer();
});
$('#screen-input-close').addEventListener('click', closeScreenComposer);
$('#screen-input-fill').addEventListener('click', fillScreenText);
$('#screen-input-send').addEventListener('click', sendScreenEnter);
// Deliberate entry into the arrange mode: nothing in normal use moves a button.
$('#screen-arrange')?.addEventListener('click', () => {
  $('#screen-composer-tools').hidden = true;
  $('#screen-input-more').setAttribute('aria-pressed', 'false');
  closeShortcuts();
  if (!controlLayout?.enter()) toast(t('Organize os botões no celular.'));
});
$('#screen-input-more').addEventListener('click', () => {
  const open = $('#screen-composer-tools').hidden;
  $('#screen-composer-tools').hidden = !open;
  $('#screen-input-more').setAttribute('aria-pressed', String(open));
  measureScreenComposer();
});
$('#screen-input-clear').addEventListener('click', () => {
  // Nothing was sent yet, so New only clears the phone's draft.
  screenInput.value = ''; growScreenInput();
  screenDelivery = null; screenHint();
  screenInput.focus({ preventScroll: true });
});
// The phone keyboard's action key arrives as a line break: on Gboard as a
// keydown Enter, on IMEs that report keyCode 229 only as an insertLineBreak
// input. Either way it means Fill, never Enter on the PC.
screenInput.addEventListener('beforeinput', event => {
  if (event.inputType !== 'insertLineBreak' && event.inputType !== 'insertParagraph') return;
  event.preventDefault();
  if (!screenComposing && !event.isComposing) fillScreenText();
});
screenInput.addEventListener('input', event => {
  if ((event?.inputType === 'insertLineBreak' || event?.inputType === 'insertParagraph') && /[\r\n]/.test(screenInput.value)) {
    // A WebView that ignored preventDefault left the break in the draft.
    screenInput.value = screenInput.value.replace(/\r?\n/g, '');
    fillScreenText();
  }
  if (screenDelivery?.state === 'uncertain') { screenDelivery = null; screenHint(); }
  growScreenInput();
});
screenInput.addEventListener('compositionstart', () => { screenComposing = true; });
screenInput.addEventListener('compositionend', () => { screenComposing = false; });
screenInput.addEventListener('keydown', event => {
  // Ignore Enter/Backspace mid-IME-composition (isComposing, or Android's 229
  // placeholder keycode): otherwise confirming a candidate sends a stray Enter.
  if (event.isComposing || event.keyCode === 229) return;
  // Ctrl/Cmd+Enter is the deliberate Send of a hardware keyboard; plain Enter
  // (the phone keyboard's action key) only fills.
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); sendScreenEnter(); }
  else if (event.key === 'Enter') { event.preventDefault(); fillScreenText(); }
  else if (event.key === 'Backspace' && !screenInput.value) { event.preventDefault(); sendKeys(() => quietAction('keyboard.key',{key:'BackSpace'})); }
});
screenInput.addEventListener('focus', measureScreenComposer);
screenInput.addEventListener('blur', measureScreenComposer);

// Sessions born at the phone's measured grid (e.g. 52 columns) show their
// width as a fourth option instead of a blank select.
function terminalSizeOptions(cols) {
  const widths = [[40,'Celular · 40 colunas'],[80,'Desktop · 80 colunas'],[120,'Amplo · 120 colunas']];
  const current = widths.some(([width]) => width === cols) ? '' : `<option value="${Number(cols)}">${escaped(t('Atual · {cols} colunas',{cols}))}</option>`;
  $('#terminal-size').innerHTML = current + widths.map(([width, label]) => `<option value="${width}" data-i18n="${label}">${escaped(t(label))}</option>`).join('');
  $('#terminal-size').value = String(cols);
}
$('#terminal-size').addEventListener('change',async event => {
  const id = terminalId;
  if (!id) return;
  await terminalMutation(`/terminals/${encodeURIComponent(id)}/resize`,{cols:Number(event.target.value),rows:24});
  updateTerminalNavigation();
});
$('#terminal-close').addEventListener('click',() => {
  if (!terminalId || terminalBusy) return;
  terminalClosingId = terminalId;
  $('#terminal-close-dialog').showModal();
});
$('#terminal-close-cancel').addEventListener('click',() => $('#terminal-close-dialog').close());
$('#terminal-close-confirm').addEventListener('click',async () => {
  const id = terminalClosingId; terminalClosingId = '';
  $('#terminal-close-dialog').close();
  if (!id) return;
  if (await terminalMutation(`/terminals/${encodeURIComponent(id)}`,undefined,'DELETE')) { terminalDrafts.delete(id); selectTerminal(''); updateTerminalNavigation(); }
});
document.addEventListener('click',async event => {
  const preview = event.target.closest('[data-preview-window]');
  if (preview) {
    const target = (state?.windows || []).find(w => w.address === preview.dataset.previewWindow);
    if (target && await action('window.focus',{address:target.address})) {
      const monitor = (state.monitors || []).find(m => m.id === target.monitor);
      if (monitor) { $('#monitor-select').value = monitor.name; savePreference(monitorKey(),monitor.name); }
      navigate('tela');
    }
  }
});
document.addEventListener('visibilitychange',updateTerminalNavigation);
window.addEventListener('pagehide',() => { clearTimeout(terminalTimer); terminalGeneration++; });
window.addEventListener('ponte-native-resume',() => { nativePaused = false; updateTerminalNavigation(); pollState(); });

// Scroll deltas are coalesced; only one movement request is in flight.
let moveQueue = {dx:0,dy:0,scroll:0};
let moving = false;
let movementTimer = null;
let dragging = false;
let dragTimer = null;

function resetRemoteInput() {
  remoteInputGeneration++;
  clearInterval(movementTimer); movementTimer = null;
  moveQueue = {dx:0,dy:0,scroll:0}; scrollAt = null;
  stopScrollButton();
  resetScreenGesture();
}

async function flushMovement() {
  if (moving || !connected || !state?.capabilities?.mouse) return;
  const dx = Math.max(-1000,Math.min(1000,Math.round(moveQueue.dx)));
  const dy = Math.max(-1000,Math.min(1000,Math.round(moveQueue.dy)));
  const scroll = Math.max(-30,Math.min(30,Math.round(moveQueue.scroll)));
  if (!dx && !dy && !scroll) return;
  if (scroll) moveQueue.scroll -= scroll;
  else { moveQueue.dx -= dx; moveQueue.dy -= dy; }
  moving = true;
  try {
    if (scroll) { const at = scrollAt; scrollAt = null; await api('/action', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'mouse.scroll',dy:Math.round(scroll),...(at || {})})}); }
    else await api('/action', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'mouse.move',dx:Math.round(dx),dy:Math.round(dy)})});
  } catch (error) { moveQueue = {dx:0,dy:0,scroll:0}; toast(error,true); }
  finally {
    moving = false;
    if (!screenPointers.size && (Math.round(moveQueue.dx) || Math.round(moveQueue.dy) || Math.round(moveQueue.scroll))) setTimeout(flushMovement,0);
  }
}
async function stopDrag() { endHoldDrag(); }

// Recording stays local until the explicit send action. Playback is also explicit.
let recorder = null;
let microphoneStream = null;
let recordingBlob = null;
let recordingURL = null;
let recordingChunks = [];
let recordingStartedAt = 0;
let recordingInterval;
let recordingSize = 0;
let recordStarting = false;
let microphoneGeneration = 0;
let pendingMicrophoneRequest = null;
let discardWhenStopped = false;
const audioURLs = new Map();

function recordError(message) { i18n.write($('#record-error'),message); $('#record-error').hidden = !message; }
function closeMicrophone(stream = microphoneStream) {
  stream?.getTracks().forEach(track => track.stop());
  if (microphoneStream === stream) microphoneStream = null;
}
function recordClock() {
  const elapsed = Math.floor((performance.now()-recordingStartedAt)/1000);
  $('#record-timer').textContent = `${String(Math.floor(elapsed/60)).padStart(2,'0')}:${String(elapsed%60).padStart(2,'0')}`;
}
function clearRecording() {
  recordingBlob = null;
  if (recordingURL) { URL.revokeObjectURL(recordingURL); recordingURL = null; }
  $('#record-audio').pause(); $('#record-audio').removeAttribute('src'); $('#record-audio').load();
  $('#record-preview').hidden = true;
  $('#record-button').hidden = false;
  $('#record-button').disabled = false;
  $('#record-button').classList.remove('recording');
  $('#record-button').innerHTML = `${icon('mic')}<span>${h("Começar gravação")}</span>`;
  $('#record-state').textContent = t("PRONTO");
  $('#record-hint').textContent = t("Grave, confira e envie quando quiser.");
  $('#record-timer').textContent = '00:00';
  recordError('');
}
function stopRecording() {
  if (recorder && recorder.state !== 'inactive') {
    $('#record-button').disabled = true;
    $('#record-state').textContent = t('FINALIZANDO');
    recorder.stop();
  }
}
function cancelPendingRecording(message = '') {
  const request = pendingMicrophoneRequest;
  if (!request) return false;
  pendingMicrophoneRequest = null;
  microphoneGeneration += 1;
  clearTimeout(request.timer);
  request.cancel();
  recordStarting = false;
  $('#record-button').disabled = false;
  $('#record-button').innerHTML = `${icon('mic')}<span>${h("Começar gravação")}</span>`;
  $('#record-state').textContent = t("PRONTO");
  $('#record-hint').textContent = t("Grave, confira e envie quando quiser.");
  recordError(message);
  return true;
}
async function startRecording() {
  if (recordStarting || recorder?.state === 'recording') return;
  recordError('');
  if (!window.isSecureContext) { recordError(t("O microfone precisa de uma conexão HTTPS. Abra o endereço seguro do Ponte pelo Tailscale.")); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { recordError(t("Este navegador não oferece gravação de áudio. Abra o Ponte no Chrome ou em outro navegador atualizado.")); return; }
  const generation = ++microphoneGeneration;
  let requestStream = null;
  recordStarting = true;
  $('#record-button').disabled = false;
  $('#record-button').innerHTML = `${icon('close')}<span>${h("Cancelar acesso ao microfone")}</span>`;
  $('#record-state').textContent = t("PERMISSÃO");
  $('#record-hint').textContent = t("Permita o microfone. Você pode cancelar a espera.");
  try {
    const cancellation = new Promise((resolve,reject) => {
      pendingMicrophoneRequest = {
        generation,
        timer:setTimeout(() => {
          if (pendingMicrophoneRequest?.generation === generation) cancelPendingRecording(t("A permissão do microfone não chegou em 25 segundos. Libere o acesso no navegador e tente novamente."));
        },25000),
        cancel:() => reject(Object.assign(new Error(t("Pedido de microfone cancelado.")),{name:'MicrophoneRequestCancelled'}))
      };
    });
    const permission = Promise.resolve(navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})).then(stream => {
      // getUserMedia cannot dismiss the browser prompt. A late answer owns only
      // this stream, so it must never start recording or close a newer stream.
      if (generation !== microphoneGeneration) {
        closeMicrophone(stream);
        throw Object.assign(new Error(t("Pedido de microfone cancelado.")),{name:'MicrophoneRequestCancelled'});
      }
      return stream;
    });
    requestStream = await Promise.race([permission,cancellation]);
    if (generation !== microphoneGeneration) { closeMicrophone(requestStream); return; }
    clearTimeout(pendingMicrophoneRequest?.timer);
    pendingMicrophoneRequest = null;
    const formats = ['audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/ogg','audio/mp4'];
    const supported = formats.find(format => MediaRecorder.isTypeSupported(format));
    if (!supported) throw new Error(t("Nenhum formato de gravação compatível neste navegador. Tente abrir no Chrome."));
    const activeRecorder = new MediaRecorder(requestStream,{mimeType:supported});
    recorder = activeRecorder;
    microphoneStream = requestStream;
    recordingChunks = []; recordingSize = 0; discardWhenStopped = false;
    activeRecorder.ondataavailable = event => {
      if (recorder !== activeRecorder || generation !== microphoneGeneration) return;
      if (event.data.size) { recordingChunks.push(event.data); recordingSize += event.data.size; }
      if (recordingSize > 23*1024*1024 && activeRecorder.state === 'recording') { stopRecording(); recordError(t("Gravação pausada perto do limite de 25 MB. Confira e envie este áudio.")); }
    };
    activeRecorder.onerror = () => {
      closeMicrophone(requestStream);
      if (recorder !== activeRecorder || generation !== microphoneGeneration) return;
      recordError(t("A gravação foi interrompida. Tente gravar novamente.")); stopRecording();
    };
    activeRecorder.onstop = () => {
      closeMicrophone(requestStream);
      if (recorder !== activeRecorder || generation !== microphoneGeneration) return;
      clearInterval(recordingInterval);
      $('#record-button').disabled = false;
      $('#recorder-art').classList.remove('recording'); $('#nav-record-dot').hidden = true;
      if (discardWhenStopped) { clearRecording(); return; }
      recordingBlob = new Blob(recordingChunks,{type:activeRecorder.mimeType || supported});
      if (!recordingBlob.size) { clearRecording(); recordError(t("Nenhum áudio foi capturado. Tente novamente.")); return; }
      if (recordingURL) URL.revokeObjectURL(recordingURL);
      recordingURL = URL.createObjectURL(recordingBlob);
      $('#record-audio').src = recordingURL;
      $('#record-preview').hidden = false; $('#record-button').hidden = true;
      $('#record-state').textContent = t("PRÉVIA");
      $('#record-hint').textContent = t("Ouça antes. O envio é sua escolha.");
    };
    activeRecorder.start(1000);
    recordingStartedAt = performance.now(); recordClock(); recordingInterval = setInterval(recordClock,250);
    $('#record-button').classList.add('recording');
    $('#record-button').innerHTML = `${icon('stop')}<span>${h("Parar gravação")}</span>`;
    $('#record-state').textContent = t("GRAVANDO");
    $('#record-hint').textContent = t("Só você está ouvindo. Pare para conferir.");
    $('#recorder-art').classList.add('recording'); $('#nav-record-dot').hidden = false;
  } catch (error) {
    if (requestStream) closeMicrophone(requestStream);
    if (generation !== microphoneGeneration) return;
    const messages = {NotAllowedError:t("Microfone não permitido. Nas permissões deste site, libere o microfone e tente novamente."),NotFoundError:t("Nenhum microfone encontrado neste dispositivo."),NotReadableError:t("O microfone está ocupado. Feche outros apps que estejam gravando e tente novamente.")};
    recordError(messages[error.name] || error.message || t("Não foi possível abrir o microfone."));
    $('#record-button').innerHTML = `${icon('mic')}<span>${h("Começar gravação")}</span>`;
    $('#record-state').textContent = t("PRONTO");
    $('#record-hint').textContent = t("Grave, confira e envie quando quiser.");
  } finally {
    if (generation === microphoneGeneration) {
      if (pendingMicrophoneRequest?.generation === generation) { clearTimeout(pendingMicrophoneRequest.timer); pendingMicrophoneRequest = null; }
      recordStarting = false;
      $('#record-button').disabled = false;
    }
  }
}
$('#record-button').addEventListener('click', () => {
  if (recordStarting) cancelPendingRecording(t("Acesso ao microfone cancelado. Você pode tentar novamente."));
  else if (recorder?.state === 'recording') stopRecording();
  else startRecording();
});
$('#record-discard').addEventListener('click', clearRecording);
$('#record-send').addEventListener('click', async () => {
  if (!recordingBlob || !connected) { recordError(t("Conecte ao PC para enviar. Sua gravação continua disponível aqui.")); return; }
  if (recordingBlob.size > 25*1024*1024) { recordError(t("O áudio excede 25 MB. Grave uma mensagem mais curta.")); return; }
  $('#record-send').disabled = true; $('#record-discard').disabled = true;
  $('#record-send').innerHTML = h('Enviando…');
  recordError('');
  try {
    await api('/audio',{method:'POST',headers:{'Content-Type':recordingBlob.type},body:recordingBlob,timeout:60000});
    clearRecording(); toast(t("Áudio salvo no PC. Escolha onde ouvir."));
    await loadAudio();
  } catch(error) { recordError(error); }
  finally { $('#record-send').disabled = false; $('#record-discard').disabled = false; $('#record-send').innerHTML = `${h('Enviar ao PC')} ${icon('send')}`; }
});

function formatBytes(bytes) { return i18n.formatBytes(bytes); }
function recordingDate(createdAt) {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return t("Data indisponível");
  return date.toLocaleString(i18n.locale,{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
}
async function loadAudio() {
  if (!connected || audioLoading) return;
  audioLoading = true; $('#audio-refresh').disabled = true;
  if (!audioLoaded) $('#recording-list').innerHTML = `<div class="empty-state">${icon('mic')}<strong>${h("Buscando seus áudios…")}</strong></div>`;
  try {
    const response = await api('/audio');
    const data = await response.json();
    const recordings = data.recordings || [];
    audioLoaded = true;
    const signature = JSON.stringify(recordings);
    if (signature === audioSignature) return;
    audioSignature = signature;
    for (const url of audioURLs.values()) URL.revokeObjectURL(url);
    audioURLs.clear();
    $('#recording-list').innerHTML = recordings.length ? recordings.map(recording => `<article class="recording-card" data-recording="${escaped(recording.id)}"><div class="recording-title">${icon('mic')}<div><strong>${recording.name ? escaped(recording.name) : h('Mensagem de voz')}</strong><span><time data-i18n-date="${escaped(recording.createdAt)}">${escaped(recordingDate(recording.createdAt))}</time> · <span data-i18n-bytes="${Number(recording.size)}">${escaped(formatBytes(recording.size))}</span></span></div></div><div class="recording-actions"><button class="button small" data-audio-play="${escaped(recording.id)}">${icon('monitor')} ${h('Tocar no PC')}</button><button class="button small" data-audio-listen="${escaped(recording.id)}">${icon('headphones')} ${h('Ouvir aqui')}</button></div><audio controls preload="none" hidden></audio></article>`).join('') : `<div class="empty-state">${icon('mic')}<strong>${h("Sua voz ganha um lugar aqui.")}</strong><p>${h("Os áudios enviados aparecem nesta lista.")}</p></div>`;
  } catch(error) {
    if (!audioLoaded) $('#recording-list').innerHTML = `<div class="empty-state">${icon('refresh')}<strong>${h("Não foi possível carregar os áudios.")}</strong><p>${h("Toque em atualizar para tentar novamente.")}</p></div>`;
    toast(error,true);
  } finally { audioLoading = false; $('#audio-refresh').disabled = false; }
}
$('#audio-refresh').addEventListener('click', loadAudio);
$('#recording-list').addEventListener('click', async event => {
  const play = event.target.closest('[data-audio-play]');
  const listen = event.target.closest('[data-audio-listen]');
  if (play) {
    if (!connected || !state?.capabilities?.audio) { toast(t("Reprodução de áudio indisponível no PC."),true); return; }
    play.disabled = true;
    try { await api(`/audio/${encodeURIComponent(play.dataset.audioPlay)}/play`,{method:'POST'}); toast(t("Reproduzindo áudio no PC.")); }
    catch(error) { toast(error,true); }
    finally { play.disabled = false; }
  }
  if (listen) {
    const id = listen.dataset.audioListen;
    const audio = $('audio', listen.closest('.recording-card'));
    listen.disabled = true;
    try {
      if (!audioURLs.has(id)) {
        const response = await api(`/audio/${encodeURIComponent(id)}`);
        audioURLs.set(id,URL.createObjectURL(await response.blob()));
        audio.src = audioURLs.get(id);
      }
      audio.hidden = false;
      try { await audio.play(); } catch { toast(t("Toque no player para ouvir neste dispositivo.")); }
    } catch(error) { toast(error,true); }
    finally { listen.disabled = false; }
  }
});
$('#stop-pc-audio').addEventListener('click', async () => {
  try { await api('/audio/stop',{method:'POST'}); toast(t("Áudio do Ponte parado no PC.")); }
  catch(error) { toast(error,true); }
});

// Images from the phone (a screenshot shared to Ponte, or one picked here) go
// to the PC only where the user points: nothing is uploaded, copied or pasted
// before a destination button is pressed, and Enter is never sent.
const IMAGE_TYPES = ['image/png','image/jpeg','image/webp'];
const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
let imageQueue = [];
let imageIndex = 0;
let imageBusy = false;
const imageTerminalTitles = new Map();
function currentImage() { return imageQueue[imageIndex] || null; }
function imageResult(message, error = false) {
  const element = $('#image-result');
  if (!message) { element.hidden = true; element.textContent = ''; return; }
  i18n.write(element,message); element.classList.toggle('error', error); element.hidden = false;
}
function imageFailure(error) {
  if (error && error.errorCode) return i18n.apiMessage(error.errorCode,error.errorParameters || {},error.message);
  return error && error.message ? error.message : String(error);
}
function renderImageChoice() {
  const item = currentImage();
  $('#image-empty').hidden = !!item;
  $('#image-chosen').hidden = !item;
  if (!item) { $('#image-preview').removeAttribute('src'); return; }
  $('#image-preview').src = item.url;
  $('#image-caption').textContent = `${item.name} · ${formatBytes(item.blob.size)}`;
  $('#image-nav').hidden = imageQueue.length < 2;
  $('#image-position').textContent = t('{current} de {total}',{current:imageIndex + 1,total:imageQueue.length});
  ['#image-copy','#image-paste','#image-save','#image-prev','#image-next'].forEach(selector => { $(selector).disabled = imageBusy; });
  $('#image-paste').disabled = imageBusy || !$('#image-terminal').value;
}
function setImageQueue(items) {
  imageQueue.forEach(item => { if (item.ownURL) URL.revokeObjectURL(item.url); });
  imageQueue = items.map(item => ({...item, url: item.url || URL.createObjectURL(item.blob), ownURL: !item.url}));
  imageIndex = 0; imageResult('');
  renderImageChoice();
}
function acceptImageFiles(files) {
  const items = [];
  for (const file of files) {
    if (IMAGE_TYPES.indexOf(file.type) < 0) { toast(i18n.apiMessage('UNSUPPORTED_IMAGE_FORMAT'), true); continue; }
    if (file.size > IMAGE_MAX_BYTES) { toast(i18n.apiMessage('IMAGE_TOO_LARGE'), true); continue; }
    items.push({blob:file, name:file.name || 'imagem', mime:file.type, uploaded:null});
  }
  if (items.length) setImageQueue(items.slice(0,10));
}
async function loadImageTerminals() {
  const select = $('#image-terminal');
  const previous = select.value;
  let sessions = [];
  try { sessions = (await (await api('/terminals')).json()).sessions || []; } catch {}
  select.innerHTML = sessions.length
    ? sessions.map(session => `<option value="${escaped(session.id)}">${escaped(session.title)}</option>`).join('')
    : `<option value="">${h('Nenhum terminal do Ponte aberto')}</option>`;
  imageTerminalTitles.clear(); sessions.forEach(session => imageTerminalTitles.set(session.id, session.title));
  select.value = sessions.some(session => session.id === previous) ? previous : (sessions.length ? sessions[0].id : '');
  renderImageChoice();
}
async function loadRecentImages() {
  const list = $('#image-list');
  try {
    const { images } = await (await api('/images')).json();
    list.innerHTML = images.length ? images.slice(0,8).map(image => `<article class="image-item"><div><strong>${escaped(image.name)}</strong><span><time data-i18n-date="${escaped(image.createdAt)}">${escaped(recordingDate(image.createdAt))}</time> · <span data-i18n-bytes="${Number(image.bytes)}">${escaped(formatBytes(image.bytes))}</span></span></div><button class="button small" data-image-use="${escaped(image.id)}" data-image-mime="${escaped(image.mime)}" data-image-path="${escaped(image.path)}">${h('Usar')}</button><button class="button small danger-subtle" data-image-delete="${escaped(image.id)}">${h('Apagar')}</button></article>`).join('') : `<p class="hint">${h('Nenhuma imagem enviada ainda.')}</p>`;
  } catch { list.innerHTML = `<p class="hint">${h('Não foi possível carregar os envios.')}</p>`; }
}
function openImageDialog() {
  const dialog = $('#image-dialog');
  if (!dialog.open) dialog.showModal();
  renderImageChoice();
  loadImageTerminals(); loadRecentImages();
}
async function uploadCurrentImage() {
  const item = currentImage();
  if (item.uploaded) return item.uploaded;
  imageResult(t('Enviando imagem…'));
  const response = await api('/images', { method:'POST', headers:{'Content-Type':item.mime}, body:item.blob, timeout:90000 });
  item.uploaded = await response.json();
  return item.uploaded;
}
async function sendImage(kind) {
  const item = currentImage();
  if (!item || imageBusy) return;
  const terminal = $('#image-terminal');
  if (kind === 'paste' && !terminal.value) { imageResult(t('Abra um terminal na aba Terminais para colar o caminho.'), true); return; }
  imageBusy = true; renderImageChoice();
  try {
    const uploaded = await uploadCurrentImage();
    if (kind === 'copy') {
      await api(`/images/${encodeURIComponent(uploaded.id)}/copy`, { method:'POST' });
      imageResult(t('Copiada no PC. Cole com Ctrl+V onde quiser.'));
    } else if (kind === 'paste') {
      await api(`/images/${encodeURIComponent(uploaded.id)}/paste`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({terminal:terminal.value}) });
      imageResult(t('Caminho colado em {terminal}. Confira e aperte Enter lá.',{terminal:imageTerminalTitles.get(terminal.value) || terminal.value}));
    } else imageResult(t('Salva no PC: {path}',{path:uploaded.path}));
    loadRecentImages();
  } catch (error) {
    if (error && error.errorCode === 'IMAGE_NOT_FOUND') item.uploaded = null;
    imageResult(imageFailure(error), true);
  } finally { imageBusy = false; renderImageChoice(); }
}
// Screenshots shared from another app are read by the Android shell and held
// in memory until this page fetches each one once from the shell itself.
async function receiveSharedImages() {
  if (!token || !window.PonteNative || typeof window.PonteNative.sharedImages !== 'function') return;
  let shared = [];
  try { shared = JSON.parse(window.PonteNative.sharedImages()) || []; } catch { return; }
  const items = [];
  for (const entry of shared) {
    try {
      const response = await fetch(`/__ponte_shared/${encodeURIComponent(entry.id)}`, { cache:'no-store' });
      if (!response.ok) continue;
      const blob = await response.blob();
      items.push({blob, name:entry.name || 'print', mime:entry.mime, uploaded:null});
    } catch {}
  }
  if (!items.length) return;
  setImageQueue(items);
  openImageDialog();
}
$('#image-open').addEventListener('click', openImageDialog);
$('#image-close').addEventListener('click', () => $('#image-dialog').close());
$('#image-pick').addEventListener('click', () => $('#image-file').click());
$('#image-pick-other').addEventListener('click', () => $('#image-file').click());
$('#image-file').addEventListener('change', event => { acceptImageFiles([...event.target.files]); event.target.value = ''; });
$('#image-copy').addEventListener('click', () => sendImage('copy'));
$('#image-paste').addEventListener('click', () => sendImage('paste'));
$('#image-save').addEventListener('click', () => sendImage('save'));
$('#image-terminal').addEventListener('change', renderImageChoice);
$('#image-refresh').addEventListener('click', () => { loadRecentImages(); loadImageTerminals(); });
$('#image-prev').addEventListener('click', () => { imageIndex = (imageIndex + imageQueue.length - 1) % imageQueue.length; imageResult(''); renderImageChoice(); });
$('#image-next').addEventListener('click', () => { imageIndex = (imageIndex + 1) % imageQueue.length; imageResult(''); renderImageChoice(); });
$('#image-list').addEventListener('click', async event => {
  const use = event.target.closest('[data-image-use]');
  const remove = event.target.closest('[data-image-delete]');
  if (use) {
    use.disabled = true;
    try {
      const id = use.dataset.imageUse;
      const blob = await (await api(`/images/${encodeURIComponent(id)}`)).blob();
      setImageQueue([{blob, name:`${id}`, mime:use.dataset.imageMime, uploaded:{id, path:use.dataset.imagePath}}]);
    } catch (error) { toast(error,true); }
    finally { use.disabled = false; }
  }
  if (remove) {
    remove.disabled = true;
    try {
      const id = remove.dataset.imageDelete;
      await api(`/images/${encodeURIComponent(id)}`, { method:'DELETE' });
      imageQueue.forEach(item => { if (item.uploaded && item.uploaded.id === id) item.uploaded = null; });
      toast(t('Imagem apagada do PC.')); loadRecentImages();
    } catch (error) { toast(error,true); remove.disabled = false; }
  }
});
window.addEventListener('ponte-native-shared', receiveSharedImages);
receiveSharedImages();

let vitrineData = null;
let vitrineLoadedLang = '';
function renderVitrine() {
  if (!window.PonteVitrine || typeof window.PonteVitrine.render !== 'function') return;
  const opts = {
    lang: i18n.language,
    projects: vitrineData && vitrineData.lang === i18n.language ? vitrineData.projects : null,
    supportUrl: vitrineData ? vitrineData.supportUrl : null,
  };
  window.PonteVitrine.render($('#vitrine-list'), $('#vitrine-support'), opts);
}
async function loadVitrineOnDemand() {
  renderVitrine();
  if (!token || vitrineLoadedLang === i18n.language) return;
  const requestedLang = i18n.language;
  try {
    const data = await api('/vitrine', { responseJson: true, home: true });
    if (data && typeof data === 'object') {
      vitrineData = { projects: data.projects, supportUrl: data.supportUrl || null, lang: requestedLang };
      vitrineLoadedLang = requestedLang;
      renderVitrine();
    }
  } catch {}
}
$('#connection-open').addEventListener('click', () => { $('#connection-dialog').showModal(); loadVitrineOnDemand(); });
$('#connection-close').addEventListener('click', () => { $('#connection-dialog').close(); });
$('#connection-dialog').addEventListener('click', event => {
  const rect = event.currentTarget.getBoundingClientRect();
  if (event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) event.currentTarget.close();
});
$('#unpair-button').addEventListener('click', async () => {
  leaveScreen();
  cancelPendingRecording();
  await stopDrag();
  if (recorder?.state === 'recording') { discardWhenStopped = true; stopRecording(); }
  else clearRecording();
  $$('audio').forEach(audio => { audio.pause(); audio.removeAttribute('src'); });
  token = ''; connected = false; state = null;
  try { localStorage.removeItem(storageKey); } catch {}
  agentAlertsForget();
  if (screenshotURL) URL.revokeObjectURL(screenshotURL);
  screenshotURL = null; $('#screen-image').removeAttribute('src'); $('#screen-image').hidden = true; $('#screen-empty').hidden = false;
  for (const url of audioURLs.values()) URL.revokeObjectURL(url);
  audioURLs.clear(); audioLoaded = false; audioSignature = ''; workspaceSignature = ''; screenWorkspaceSignature = ''; windowSignature = ''; monitorSignature = '';
  $('#connection-dialog').close();
  history.replaceState(null,'',location.pathname+location.search);
  showPairing(); connectOverTailscale();
});
function updateInstalledState() {
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true || navigator.userAgent.includes('PonteAndroid/');
  if (installed) { $('#install-button').hidden = true; $('#install-hint').textContent = t("Ponte instalado. Abra pelo ícone da sua tela inicial."); }
  return installed;
}
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); if (updateInstalledState()) return; deferredInstall = event; $('#install-button').hidden = false; $('#install-hint').textContent = t("Instale para abrir o Ponte direto da tela inicial, como um app."); });
$('#install-button').addEventListener('click', async () => {
  if (!deferredInstall) return;
  await deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null; $('#install-button').hidden = true;
});
window.addEventListener('appinstalled', () => { deferredInstall = null; $('#install-button').hidden = true; $('#install-hint').textContent = t("Ponte instalado. Seu PC ganhou um atalho na tela inicial."); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    leaveScreen();
    clearInterval(movementTimer); movementTimer = null; moveQueue = {dx:0,dy:0,scroll:0};
  } else { pollState(); if (recorder?.state === 'recording') recordClock(); }
});
window.addEventListener('online', pollState);
window.addEventListener('offline', () => { if(token) setConnection(false,t("Este dispositivo está sem conexão.")); });
window.addEventListener('pagehide', () => { leaveScreen(); cancelPendingRecording(); stopRecording(); closeMicrophone(); clearInterval(dragTimer); abortDictation(); });
window.addEventListener('ponte-native-pause', event => {
  nativePaused = true;
  clearTimeout(terminalTimer); terminalGeneration++;
  leaveScreen(); stopDrag();
  if (!event.detail?.awaitingMicrophonePermission) { cancelPendingRecording(); stopRecording(); closeMicrophone(); abortDictation(); }
});
window.addEventListener('hashchange', () => { const page = location.hash.slice(1); if (token) navigate(page); });

const dynamicFields = '#terminal-pause,#home-status,#pc-online,#hostname,#focus-summary,#dialog-hostname,#dialog-status,#window-count,#live-badge,#live-overlay-text,#viewer-monitor-name,#capture-time,#live-note,#record-state,#record-hint,#install-hint,#lights-status,#session-status,#wol-enabled,#terminal-dictate-status,#screen-dictate-status';
$$(dynamicFields).forEach(element => element.removeAttribute('data-i18n'));
$$('#mute-button').forEach(element => element.removeAttribute('data-i18n-aria-label'));
$('#screen-image').removeAttribute('data-i18n-alt');
document.addEventListener('ponte-language-change', () => {
  const ownedText = '#toast,#pair-error,#record-error,#record-state,#record-hint,#install-hint,#connection-banner-text,#terminal-status,#image-result,#agent-reply-status';
  $$(ownedText).forEach(element => { element.textContent = t(element.textContent); });
  const bannerError = i18n.read($('#connection-banner-text'));
  setConnection(connected,bannerError);
  if (state) { renderedAllOnce = false; renderState(); updateCapabilities(); renderDesktopTerminals(); renderMesh(); renderFleet(); }
  else {
    $('#hostname').textContent = t('Conectando…');
    $('#dialog-hostname').textContent = t('Seu Omarchy');
    $('#focus-summary').textContent = t('Buscando a janela em foco…');
    $('#window-count').textContent = t('CARREGANDO');
    $('#viewer-monitor-name').textContent = t('Monitor do PC');
  }
  terminalSessionOptions();
  renderAiSuggestion();
  renderVitrine();
  if (!token) $('#dialog-status').textContent = t('Não conectado');
  let liveMessage = typeof screenStatusMessage === 'string' ? t(screenStatusMessage) : screenStatusMessage;
  if (screenMode === 'reconnecting' && liveSession?.retryDelay) liveMessage = t('{message} Tentando novamente em {seconds}s.',{message:t(liveSession.error?.message || 'Conexão interrompida.'),seconds:liveSession.retryDelay/1000});
  setScreenStatus(screenMode,liveMessage);
  if (screenshotURL) $('#screen-image').alt = t('Monitor {monitor}',{monitor:$('#viewer-monitor-name').textContent});
  updateInstalledState();
  i18n.apply();
  pollState();
});


// A control stays disabled while its own request runs, so a slow OpenRGB or
// lock command cannot be queued twice from repeated taps.
async function runBusy(button, work) {
  if (!button?.id) return work();
  if (busyControls.has(button.id)) return false;
  busyControls.add(button.id); button.disabled = true;
  try { return await work(); }
  finally { busyControls.delete(button.id); button.disabled = !connected; }
}

function renderLights() {
  const section = $('#lights-section');
  if (!section || !state) return;
  const caps = state.capabilities || {};
  const lights = state.lights;
  section.hidden = !caps.lights;
  if (!caps.lights) return;
  const presets = lights?.presets || ['lava','brasa','oceano','aurora','floresta','lua'];
  const names = {lava:t('Lava'),brasa:t('Brasa'),oceano:t('Oceano'),aurora:t('Aurora'),floresta:t('Floresta'),lua:t('Lua')};
  const signature = JSON.stringify([presets,lights?.preset,lights?.sleeping,lights?.incomplete,connected,i18n.language]);
  if (section.dataset.signature === signature) return;
  section.setAttribute('data-signature',signature);
  $('#lights-presets').innerHTML = presets.map(preset => `<button class="workspace lights-preset ${lights && !lights.sleeping && lights.preset === preset ? 'active' : ''}" data-action="lights.preset" data-preset="${escaped(preset)}" aria-pressed="${String(!!lights && !lights.sleeping && lights.preset === preset)}"${connected ? '' : ' disabled'}><span class="lights-swatch" data-preset="${escaped(preset)}"></span>${escaped(names[preset] || preset)}</button>`).join('');
  $('#lights-status').textContent = !lights ? t("Estado das luzes indisponível.") : lights.sleeping ? (lights.incomplete && lights.incomplete.length ? t('Luzes apagadas, menos: {devices}. Toque em Apagar luzes de novo ou em Restaurar luzes.',{devices:lights.incomplete.join(', ')}) : t("Luzes apagadas. Toque em um preset ou em Restaurar.")) : t('Luzes acesas no preset {preset}.',{preset:names[lights.preset] || lights.preset});
}

function renderSession() {
  const section = $('#session-section');
  if (!section || !state) return;
  const session = state.session || {};
  const locked = session.locked;
  $('#session-status').textContent = !session.lockAvailable ? t("Bloqueio do Omarchy indisponível neste PC.") : locked === true ? t("PC bloqueado. Desbloqueie digitando a senha por aqui.") : locked === false ? t("PC desbloqueado.") : t("Estado do bloqueio desconhecido.");
  $('#btn-lock').disabled = !connected || !session.lockAvailable || locked === true || busyControls.has('btn-lock');
  $('#btn-unlock').disabled = !connected || !session.lockAvailable || locked !== true || busyControls.has('btn-unlock');
  $('#btn-unlock').classList.toggle('primary', locked === true);
}

$('#btn-unlock').addEventListener('click', () => { $('#unlock-password').value = ''; $('#unlock-dialog').showModal(); $('#unlock-password').focus?.(); });
$('#unlock-cancel').addEventListener('click', () => $('#unlock-dialog').close());
$('#unlock-dialog-close').addEventListener('click', () => $('#unlock-dialog').close());
$('#unlock-form').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('#unlock-password').value;
  if (!password) { $('#unlock-password').focus?.(); return; }
  $('#unlock-confirm').disabled = true;
  try {
    const ok = await action('session.unlock',{password},t("Senha digitada no PC."));
    if (ok) { $('#unlock-password').value = ''; $('#unlock-dialog').close(); }
  } finally { $('#unlock-confirm').disabled = false; }
});
$('#btn-reboot').addEventListener('click', () => $('#reboot-dialog').showModal());
$('#reboot-cancel').addEventListener('click', () => $('#reboot-dialog').close());
$('#reboot-confirm').addEventListener('click', async () => { $('#reboot-dialog').close(); await action('power.reboot', {}, t("Reiniciando o PC…")); });
$('#btn-suspend').addEventListener('click', () => $('#suspend-dialog').showModal());
$('#suspend-cancel').addEventListener('click', () => $('#suspend-dialog').close());
$('#suspend-confirm').addEventListener('click', async () => { $('#suspend-dialog').close(); await action('power.suspend', {}, t("Suspendendo o PC…")); });

// Dictation: a short recording is transcribed on the PC and typed there. The
// audio is uploaded once and never stored; only the text comes back.
let dictation = null;
// Final messages (what was heard, an error) leave on their own when they float
// over the screen; progress (recording, transcribing) stays until it changes.
const dictationTimers = new Map();
function dictationStatus(element, message, error = false, final = error) {
  if (!element) return;
  clearTimeout(dictationTimers.get(element)); dictationTimers.delete(element);
  if (message) i18n.write(element, message); else element.textContent = '';
  element.hidden = !message;
  element.classList.toggle('error', error);
  if (message && final && element.classList.contains('screen-dictate-status')) {
    dictationTimers.set(element, setTimeout(() => { dictationTimers.delete(element); element.hidden = true; }, screenMessageMs(element.textContent, error)));
  }
}
// The first touch on the monitor means the user is back on the PC: whatever
// was only there to be read goes away (progress stays).
function dismissScreenMessages() {
  for (const [element, timer] of dictationTimers) { clearTimeout(timer); element.hidden = true; }
  dictationTimers.clear();
  if (!$('#toast').hidden) { clearTimeout(toastTimer); $('#toast').hidden = true; }
}
function abortDictation() {
  const current = dictation;
  if (!current) return;
  dictation = null;
  current.discard = true;
  clearTimeout(current.timer);
  try { if (current.recorder && current.recorder.state !== 'inactive') current.recorder.stop(); } catch {}
  current.stream?.getTracks().forEach(track => track.stop());
  current.button.classList.remove('recording');
  current.button.setAttribute('aria-pressed','false');
  current.button.innerHTML = current.idle;
  current.button.disabled = !connected || !state?.capabilities?.stt;
  dictationStatus(current.status,'');
}
async function toggleDictation(button, status, upload) {
  if (dictation && dictation.button === button) {
    if (dictation.recorder?.state === 'recording') { dictationStatus(status,t("Transcrevendo…")); dictation.recorder.stop(); }
    return;
  }
  if (dictation) abortDictation();
  if (!connected) { toast(t("Reconecte ao PC para usar este controle."), true); return; }
  if (!state?.capabilities?.stt) { dictationStatus(status,t("Reconhecimento de voz indisponível no PC. Abra o Sussurro ou o OmniVoice Studio."),true); return; }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { dictationStatus(status,t("Este navegador não oferece gravação de áudio. Abra o Ponte no Chrome ou em outro navegador atualizado."),true); return; }
  const idle = button.innerHTML;
  const current = { button, status, idle, recorder: null, stream: null, discard: false, timer: null };
  dictation = current;
  button.setAttribute('aria-pressed','true');
  dictationStatus(status,t("Permita o microfone…"));
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}}); }
  catch (error) {
    if (dictation === current) { const messages = {NotAllowedError:t("Microfone não permitido. Nas permissões deste site, libere o microfone e tente novamente."),NotFoundError:t("Nenhum microfone encontrado neste dispositivo."),NotReadableError:t("O microfone está ocupado. Feche outros apps que estejam gravando e tente novamente.")}; abortDictation(); dictationStatus(status,messages[error?.name] || error?.message || t("Não foi possível abrir o microfone."),true); }
    else stream?.getTracks().forEach(track => track.stop());
    return;
  }
  if (dictation !== current) { stream.getTracks().forEach(track => track.stop()); return; }
  current.stream = stream;
  const formats = ['audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/ogg','audio/mp4'];
  const supported = formats.find(format => MediaRecorder.isTypeSupported(format));
  if (!supported) { abortDictation(); dictationStatus(status,t("Nenhum formato de gravação compatível neste navegador. Tente abrir no Chrome."),true); return; }
  const chunks = [];
  const recorder = new MediaRecorder(stream,{mimeType:supported});
  current.recorder = recorder;
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  recorder.onerror = () => { if (dictation === current) { abortDictation(); dictationStatus(status,t("A gravação foi interrompida. Tente gravar novamente."),true); } };
  recorder.onstop = async () => {
    stream.getTracks().forEach(track => track.stop());
    clearTimeout(current.timer);
    if (current.discard) return;
    dictation = null;
    button.classList.remove('recording'); button.setAttribute('aria-pressed','false'); button.innerHTML = idle; button.disabled = true;
    const blob = new Blob(chunks,{type:recorder.mimeType || supported});
    try {
      if (!blob.size) throw new Error(t("Nenhum áudio foi capturado. Tente novamente."));
      dictationStatus(status,t("Transcrevendo…"));
      const text = await upload(blob);
      dictationStatus(status,t('Você disse: {text}',{text}),false,true);
    } catch (error) { dictationStatus(status,error,true); }
    finally { button.disabled = !connected || !state?.capabilities?.stt; }
  };
  recorder.start(500);
  button.classList.add('recording');
  button.innerHTML = `${icon('stop')}<span>${h("Parar e enviar")}</span>`;
  dictationStatus(status,t("Gravando… toque de novo para enviar."));
  // A forgotten microphone stops itself after one minute.
  current.timer = setTimeout(() => { if (dictation === current && recorder.state === 'recording') recorder.stop(); },60000);
}
async function uploadDictation(path, blob) {
  const response = await api(path,{method:'POST',headers:{'Content-Type':blob.type},body:blob,timeout:70000});
  return (await response.json()).text || '';
}
$('#terminal-dictate-enter').checked = savedPreference('ponte-dictate-enter','1') !== '0';
$('#terminal-dictate-enter').addEventListener('change', event => savePreference('ponte-dictate-enter', event.target.checked ? '1' : '0'));
$('#terminal-dictate').addEventListener('click', () => {
  const id = terminalId;
  if (!id) { dictationStatus($('#terminal-dictate-status'),t("Crie ou escolha uma sessão antes de falar."),true); return; }
  toggleDictation($('#terminal-dictate'), $('#terminal-dictate-status'), async blob => {
    // Speaking a command drops the transcript into the composer to review, not
    // straight into the shell — you send it with the same button as typed text.
    const text = await uploadDictation('/dictate', blob);
    if (text) { const box = $('#terminal-input'); box.value = box.value ? `${box.value} ${text}` : text; growComposer(); box.focus(); }
    return text;
  });
});
// Home "Start working": one request opens a phone text session already running
// Claude, Codex or a shell, then shows it on the Terminals page. The request is
// typed or dictated into the field first, so it can be reviewed before starting.
let startAgent = ['claude','codex','shell','ssh'].indexOf(savedPreference('ponte-start-agent')) >= 0 ? savedPreference('ponte-start-agent') : 'claude';
let startBusy = false;
let startProjectsToken = '', startProjects = [], startHosts = [];
// The session's place: a ~/Projects folder, or for SSH one of the machines the
// controlled device lists in its private config (ssh.hosts). Shared by Home and Dev.
function fillPlaceSelect(select, agent, projects, hosts) {
  if (agent === 'ssh') {
    const wanted = savedPreference('ponte-start-host');
    select.innerHTML = hosts.map(item => `<option value="${escaped(item.host)}">${escaped(item.label === item.host ? item.host : `${item.label} · ${item.host}`)}</option>`).join('');
    select.value = hosts.some(item => item.host === wanted) ? wanted : (hosts[0] ? hosts[0].host : '');
    return;
  }
  const wanted = savedPreference('ponte-start-project');
  select.innerHTML = `<option value="" data-i18n="Pasta pessoal (~)">${escaped(t('Pasta pessoal (~)'))}</option>${projects.map(name => `<option value="${escaped(name)}">${escaped(name)}</option>`).join('')}`;
  select.value = projects.indexOf(wanted) >= 0 ? wanted : '';
}
function savePlace(agent, value) { savePreference(agent === 'ssh' ? 'ponte-start-host' : 'ponte-start-project', value); }
// A saved SSH choice falls back to Terminal on a device without SSH machines.
const startAgentNow = () => startAgent === 'ssh' && !startHosts.length ? 'shell' : startAgent;
// Recent ~/Projects folders and SSH machines are fetched once per pairing and
// device, when Home shows.
async function loadStartProjects() {
  const key = `${token}|${targetNode}`;
  if (!token || startProjectsToken === key) return;
  const requestToken = startProjectsToken = key;
  try {
    const { projects, hosts } = await (await api('/terminals?projects=1',{timeout:8000})).json();
    if (requestToken !== `${token}|${targetNode}` || !Array.isArray(projects)) return;
    startProjects = projects; startHosts = Array.isArray(hosts) ? hosts : [];
    renderStartAgents(true);
  } catch { if (requestToken === `${token}|${targetNode}`) startProjectsToken = ''; }
}
$('#start-project').addEventListener('change',event => savePlace(startAgentNow(),event.target.value));
function renderStartAgents(refill = false) {
  const agent = startAgentNow();
  $('#start-ssh').hidden = !startHosts.length;
  $$('[data-start-agent]').forEach(button => button.setAttribute('aria-checked',String(button.dataset.startAgent === agent)));
  const label = $('#start-project-label'), place = agent === 'ssh' ? 'MÁQUINA' : 'PASTA';
  if (refill || label.getAttribute('data-i18n') !== place) { label.setAttribute('data-i18n', place); label.textContent = t(place); fillPlaceSelect($('#start-project'), agent, startProjects, startHosts); }
  $('#start-go').disabled = startBusy;
}
$$('[data-start-agent]').forEach(button => button.addEventListener('click',() => { startAgent = button.dataset.startAgent; savePreference('ponte-start-agent',startAgent); renderStartAgents(); }));
renderStartAgents();
$('#start-dictate').addEventListener('click',() => {
  toggleDictation($('#start-dictate'), $('#start-dictate-status'), async blob => {
    const text = await uploadDictation('/dictate', blob);
    if (text) { const box = $('#start-prompt'); box.value = box.value ? `${box.value} ${text}` : text; }
    return text;
  });
});
$('#start-go').addEventListener('click',async () => {
  if (startBusy) return;
  if (!connected || !token) { toast(t("Reconecte ao PC para usar este controle."), true); return; }
  // A shell (or an SSH session) runs its first line as typed, so it goes as one line.
  const agent = startAgentNow(), raw = $('#start-prompt').value;
  const prompt = (agent === 'shell' || agent === 'ssh' ? raw.replace(/\s*\n\s*/g,' ') : raw).trim();
  const body = {...devSessionSize(),agent};
  if (prompt) body.prompt = prompt;
  if ($('#start-project').value) body[agent === 'ssh' ? 'host' : 'project'] = $('#start-project').value;
  startBusy = true; renderStartAgents();
  dictationStatus($('#start-dictate-status'),'');
  const requestToken = token;
  try {
    const session = await (await api('/terminals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
    if (token !== requestToken) return;
    if ($('#start-prompt').value === raw) $('#start-prompt').value = '';
    toast(t('Abrindo {title}…',{title:session.title}));
    terminalSessions.push(session); selectTerminal(session.id); terminalPaused = false; navigate('terminais');
  } catch (error) { if (token === requestToken) dictationStatus($('#start-dictate-status'),error,true); }
  finally { startBusy = false; renderStartAgents(); }
});
window.addEventListener('popstate', () => { const page = location.hash.slice(1); if (token && page) navigate(page); });

// Dev: an agent terminal on the whole screen. It reads the same private tmux
// session as Terminals, with colours (format=ansi), sized to the phone's own
// character grid, and with the keys Claude Code uses a tap away.
const DEV_FONT_MIN = 9, DEV_FONT_MAX = 22, DEV_FONT_DEFAULT = 12, DEV_LINE_HEIGHT = 1.25;
const DEV_TEXT_LIMIT = 16000;
const ANSI_16 = ['#20231e','#e8766b','#a6d189','#e5c07b','#7fb4f0','#c9a0f0','#6fcfd6','#d7dccd','#6b7563','#ff9187','#c3f09a','#ffd68a','#9fcbff','#e1bcff','#8ee6ee','#ffffff'];
// xterm's 256 colours: 16 named, a 6×6×6 cube, then 24 greys.
function ansiColor(index) {
  if (index < 16) return ANSI_16[index];
  const hex = value => (value < 16 ? '0' : '') + value.toString(16);
  if (index < 232) { const n = index - 16, step = value => value ? value * 40 + 55 : 0; return `#${hex(step(Math.floor(n / 36)))}${hex(step(Math.floor(n / 6) % 6))}${hex(step(n % 6))}`; }
  const grey = 8 + (index - 232) * 10; return `#${hex(grey)}${hex(grey)}${hex(grey)}`;
}
function sgrApply(style, source) {
  const params = source === '' ? [0] : source.replace(/:/g,';').split(';').map(value => value === '' ? -1 : Number(value));
  for (let i = 0; i < params.length; i++) {
    const code = params[i] < 0 ? 0 : params[i];
    if (code === 0) { style.fg = style.bg = null; style.bold = style.dim = style.italic = style.underline = style.inverse = style.strike = false; }
    else if (code === 1) style.bold = true;
    else if (code === 2) style.dim = true;
    else if (code === 3) style.italic = true;
    else if (code === 4) style.underline = true;
    else if (code === 7) style.inverse = true;
    else if (code === 9) style.strike = true;
    else if (code === 22) style.bold = style.dim = false;
    else if (code === 23) style.italic = false;
    else if (code === 24) style.underline = false;
    else if (code === 27) style.inverse = false;
    else if (code === 29) style.strike = false;
    else if (code >= 30 && code <= 37) style.fg = ANSI_16[code - 30];
    else if (code === 39) style.fg = null;
    else if (code >= 40 && code <= 47) style.bg = ANSI_16[code - 40];
    else if (code === 49) style.bg = null;
    else if (code >= 90 && code <= 97) style.fg = ANSI_16[code - 82];
    else if (code >= 100 && code <= 107) style.bg = ANSI_16[code - 92];
    else if (code === 38 || code === 48) {
      let color = null;
      if (params[i + 1] === 5 && params[i + 2] >= 0 && params[i + 2] < 256) { color = ansiColor(params[i + 2]); i += 2; }
      else if (params[i + 1] === 2) {
        // 38;2;r;g;b, or the colon form 38:2::r:g:b with an empty colour space.
        let j = i + 2; if (params[j] === -1 && params.length - j > 3) j++;
        const rgb = [params[j], params[j + 1], params[j + 2]];
        if (rgb.every(value => value >= 0 && value < 256)) color = `rgb(${rgb.join(',')})`;
        i = j + 2;
      } else break;
      if (color) { if (code === 38) style.fg = color; else style.bg = color; }
    }
  }
}
function devStyle(style) {
  const fg = style.inverse ? (style.bg || 'var(--dev-bg)') : style.fg, bg = style.inverse ? (style.fg || 'var(--dev-fg)') : style.bg;
  const css = [];
  if (fg) css.push(`color:${fg}`);
  if (bg) css.push(`background:${bg}`);
  if (style.bold) css.push('font-weight:700');
  if (style.dim) css.push('opacity:.6');
  if (style.italic) css.push('font-style:italic');
  if (style.underline || style.strike) css.push(`text-decoration:${[style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].join(' ').trim()}`);
  return css.join(';');
}
// Terminal cells: wide East Asian characters and emoji take two, combining
// marks none. Enough to put the cursor where tmux says it is.
function devCellWidth(code) {
  if (code >= 0x300 && code <= 0x36f || code === 0x200d || code >= 0xfe00 && code <= 0xfe0f) return 0;
  if (code >= 0x1100 && code <= 0x115f || code >= 0x2e80 && code <= 0xa4cf || code >= 0xac00 && code <= 0xd7a3 || code >= 0xf900 && code <= 0xfaff || code >= 0xfe30 && code <= 0xfe4f || code >= 0xff00 && code <= 0xff60 || code >= 0xffe0 && code <= 0xffe6 || code >= 0x1f300 && code <= 0x1faff || code >= 0x20000 && code <= 0x3fffd) return 2;
  return 1;
}
// Claude Code draws these symbols, which no font on the phone has (Droid Sans
// Mono, Roboto, Noto Symbols; ⏸ only as a wide colour emoji): each becomes a
// one-cell look-alike the phone can draw, so columns stay aligned.
const DEV_GLYPHS = {'\u23f4':'\u25c2','\u23f5':'\u25b8','\u23f6':'\u25b4','\u23f7':'\u25be','\u23f8':'\u2016','\u23fa':'\u25cf','\u23f9':'\u25a0','\u23bf':'\u2514'};
const DEV_GLYPH_PATTERN = /[\u23f4-\u23f8\u23fa\u23f9\u23bf]/g;
// Only SGR survives from the server; anything else that slips through is
// dropped, and every character is escaped before it becomes HTML.
function ansiToHtml(text, cursor, rows) {
  const lines = String(text || '').replace(/\n$/,'').split('\n');
  const cursorLine = cursor && cursor.visible && rows > 0 ? lines.length - rows + cursor.y : -1;
  return lines.map((line, index) => {
    const style = {fg:null,bg:null,bold:false,dim:false,italic:false,underline:false,inverse:false,strike:false};
    let html = '', column = 0, cursorDone = index !== cursorLine;
    const flush = (chunk, css) => { if (chunk) html += css ? `<span style="${css}">${escaped(chunk)}</span>` : escaped(chunk); };
    for (const part of line.split(/(\x1b\[[0-9;:]*m)/)) {
      if (/^\x1b\[[0-9;:]*m$/.test(part)) { sgrApply(style, part.slice(2,-1)); continue; }
      const clean = part.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b[^[\]]?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'').replace(DEV_GLYPH_PATTERN, ch => DEV_GLYPHS[ch]);
      const css = devStyle(style);
      if (cursorDone) { flush(clean, css); column += [...clean].reduce((sum, ch) => sum + devCellWidth(ch.codePointAt(0)), 0); continue; }
      let chunk = '';
      for (const ch of clean) {
        if (!cursorDone && column >= cursor.x) { flush(chunk, css); chunk = ''; html += `<span class="dev-cursor">${escaped(ch)}</span>`; cursorDone = true; column += devCellWidth(ch.codePointAt(0)); continue; }
        chunk += ch; column += devCellWidth(ch.codePointAt(0));
      }
      flush(chunk, css);
    }
    if (!cursorDone) html += `${' '.repeat(Math.max(0, cursor.x - column))}<span class="dev-cursor"> </span>`;
    return html;
  }).join('\n');
}
function devGrid(width, height, cellWidth, cellHeight) {
  if (!(width > 0 && height > 0 && cellWidth > 0 && cellHeight > 0)) return null;
  return { cols: Math.max(20, Math.min(240, Math.floor(width / cellWidth))), rows: Math.max(8, Math.min(100, Math.floor(height / cellHeight))) };
}
let devFont = Number(savedPreference('ponte-dev-font', String(DEV_FONT_DEFAULT)));
if (!(devFont >= DEV_FONT_MIN && devFont <= DEV_FONT_MAX)) devFont = DEV_FONT_DEFAULT;
let devId = '', devSessions = [], devHash = '', devHashId = '', devTimer, devGeneration = 0, devBusy = false;
let devLastInput = 0, devIdleDelay = 1000, devFollow = true, devGridNow = null, devPane = null, devBox = '', devResizeTimer;
let devCreating = false, devCatalog = null, devCatalogKey = '', devCatalogGeneration = 0, devCatalogNode = '';
const devPreference = name => `ponte-dev-${targetNode || 'home'}-${name}`;
const devCurrent = () => devSessions.find(session => session.id === devId);
const devRequestId = () => window.crypto?.getRandomValues ? Array.from(window.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('') : `mission_${Date.now()}_${Math.random().toString(36).slice(2)}`;
function devStateLabel(status) { return t(({starting:'Iniciando…',working:'Em execução',ready:'Pronta para continuar',error:'Erro na execução',ended:'Encerrada'})[status] || 'Terminal'); }
function devMissionSummary(session) {
  const m = session.mission;
  if (!m) return t('Outro terminal');
  const machine = m.machineName || (m.machine === 'self' ? targetName() || t('Este nó Ponte') : m.machine.slice(4));
  return `${machine} · ${m.harness} · ${m.effectiveModel || m.model} · ${m.effectiveProvider || m.provider} · ${devStateLabel(m.status)}`;
}
function devVisible() { return currentPage === 'dev' && !!token && !document.hidden && !nativePaused; }
function devStatus(message, error = false) { dictationStatus($('#dev-status'), message, error); }
// The character grid the screen box holds at the current font, or an estimate
// from the window when Dev was never shown (the Home and Terminals buttons).
function devMeasure() {
  const screen = $('#dev-screen'), probe = $('#dev-measure');
  const box = probe && probe.getBoundingClientRect ? probe.getBoundingClientRect() : null;
  const cellWidth = box && box.width ? box.width / 20 : devFont * 0.6, cellHeight = box && box.height ? box.height : devFont * DEV_LINE_HEIGHT;
  if (screen && screen.clientWidth && screen.clientHeight) return devGrid(screen.clientWidth - 16, screen.clientHeight - 12, cellWidth, cellHeight);
  const width = Number(window.innerWidth), height = Number(window.visualViewport && window.visualViewport.height || window.innerHeight);
  return devGrid(Math.min(width, 1160) - 40, height - 300, cellWidth, cellHeight);
}
function devSessionSize() { return devMeasure() || {cols:40,rows:24}; }
function devSortSessions(sessions) {
  const rank = session => session.mission ? 0 : /^(Claude|Codex) /.test(session.title || '') ? 1 : 2;
  return sessions.slice().sort((a, b) => rank(a) - rank(b) || (b.mission?.createdAt || 0) - (a.mission?.createdAt || 0) || String(a.title).localeCompare(String(b.title)));
}
function devRenderSessions() {
  const select = $('#dev-session');
  select.innerHTML = devSessions.length ? devSessions.map(session => `<option value="${escaped(session.id)}">${escaped(session.title)}</option>`).join('') : `<option value="" data-i18n="Nenhuma sessão">${escaped(t('Nenhuma sessão'))}</option>`;
  select.value = devId;
  const session = devCurrent(), mission = session?.mission;
  $('#dev-empty').hidden = !!devId || devCreating;
  $('#dev-new-panel').hidden = !devCreating;
  $('#dev-new').setAttribute('aria-expanded', String(devCreating));
  $('#page-dev').classList.toggle('dev-creating', devCreating);
  $('#page-dev').classList.toggle('dev-structured', !!mission);
  $('#dev-send').textContent = t(devCreating ? 'Iniciar missão' : 'Enviar');
  $('#dev-input-label').textContent = t(devCreating ? 'Sua missão' : 'Continuar conversa');
  $('#dev-send').disabled = devBusy || (devCreating ? !devCatalog : !devId || (!!mission && mission.status !== 'ready'));
  $('#dev-dictate').disabled = devBusy || (!devCreating && !devId);
  ['#dev-open-pc','#dev-paste','#dev-attach'].forEach(selector => { $(selector).disabled = !devId || devCreating || !!mission; $(selector).hidden = devCreating || !!mission; });
  $('#dev-keys').hidden = devCreating || !!mission;
  $('#dev-size').hidden = devCreating || !!mission;
  $('#dev-context').hidden = devCreating || !session;
  $('#dev-context').textContent = session ? `${devMissionSummary(session)}${mission ? ` · ${mission.directory}` : ''}` : '';
  // The count is against the same ceiling of four live terminals the Store enforces.
  $('#dev-missions-count').textContent = t('{count} de 4 ativas', {count: devSessions.filter(s => s.mission?.status !== 'ended').length});
  $('#dev-mission-list').innerHTML = devSessions.map(s => `<button type="button" class="dev-mission-row${s.id === devId && !devCreating ? ' selected' : ''}" data-dev-session="${escaped(s.id)}"><i class="device-dot${s.mission?.status === 'ended' ? '' : ' online'}" aria-hidden="true"></i><svg aria-hidden="true"><use href="#i-chevron"/></svg><strong>${escaped(s.title)}</strong><span>${escaped(devMissionSummary(s))}</span>${s.mission ? `<small>${escaped(new Date(s.mission.updatedAt || s.mission.createdAt).toLocaleTimeString(i18n.locale, {hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}))} · ${escaped(s.mission.origin === 'manual' ? t('Minha missão') : t('Automática'))}</small>` : ''}</button>`).join('');
  keyBarEnable('dev', !!devId && !mission && !devCreating);
  keyBarUpdate('dev', sessionContext(devSessions.find(session => session.id === devId)), null);
  $('#dev-font-down').disabled = devFont <= DEV_FONT_MIN; $('#dev-font-up').disabled = devFont >= DEV_FONT_MAX;
}
function devSelect(id) {
  devId = id; devHash = ''; devHashId = ''; devFollow = true;
  devPane = null; $('#dev-output').innerHTML = ''; devRenderSize(); $('#dev-live').hidden = true; keyBarState.dev.menu = 0;
  devCreating = !id;
  savePreference(devPreference('mode'), id ? 'session' : 'draft');
  if (id) savePreference(devPreference('session'), id);
  $('#dev-input').value = savedPreference(devPreference(id || 'draft')) || ''; devGrow();
  devRenderSessions();
  renderKeyBar('dev');
}
async function devLoadSessions() {
  const requestToken = token, node = targetNode;
  try {
    const listing = await (await api('/terminals',{timeout:8000})).json();
    if (requestToken !== token || node !== targetNode) return;
    devSessions = devSortSessions(listing.sessions || []);
    let pending;
    try { pending = JSON.parse(savedPreference(devPreference('pending-create')) || 'null'); } catch {}
    const reconciled = pending && devSessions.find(s => s.mission?.requestId === pending.requestId);
    if (reconciled) { savePreference(devPreference('pending-create'), ''); savePreference(devPreference('draft'), ''); devSelect(reconciled.id); }
  } catch (error) { devStatus(error, true); return; }
  if (!devSessions.some(session => session.id === devId)) {
    const saved = savedPreference(devPreference('session')) || savedPreference('ponte-dev-session');
    devSelect((devSessions.find(session => session.id === saved) || devSessions[0] || {}).id || '');
  } else devRenderSessions();
}
async function devLoadProjects(force = false) {
  const nodeKey = `${token}|${targetNode}`;
  if (devCatalogNode !== nodeKey) {
    devCatalogNode = nodeKey;
    const saved = savedPreference(devPreference('machine')) || 'self';
    $('#dev-machine').innerHTML = `<option value="self">${escaped(targetName() || t('Este nó Ponte'))}</option>${saved !== 'self' ? `<option value="${escaped(saved)}">${escaped(saved)}</option>` : ''}`;
    $('#dev-machine').value = saved;
  }
  const machine = $('#dev-machine').value || savedPreference(devPreference('machine')) || 'self';
  const key = `${token}|${targetNode}|${machine}`;
  if (!token || (!force && devCatalogKey === key)) return;
  const generation = ++devCatalogGeneration;
  devCatalog = null; devCatalogKey = key;
  $('#dev-harness').disabled = true; $('#dev-model').disabled = true;
  $('#dev-catalog-status').textContent = t('Conferindo capacidades no destino…'); devRenderSessions();
  try {
    const catalog = await (await api(`/terminals?catalog=1&machine=${encodeURIComponent(machine)}`, {timeout:15000})).json();
    if (generation !== devCatalogGeneration || key !== `${token}|${targetNode}|${machine}`) return;
    if (!Array.isArray(catalog.harnesses) || catalog.machine !== machine) throw new Error(t('Catálogo indisponível neste nó.'));
    devCatalog = catalog;
    $('#dev-machine').innerHTML = catalog.machines.map(m => `<option value="${escaped(m.id)}">${escaped(m.id === 'self' ? `${targetName() || catalog.hostname} · Ponte` : m.label)}</option>`).join('');
    $('#dev-machine').value = machine;
    $('#dev-harness').innerHTML = catalog.harnesses.map(h => `<option value="${escaped(h.id)}">${escaped(h.id)}</option>`).join('');
    const preferred = savedPreference(devPreference(`${machine}-harness`));
    $('#dev-harness').value = catalog.harnesses.some(h => h.id === preferred) ? preferred : catalog.harnesses[0]?.id || '';
    $('#dev-harness').disabled = !catalog.harnesses.length;
    $('#dev-directories').innerHTML = catalog.directories.map(d => `<option value="${escaped(d)}"></option>`).join('');
    $('#dev-project').value = savedPreference(devPreference(`${machine}-directory`)) || catalog.home;
    $('#dev-catalog-status').textContent = catalog.harnesses.length ? t('Estas escolhas valem para a próxima missão.') : t('Nenhum harness com modelo configurado neste destino.');
    devRenderAgents();
  } catch (error) { if (generation === devCatalogGeneration) { devCatalogKey = ''; i18n.write($('#dev-catalog-status'), error); } }
  if (generation === devCatalogGeneration) devRenderSessions();
}
function devRenderAgents() {
  const machine = $('#dev-machine').value, harness = $('#dev-harness').value;
  const models = devCatalog?.harnesses.find(h => h.id === harness)?.models || [];
  $('#dev-model').innerHTML = models.map((m, i) => `<option value="${i}">${escaped(m.id)} · ${escaped(m.provider)}</option>`).join('');
  const preferred = savedPreference(devPreference(`${machine}-${harness}-model`));
  const found = models.findIndex(m => `${m.provider}|${m.id}` === preferred);
  $('#dev-model').value = String(Math.max(0, found)); $('#dev-model').disabled = !models.length;
}
function devNewMission() {
  devCreating = true; devStatus('');
  savePreference(devPreference('mode'), 'draft');
  $('#dev-input').value = savedPreference(devPreference('draft')) || '';
  devRenderSessions(); devLoadProjects(); devGrow();
}
// Output is polled only while Dev is on screen: fast for a few seconds after
// each input, then 1 s, backing off to 3 s while nothing changes.
function devDelay() {
  if (Date.now() - devLastInput < 8000) return 350;
  return devIdleDelay;
}
function devSchedule(generation) {
  clearTimeout(devTimer);
  if (generation === devGeneration && devVisible()) devTimer = setTimeout(() => devRead(generation), devDelay());
}
async function devRead(generation) {
  if (generation !== devGeneration || !devVisible()) return;
  const id = devId, requestToken = token;
  if (!id) { devSchedule(generation); return; }
  try {
    const since = devHash && devHashId === id ? `&since=${encodeURIComponent(devHash)}` : '';
    const view = await (await api(`/terminals/${encodeURIComponent(id)}?format=ansi${since}`,{timeout:8000})).json();
    if (generation !== devGeneration || id !== devId || requestToken !== token || !devVisible()) return;
    if (view.mission && devCurrent()) { devCurrent().mission = view.mission; devRenderSessions(); }
    if (view.cols && view.rows) { devPane = {id, cols:view.cols, rows:view.rows}; devRenderSize(); }
    if (view.unchanged === true || typeof view.text !== 'string') devIdleDelay = Math.min(3000, Math.round(devIdleDelay * 1.5));
    else {
      devIdleDelay = 1000;
      const screen = $('#dev-screen');
      $('#dev-output').innerHTML = ansiToHtml(view.text, view.cursor, view.rows);
      keyBarUpdate('dev', sessionContext(devSessions.find(session => session.id === id)), view.text);
      if (devFollow) screen.scrollTop = screen.scrollHeight;
    }
    devHash = view.hash || ''; devHashId = id;
  } catch (error) {
    if (generation !== devGeneration || requestToken !== token) return;
    if (error && (error.errorCode === 'TERMINAL_NOT_FOUND' || error.errorCode === 'TERMINAL_CHANGED')) { devSelect(''); devLoadSessions(); }
    else devStatus(error, true);
  }
  devSchedule(generation);
}
function updateDevNavigation() {
  clearTimeout(devTimer);
  const generation = ++devGeneration;
  if (!devVisible()) return;
  devApplyFont(); devLoadProjects();
  const draft = savedPreference(devPreference('mode')) === 'draft';
  devLoadSessions().then(() => { if (draft && !savedPreference(devPreference('pending-create'))) devNewMission(); devRefit(true); devRead(generation); });
}
function devApplyFont() {
  $('#page-dev').style.setProperty('--dev-font', `${devFont}px`);
  $('#dev-font-down').disabled = devFont <= DEV_FONT_MIN; $('#dev-font-up').disabled = devFont >= DEV_FONT_MAX;
}
// The pane takes the phone's grid only on the tab's own layout events: entering
// the tab, choosing a session, a tap on the size badge (forced), and rotating,
// the keyboard or the font (the grid changed). A read never resizes: a session
// opened on the PC follows the PC window until the phone asks for it back.
function devRefit(force = false) {
  const grid = devMeasure();
  if (!grid) return;
  const changed = !devGridNow || grid.cols !== devGridNow.cols || grid.rows !== devGridNow.rows;
  devGridNow = grid;
  devRenderSize();
  if (changed || force) devQueueResize();
}
// The badge shows the pane size; when it is not the phone's grid (the PC
// window sized it) the lines scroll sideways and a tap fits the pane back.
function devRenderSize() {
  const badge = $('#dev-size'), pane = devPane && devPane.id === devId ? devPane : null, grid = devGridNow;
  const other = !!(pane && grid && (pane.cols !== grid.cols || pane.rows !== grid.rows));
  const size = pane ? `${pane.cols}×${pane.rows}` : '';
  badge.textContent = !other ? size : pane.cols > grid.cols || pane.rows > grid.rows ? t('PC {size} · ajustar',{size}) : t('{size} · ajustar',{size});
  badge.disabled = !other;
  badge.classList.toggle('dev-size-other', other);
}
function devQueueResize() {
  clearTimeout(devResizeTimer);
  devResizeTimer = setTimeout(async () => {
    const id = devId, grid = devGridNow;
    if (!id || !grid || !devVisible() || devCreating || devCurrent()?.mission) return;
    const session = devSessions.find(item => item.id === id), pane = devPane && devPane.id === id ? devPane : session;
    if (pane && pane.cols === grid.cols && pane.rows === grid.rows) return;
    try {
      await api(`/terminals/${encodeURIComponent(id)}/resize`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(grid)});
      if (session) { session.cols = grid.cols; session.rows = grid.rows; }
      if (devId === id) { devPane = {id, cols:grid.cols, rows:grid.rows}; devRenderSize(); }
      devHash = ''; devLastInput = Date.now();
    } catch (error) { devStatus(error, true); }
  }, 300);
}
async function devInput(body) {
  const id = devId, requestToken = token, node = targetNode;
  if (!id || !connected || !token) return false;
  devLastInput = Date.now();
  try {
    await api(`/terminals/${encodeURIComponent(id)}/input`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if (id !== devId || requestToken !== token || node !== targetNode) return false;
    devStatus('');
    devFollow = true; devSchedule(devGeneration);
    return true;
  } catch (error) {
    devStatus(error, true);
    return false;
  }
}
function devGrow() {
  const box = $('#dev-input');
  box.style.height = 'auto';
  box.style.height = `${Math.max(devCreating ? 128 : 88, Math.min(box.scrollHeight || 0, 220))}px`;
}
async function devSend(withEnter) {
  const box = $('#dev-input'), typed = box.value, text = typed.replace(/\r\n?/g,'\n').replace(/\n+$/,'');
  if (devCreating) { if (withEnter) await devCreate(); return; }
  if (!devId || devBusy || !text.trim()) return;
  if (text.length > DEV_TEXT_LIMIT) { devStatus(t('Texto longo demais: até {max} caracteres.',{max:DEV_TEXT_LIMIT}), true); return; }
  devBusy = true; devRenderSessions();
  let requestId;
  if (devCurrent()?.mission) {
    let pending;
    try { pending = JSON.parse(savedPreference(devPreference(`${devId}-pending`)) || 'null'); } catch {}
    if (pending && pending.text !== text) { devBusy = false; devRenderSessions(); devStatus(t('Há um envio sem confirmação. Retome o texto original ou confira as sessões antes de iniciar outra missão.'), true); return; }
    requestId = pending?.requestId || devRequestId();
    savePreference(devPreference(`${devId}-pending`), JSON.stringify({requestId,text}));
  }
  const sent = await devInput(withEnter ? {text, enter:true, ...(requestId ? {requestId} : {})} : {text});
  devBusy = false;
  if (sent && box.value === typed) { box.value = ''; savePreference(devPreference(devId), ''); savePreference(devPreference(`${devId}-pending`), ''); devGrow(); }
  devRenderSessions();
}
async function devCreate() {
  if (devBusy || !connected || !token || !devCatalog) return;
  const machine = $('#dev-machine').value, harness = $('#dev-harness').value;
  const model = devCatalog.harnesses.find(h => h.id === harness)?.models[Number($('#dev-model').value)];
  const prompt = $('#dev-input').value.trim(), directory = $('#dev-project').value.trim();
  if (!prompt || !model || devCatalog.machine !== machine) { devStatus(t('Escreva a missão e confira as escolhas.'), true); return; }
  const selection = {machine,harness,model:model.id,provider:model.provider,directory,prompt};
  let pending;
  try { pending = JSON.parse(savedPreference(devPreference('pending-create')) || 'null'); } catch {}
  if (pending && JSON.stringify(pending.selection) !== JSON.stringify(selection)) { devStatus(t('Há um envio sem confirmação. Retome o texto original ou confira as sessões antes de iniciar outra missão.'), true); return; }
  pending = pending || { selection, requestId:devRequestId() };
  savePreference(devPreference('pending-create'), JSON.stringify(pending));
  devBusy = true; devStatus(''); devRenderSessions();
  const requestToken = token, node = targetNode;
  try {
    const session = await (await api('/terminals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...devSessionSize(),mission:{...selection,requestId:pending.requestId}}),timeout:20000})).json();
    if (requestToken !== token || node !== targetNode) return;
    savePreference(devPreference('pending-create'), ''); savePreference(devPreference('draft'), '');
    savePreference(devPreference(`${machine}-harness`), harness);
    savePreference(devPreference(`${machine}-${harness}-model`), `${model.provider}|${model.id}`);
    savePreference(devPreference(`${machine}-directory`), directory);
    devSessions = devSortSessions(devSessions.filter(s => s.id !== session.id).concat([session]));
    devSelect(session.id); devLastInput = Date.now(); devSchedule(devGeneration);
  } catch (error) {
    if (requestToken === token && node === targetNode) {
      if (['INVALID_MISSION','PROJECT_NOT_ALLOWED','MISSION_OPTION_UNAVAILABLE','MISSION_DESTINATION_UNAVAILABLE','TERMINAL_LIMIT_REACHED'].includes(error.errorCode)) savePreference(devPreference('pending-create'), '');
      devStatus(error, true);
    }
  } finally { devBusy = false; devRenderSessions(); }
}
$('#dev-session').addEventListener('change', event => { devSelect(event.target.value); updateDevNavigation(); });
$('#dev-size').addEventListener('click', () => devRefit(true));
$('#dev-status').addEventListener('click', () => devStatus(''));
$('#dev-new').addEventListener('click', devNewMission);
$('#dev-mission-list').addEventListener('click', event => { const row = event.target.closest('[data-dev-session]'); if (row) { devSelect(row.dataset.devSession); updateDevNavigation(); } });
$('#dev-machine').addEventListener('change', () => { savePreference(devPreference('machine'), $('#dev-machine').value); devLoadProjects(true); });
$('#dev-harness').addEventListener('change', () => { savePreference(devPreference(`${$('#dev-machine').value}-harness`), $('#dev-harness').value); devRenderAgents(); });
$('#dev-model').addEventListener('change', () => { const machine = $('#dev-machine').value, harness = $('#dev-harness').value, model = devCatalog?.harnesses.find(h => h.id === harness)?.models[Number($('#dev-model').value)]; if (model) savePreference(devPreference(`${machine}-${harness}-model`), `${model.provider}|${model.id}`); });
$('#dev-project').addEventListener('change', () => savePreference(devPreference(`${$('#dev-machine').value}-directory`), $('#dev-project').value));
$('#dev-empty-start').addEventListener('click', devNewMission);
$('#dev-send').addEventListener('click', () => devSend(true));
$('#dev-paste').addEventListener('click', () => devSend(false));
$('#dev-input').addEventListener('input', () => { devGrow(); savePreference(devPreference(devCreating ? 'draft' : devId), $('#dev-input').value); });
$('#dev-dictate').addEventListener('click', () => {
  toggleDictation($('#dev-dictate'), $('#dev-status'), async blob => {
    // As in Terminals: the transcript lands in the field to review, not in the agent.
    const text = await uploadDictation('/dictate', blob);
    if (text) { const box = $('#dev-input'); box.value = box.value ? `${box.value} ${text}` : text; devGrow(); savePreference(devPreference(devCreating ? 'draft' : devId), box.value); }
    return text;
  });
});
$('#dev-attach').addEventListener('click', () => $('#dev-file').click());
$('#dev-file').addEventListener('change', async event => {
  const file = event.target.files && event.target.files[0], id = devId;
  event.target.value = '';
  if (!file || !id) return;
  if (IMAGE_TYPES.indexOf(file.type) < 0) { devStatus(i18n.apiMessage('UNSUPPORTED_IMAGE_FORMAT'), true); return; }
  if (file.size > IMAGE_MAX_BYTES) { devStatus(i18n.apiMessage('IMAGE_TOO_LARGE'), true); return; }
  devStatus(t('Enviando imagem…'));
  try {
    const uploaded = await (await api('/images',{method:'POST',headers:{'Content-Type':file.type},body:file,timeout:90000})).json();
    await api(`/images/${encodeURIComponent(uploaded.id)}/paste`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({terminal:id})});
    devStatus(t('Imagem anexada: o caminho foi colado na sessão.'));
    devLastInput = Date.now(); devSchedule(devGeneration);
  } catch (error) { devStatus(imageFailure(error), true); }
});
$('#dev-font-down').addEventListener('click', () => { devFont = Math.max(DEV_FONT_MIN, devFont - 1); savePreference('ponte-dev-font', String(devFont)); devApplyFont(); devRefit(); });
$('#dev-font-up').addEventListener('click', () => { devFont = Math.min(DEV_FONT_MAX, devFont + 1); savePreference('ponte-dev-font', String(devFont)); devApplyFont(); devRefit(); });
// Only a finger (or wheel) stops following the output; a box that changed
// size (rotation, keyboard) keeps following and snaps back to the end.
let devTouchedAt = 0;
['touchstart','wheel','pointerdown'].forEach(name => $('#dev-screen').addEventListener(name, () => { devTouchedAt = Date.now(); }, {passive:true}));
$('#dev-screen').addEventListener('scroll', () => {
  const screen = $('#dev-screen');
  const atEnd = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 8;
  if (atEnd) devFollow = true;
  else if (Date.now() - devTouchedAt < 1500) devFollow = false;
  else if (devFollow) screen.scrollTop = screen.scrollHeight;
  $('#dev-live').hidden = devFollow;
});
$('#dev-live').addEventListener('click', () => { const screen = $('#dev-screen'); devFollow = true; screen.scrollTop = screen.scrollHeight; $('#dev-live').hidden = true; });
// The window lands on the owner's screen, so each session asks once; the
// sessions already confirmed are remembered (the newest 16 ids).
function devOpenConfirmed() {
  let ids; try { ids = JSON.parse(savedPreference('ponte-dev-open-ok', '[]')); } catch { ids = []; }
  return Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)) : [];
}
async function devOpenOnPc() {
  const id = devId;
  if (!id) return;
  const confirmed = devOpenConfirmed().filter(other => other !== id);
  savePreference('ponte-dev-open-ok', JSON.stringify(confirmed.concat(id).slice(-16)));
  try { await api(`/terminals/${encodeURIComponent(id)}/open`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}); devStatus(t('Aberta numa janela do PC.')); }
  catch (error) { devStatus(error, true); }
}
$('#dev-open-pc').addEventListener('click', () => {
  if (!devId) return;
  if (devOpenConfirmed().indexOf(devId) >= 0) devOpenOnPc();
  else $('#dev-open-dialog').showModal();
});
$('#dev-open-cancel').addEventListener('click', () => $('#dev-open-dialog').close());
$('#dev-open-confirm').addEventListener('click', () => { $('#dev-open-dialog').close(); devOpenOnPc(); });
// Scrollbars coming and going (a wider PC pane) change the content box but not
// the box itself, so they never count as a layout change.
if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
  if (!devVisible()) return;
  const screen = $('#dev-screen'), box = `${screen.offsetWidth}×${screen.offsetHeight}`;
  if (devFollow) screen.scrollTop = screen.scrollHeight;
  if (box !== devBox) { devBox = box; devRefit(); }
}).observe($('#dev-screen'));
window.addEventListener('resize', () => { if (devVisible()) devRefit(); });
document.addEventListener('visibilitychange', updateDevNavigation);
window.addEventListener('pagehide', () => { clearTimeout(devTimer); devGeneration++; });
window.addEventListener('ponte-native-resume', updateDevNavigation);
devApplyFont(); devRenderAgents(); devRenderSessions();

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
// ---- Key bar: one row for Dev, Terminals and the screen's typing bar ----
// Head (never scrolls): Enter, Esc, Ctrl+C. Tail (scrolls): what the screen
// asks for now (a numbered menu), the owner's pinned keys and saved commands,
// the most used ones, then the context's default order. The tail is rebuilt
// only when the context changes (session, agent/shell, a menu appearing), so
// it never moves under a finger. The sheet (⋯) floats over the page and lists
// everything by group; it never changes the size of the Dev screen (that
// would resize the agent's pane).
function keyStore(name, fallback) { try { const value = JSON.parse(localStorage.getItem(name) || 'null'); return value && typeof value === 'object' ? value : fallback; } catch { return fallback; } }
function keyPins(ctx) { const all = keyStore('ponte-keys-pinned', {}); return Array.isArray(all[ctx]) ? all[ctx].filter(id => keyById.has(id)) : []; }
function keyUsage(ctx) { const all = keyStore('ponte-keys-usage', {}); return all[ctx] && typeof all[ctx] === 'object' ? all[ctx] : {}; }
function keyCommands() { const list = keyStore('ponte-keys-commands', []); return Array.isArray(list) ? list.filter(item => typeof item === 'string' && item.trim()).slice(0, KEY_COMMAND_LIMIT) : []; }
function keyAvailable(item, bar) { return !!item && !!item[keyBarSurface(bar)]; }
function keyName(item, bar) { return t(bar === 'screen' && item.deskName ? item.deskName : item.name); }
// A numbered choice menu at the bottom of an agent's screen (Claude Code draws
// "❯ 1. Yes", Codex "› 1. Yes"): how many options it offers, or 0.
function keyMenuOptions(text) {
  // A pane taller than its content ends in blank rows: look at the last
  // sixteen rows that hold something.
  const lines = String(text || '').replace(/\x1b\[[0-9;:?]*[ -/]*[@-~]/g, '').replace(/\s+$/, '').split('\n').slice(-16);
  let pointer = false, highest = 0;
  for (const line of lines) {
    const match = /^[\s│|]*([❯›]\s*)?([1-9])[.)]\s+\S/.exec(line);
    // A normal prompt below the choices means that menu is now history.
    if (!match && /^[\s│|]*[>❯›](?:\s|$)/.test(line)) { pointer = false; highest = 0; }
    if (!match) continue;
    if (match[1]) pointer = true;
    highest = Math.max(highest, Number(match[2]));
  }
  return pointer && highest >= 2 ? Math.min(highest, 4) : 0;
}
function keyTailIds(bar, ctx, menu) {
  const now = menu ? [...Array.from({length:menu}, (_, i) => `menu-${i + 1}`), 'up', 'down'] : [];
  const usage = keyUsage(ctx);
  const promoted = Object.keys(usage).filter(id => usage[id] >= KEY_PROMOTE_AFTER).sort((a, b) => usage[b] - usage[a]).slice(0, 6);
  const seen = new Set(KEY_HEAD), ids = [];
  for (const id of [...now, ...keyPins(ctx), ...promoted, ...(KEY_ORDER[ctx] || [])]) {
    if (seen.has(id) || !keyAvailable(keyById.get(id), bar)) continue;
    seen.add(id); ids.push(id);
  }
  return ids;
}
function keyButton(item, bar, extra = '') {
  const name = keyName(item, bar);
  return `<button type="button" class="key-button${item.id === 'enter' ? ' key-enter' : ''}" data-shortcut="${escaped(item.id)}" aria-label="${escaped(name)}" title="${escaped(name)}"${extra}>${escaped(item.label)}</button>`;
}
function commandButton(command, index, editing) {
  return `<button type="button" class="key-button key-command" data-key-command="${index}" title="${escaped(command)}"><span>${escaped(command)}</span>${editing ? '<b aria-hidden="true">✕</b>' : ''}</button>`;
}
function renderKeyBar(bar) {
  const root = keyBarElement(bar), state = keyBarState[bar];
  if (!root) return;
  const oldInput = $('[data-key-command-input]', root);
  const focused = oldInput && document.activeElement === oldInput;
  const selection = focused ? [oldInput.selectionStart, oldInput.selectionEnd] : null;
  if (oldInput) state.commandDraft = oldInput.value;
  const sheetScroll = $('.key-sheet', root)?.scrollTop || 0;
  const ctx = state.ctx || (bar === 'screen' ? 'desk' : 'shell');
  const pins = new Set(keyPins(ctx)), commands = keyCommands();
  const tail = keyTailIds(bar, ctx, state.menu || 0);
  const groups = KEY_GROUPS.map(([group, title]) => {
    const items = KEY_CATALOG.filter(item => item.group === group && keyAvailable(item, bar));
    if (!items.length) return '';
    return `<section><h3>${escaped(t(title))}</h3><div class="key-sheet-keys">${items.map(item => keyButton(item, bar, state.pinning ? ` aria-pressed="${pins.has(item.id)}"` : '')).join('')}</div></section>`;
  }).join('');
  state.shown = `${ctx}:${state.menu || 0}`;
  root.setAttribute('data-key-context', ctx);
  root.setAttribute('data-key-menu', String(state.menu || 0));
  root.innerHTML = `<div class="key-row"><div class="key-head">${KEY_HEAD.map(id => keyButton(keyById.get(id), bar)).join('')}</div>`
    + `<div class="key-tail" role="group" aria-label="${escaped(t('Mais teclas'))}">${tail.map(id => keyButton(keyById.get(id), bar)).join('')}${commands.map((command, index) => commandButton(command, index, false)).join('')}</div>`
    + `<button type="button" class="key-button key-more" data-key-sheet aria-expanded="${state.sheet}" aria-label="${escaped(t('Todos os atalhos'))}" title="${escaped(t('Todos os atalhos'))}">⋯</button></div>`
    + `<div class="key-sheet"${state.sheet ? '' : ' hidden'}><div class="key-sheet-top"><strong>${escaped(t('Atalhos'))}</strong><button type="button" class="button small" data-key-pin aria-pressed="${state.pinning}">${escaped(state.pinning ? t('Pronto') : t('Fixar na fileira'))}</button></div>`
    + (state.pinning ? `<p class="hint">${escaped(t('Toque numa tecla para fixar ou soltar. Toque num comando para apagar.'))}</p>` : '')
    + groups
    + `<section><h3>${escaped(t('Comandos salvos'))}</h3><div class="key-sheet-keys">${commands.map((command, index) => commandButton(command, index, state.pinning)).join('')}</div>`
    + `<div class="key-command-new"><input type="text" data-key-command-input maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${escaped(t('Novo comando, ex.: npm test'))}" aria-label="${escaped(t('Novo comando'))}"><button type="button" class="button small" data-key-command-save>${escaped(t('Salvar'))}</button></div></section></div>`;
  keyBarEnable(bar, state.ready);
  const newInput = $('[data-key-command-input]', root);
  if (newInput) {
    newInput.value = state.commandDraft || '';
    if (focused) { newInput.focus(); if (selection) newInput.setSelectionRange?.(...selection); }
  }
  const sheet = $('.key-sheet', root);
  if (sheet) sheet.scrollTop = sheetScroll;
  // Saved order of the movable keys (public/mobile-control-layout.js); no onChange, no loop.
  if (bar === 'screen') controlLayout?.apply();
}
function keyBarEnable(bar, ready) {
  const root = keyBarElement(bar);
  keyBarState[bar].ready = !!ready;
  if (root) $$('[data-shortcut],[data-key-command]', root).forEach(button => { button.disabled = !ready && !keyBarState[bar].pinning; });
}
// The context of a bar changed (another session, a menu appeared or left).
// Rebuilds the row only when the order would actually change.
// text null: the screen did not change, keep what it asked for.
function keyBarUpdate(bar, ctx, text) {
  const state = keyBarState[bar], menu = ctx === 'desk' ? 0 : text === null ? state.menu : keyMenuOptions(text);
  state.ctx = ctx; state.menu = menu;
  if (state.shown !== `${ctx}:${menu}`) renderKeyBar(bar);
}
function sessionContext(session) { return /^(Claude|Codex|Jcode) /.test(session?.title || '') ? 'agent' : 'shell'; }
function keyCount(ctx, id) {
  const all = keyStore('ponte-keys-usage', {});
  const counts = all[ctx] && typeof all[ctx] === 'object' ? all[ctx] : {};
  counts[id] = Math.min(9999, (Number(counts[id]) || 0) + 1);
  all[ctx] = counts;
  savePreference('ponte-keys-usage', JSON.stringify(all));
}
const keyPause = ms => new Promise(resolve => setTimeout(resolve, ms));
// What one tap sends. A sequence goes one key at a time with a short gap: an
// Escape followed within milliseconds by another key reads as Alt+key.
async function keyBarSend(bar, bodies) {
  const id = bar === 'dev' ? devId : bar === 'term' ? terminalId : '';
  const requestToken = token, node = targetNode, page = currentPage, inputGeneration = remoteInputGeneration;
  const sameTarget = () => connected && token === requestToken && targetNode === node && currentPage === page
    && remoteInputGeneration === inputGeneration && id === (bar === 'dev' ? devId : bar === 'term' ? terminalId : '');
  for (let index = 0; index < bodies.length; index++) {
    if (index) await keyPause(KEY_SEQUENCE_GAP_MS);
    if (!sameTarget()) return false;
    const body = bodies[index];
    let ok;
    if (bar === 'dev') ok = await devInput(body);
    else if (bar === 'term') { ok = !!(terminalId && await terminalMutation(`/terminals/${encodeURIComponent(terminalId)}/input`, body)); updateTerminalNavigation(); }
    else ok = await new Promise(resolve => sendKeys(async () => resolve(sameTarget() && await quietAction(body.text ? 'keyboard.text' : 'keyboard.key', body))));
    if (!ok) { if (bar === 'screen') toast(t("A tecla não chegou ao PC."), true); return false; }
  }
  return true;
}
function keyBodies(item, bar) {
  if (bar === 'screen') return [{key:item.desk}];
  return Array.isArray(item.term) ? item.term : [item.term];
}
function keyCommandBodies(command, bar) { return [{text:command, enter:true}]; }
function keyTogglePin(ctx, id) {
  const all = keyStore('ponte-keys-pinned', {}), list = Array.isArray(all[ctx]) ? all[ctx] : [];
  all[ctx] = list.includes(id) ? list.filter(item => item !== id) : [...list, id].slice(-8);
  savePreference('ponte-keys-pinned', JSON.stringify(all));
}
function keySaveCommand(bar) {
  const input = $('[data-key-command-input]', keyBarElement(bar));
  const command = String(input?.value || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (!command) return;
  const list = [command, ...keyCommands().filter(item => item !== command)].slice(0, KEY_COMMAND_LIMIT);
  savePreference('ponte-keys-commands', JSON.stringify(list));
  input.value = '';
  for (const name of Object.keys(keyBarState)) renderKeyBar(name);
}
function keyBarClick(bar, event) {
  const state = keyBarState[bar], ctx = state.ctx || (bar === 'screen' ? 'desk' : 'shell');
  if (event.target.closest('[data-key-sheet]')) { state.sheet = !state.sheet; if (!state.sheet) state.pinning = false; renderKeyBar(bar); return; }
  if (event.target.closest('[data-key-pin]')) { state.pinning = !state.pinning; renderKeyBar(bar); return; }
  if (event.target.closest('[data-key-command-save]')) { keySaveCommand(bar); return; }
  const commandButton = event.target.closest('[data-key-command]');
  if (commandButton) {
    const index = Number(commandButton.dataset.keyCommand), commands = keyCommands(), command = commands[index];
    if (command === undefined) return;
    if (state.pinning) {
      savePreference('ponte-keys-commands', JSON.stringify(commands.filter((_, at) => at !== index)));
      for (const name of Object.keys(keyBarState)) renderKeyBar(name);
      return;
    }
    if (commandButton.disabled) return;
    try { if (navigator.vibrate) navigator.vibrate(8); } catch {}
    keyBarSend(bar, keyCommandBodies(command, bar));
    return;
  }
  const button = event.target.closest('[data-shortcut]'), item = button && keyById.get(button.dataset.shortcut);
  if (!item || !keyAvailable(item, bar)) return;
  if (state.pinning) {
    if (KEY_HEAD.includes(item.id)) return;
    keyTogglePin(ctx, item.id); renderKeyBar(bar); return;
  }
  if (button.disabled) return;
  try { if (navigator.vibrate) navigator.vibrate(8); } catch {}
  if (!KEY_HEAD.includes(item.id)) keyCount(ctx, item.id);
  keyBarSend(bar, keyBodies(item, bar));
}
for (const bar of Object.keys(keyBarState)) {
  const root = keyBarElement(bar);
  if (!root) continue;
  root.addEventListener('click', event => keyBarClick(bar, event));
  root.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.closest && event.target.closest('[data-key-command-input]')) { event.preventDefault(); keySaveCommand(bar); } });
  keyBarState[bar].ctx = bar === 'screen' ? 'desk' : 'shell';
  renderKeyBar(bar);
}
// The typing bar's keys must not take the focus from its field: that would
// close the phone keyboard and move the bar under the finger.
for (const name of ['pointerdown','mousedown']) keyBarElement('screen')?.addEventListener(name, event => { if (event.target.closest && event.target.closest('button')) event.preventDefault(); });
document.addEventListener('ponte-language-change', () => { for (const bar of Object.keys(keyBarState)) renderKeyBar(bar); });
keyBarEnable('screen', connected);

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
