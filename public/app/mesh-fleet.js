'use strict';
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
    return `<button type="button" class="button small${primary}" data-device-go="${escaped(name)}" data-device-id="${id}">${escaped(deviceWord('action', name))}</button>`;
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

function initMeshFleet() {
$('#home-machines-list').addEventListener('click', event => {
  const button = event.target.closest('[data-home-machine]');
  if (!button || button.disabled) return;
  const device = deviceById(button.dataset.homeMachine);
  if (device?.can?.screen?.ok && device.status !== 'offline') void selectMachine(device.id);
  else if (device?.can?.pair?.ok) void meshAction('mesh.pair', {peer:device.id});
});
$('#home-machines-refresh').addEventListener('click', () => { machineSelectionError = ''; void loadDevices({force:true, deep:true}); });
$('#home-machines-connect').addEventListener('click', () => { void loadDevices({force:true}); });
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

}
