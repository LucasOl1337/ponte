'use strict';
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
let agentShowAuto = false;
let agentNoticesOn = true;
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
const AGENT_CARD_ATTRS = new Set(['data-preview-window', 'data-agent-id', 'data-ponte-session']);
function agentCard(attrName, attrValue, kind, title, state, stateLabel, detail, extra) {
  const attr = AGENT_CARD_ATTRS.has(attrName) ? `${attrName}="${escaped(attrValue)}"` : '';
  return `<button class="agent-card" ${attr} data-state="${escaped(state)}"><span><span class="agent-kind">${escaped(kind)}</span><strong>${escaped(title)}</strong><small>${escaped(detail)}</small>${(extra || []).filter(Boolean).map(text => `<small title="${escaped(text)}">${escaped(text)}</small>`).join('')}</span><span class="agent-state" data-state="${escaped(state)}">${escaped(stateLabel)}</span></button>`;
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
      if (item.kind === 'terminal' && item.where.address) cards.push(agentCard('data-preview-window', item.where.address, t('Terminal'), item.title, 'terminal', t('Aberto'), `${agentWhere(item)} · ${t('Focar e ver no monitor')}`));
      else cards.push(agentCard('data-agent-id', item.id, agentKindLabel(item.kind), item.title, item.state, agentStateLabel(item), agentSummary(item),[agentRole(item),agentModel(item),item.activity && item.activity.text]));
      });
    });
  } else {
    // A phone whose native shell predates the agent routes still lists windows.
    (state && state.windows || []).filter(w => appIcon(w.class) === 'terminal').forEach(w => cards.push(agentCard('data-preview-window', w.address, t('Terminal'), w.title || w.class, 'terminal', t('Aberto'), t('Focar e ver no monitor'))));
  }
  terminalSessions.forEach(session => {
    if (!linked[session.id]) cards.push(agentCard('data-ponte-session', session.id, t('Terminal'), session.title || t('Terminal'), 'terminal', t('Aberto'), t('Sessão do Ponte')));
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

function initAgentsUi() {
  agentShowAuto = savedPreference('ponte-agents-auto') === 'show';
  agentNoticesOn = savedPreference('ponte-agent-notices') !== 'off';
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
window.addEventListener('ponte-native-alerts', event => { agentAlertsNative = String(event.detail || ''); agentNoticesRender(); });
window.addEventListener('ponte-native-agent', agentOpenFromNative);
window.addEventListener('ponte-native-resume', () => { agentAlertsSync(); agentOpenFromNative(); });
agentNoticesRender();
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
}
