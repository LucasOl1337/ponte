'use strict';
let screenWide = null;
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
  $('#capability-list').innerHTML = Object.entries(labels).map(([key,label]) => `<div class="capability ${caps[key] ? '' : 'unavailable'}">${icon(caps[key] ? 'check' : 'close')}<span>${escaped(label)}</span></div>`).join('');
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
    let monitorOptionsHtml = monitors.length ? monitors.map(m => `<option value="${escaped(m.name)}">${escaped(window.PonteScreenContext.label(state, m.name))} · ${Number(m.width)} × ${Number(m.height)}${m.focused ? escaped(t(" · em foco")) : ''}</option>`).join('') : `<option value="">${escaped(t("Nenhum monitor disponível"))}</option>`;
    const next = monitors.find(m => m.name === selected) || (!selected && (monitors.find(m => m.focused) || monitors[0]));
    if (!next && monitors.length) monitorOptionsHtml = '<option value="">Escolha um monitor</option>' + monitorOptionsHtml;
    $('#monitor-select').innerHTML = monitorOptionsHtml;
    if (next) { $('#monitor-select').value = next.name; if (!savedPreference(monitorKey())) savePreference(monitorKey(),next.name); }
    else if (monitors.length) { $('#monitor-select').value = ''; }
    if (selected && next?.name !== selected) { liveWanted = false; stopLive(); cancelSnapshot(); setScreenStatus('paused', 'Monitor desconectado. Escolha um monitor para continuar.'); }
    $('#viewer-monitor-name').textContent = screenImageMonitor || next?.name || t("Nenhum monitor");
    $('#screen-monitor-select').innerHTML = monitorOptionsHtml;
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
    $('#window-list').innerHTML = `<div class="empty-state">${icon(query ? 'search' : 'windows')}<strong>${query ? h("Nenhuma janela com esse nome.") : h("Um espaço para começar.")}</strong><p>${query ? h("Tente outro título ou nome de aplicativo.") : h("As janelas abertas no PC aparecerão aqui.")}</p></div>`;
    return;
  }
  $('#window-list').innerHTML = windows.map(window => `<button class="window-card ${window.address === activeAddress ? 'active' : ''}" data-window="${escaped(window.address)}" aria-label="${escaped(t('Focar {title}, área {workspace}',{title:window.title || window.class || t("janela"),workspace:window.workspace?.name || window.workspace?.id || '—'}))}"><span class="window-app-icon">${icon(appIcon(window.class))}</span><span class="window-details"><span>${escaped(window.class || t("Aplicativo"))}</span><strong>${escaped(window.title || t("Janela sem título"))}</strong><small>${escaped(t('Área {workspace}',{workspace:window.workspace?.name || window.workspace?.id || '—'}))}${window.address === activeAddress ? escaped(t(" · em foco")) : ''}</small></span>${icon(window.address === activeAddress ? 'check' : 'arrow')}</button>`).join('');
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
    return `<button type="button" class="screen-workspace ${id === active ? 'active' : ''}" data-screen-workspace="${Number(id)}" aria-label="${escaped(i18n.plural('Ir para área {workspace}, {count} janela','Ir para área {workspace}, {count} janelas',windows,{workspace:id}))}" ${id === active ? 'aria-current="true"' : ''}>${Number(id)}${windows ? '<i aria-hidden="true"></i>' : ''}</button>`;
  }).join('');
  placeScreenStatus();
}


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

async function connectOverTailscale() {
  $('#pair-error').hidden = true;
  $('#pair-retry').hidden = true;
  i18n.write($('#pair-status'), t("Conectando ao seu PC pela rede Tailscale…"));
  if (await autoPair()) { enterApp('tela'); toast(t("Conectado pela sua rede Tailscale.")); return; }
  i18n.write($('#pair-status'), t("Não achei seu PC. Confira que os dois estão no mesmo Tailscale e que o PC está ligado."));
  $('#pair-retry').hidden = false;
}

function initStateView() {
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
screenWide = window.matchMedia?.('(min-width:960px) and (min-height:601px)');
screenWide?.addEventListener?.('change', event => {
  if (currentPage !== 'tela') return;
  if (event.matches && !($('#shortcut-palette')?.hidden ?? true)) return;
  setWindowsPanel(event.matches);
});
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
}
