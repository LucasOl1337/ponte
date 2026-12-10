'use strict';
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

const CMD_HISTORY_KEY = 'ponte-cmd-history';
let cmdHistory = [];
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

// Sessions born at the phone's measured grid (e.g. 52 columns) show their
// width as a fourth option instead of a blank select.
function terminalSizeOptions(cols) {
  const widths = [[40,'Celular · 40 colunas'],[80,'Desktop · 80 colunas'],[120,'Amplo · 120 colunas']];
  const current = widths.some(([width]) => width === cols) ? '' : `<option value="${Number(cols)}">${escaped(t('Atual · {cols} colunas',{cols}))}</option>`;
  $('#terminal-size').innerHTML = current + widths.map(([width, label]) => `<option value="${Number(width)}" data-i18n="${escaped(label)}">${escaped(t(label))}</option>`).join('');
  $('#terminal-size').value = String(cols);
}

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


function initTerminalsUi() {
  try { const saved = JSON.parse(localStorage.getItem(CMD_HISTORY_KEY) || '[]'); if (Array.isArray(saved)) cmdHistory = saved.filter(item => typeof item === 'string').slice(0, 40); } catch {}
{
  const output = $('#terminal-output');
  output.addEventListener('touchstart', () => { terminalTouching = true; }, { passive: true });
  for (const name of ['touchend','touchcancel']) output.addEventListener(name, () => { terminalTouching = false; terminalScrolledAt = Date.now(); }, { passive: true });
  output.addEventListener('scroll', () => { if (Math.abs(output.scrollTop - terminalOwnScrollTop) > 1) terminalScrolledAt = Date.now(); }, { passive: true });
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

}
