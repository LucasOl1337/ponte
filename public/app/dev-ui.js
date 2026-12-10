'use strict';
let devTouchedAt = 0;
let devFont = DEV_FONT_DEFAULT;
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

function initDevUi() {
  devFont = Number(savedPreference('ponte-dev-font', String(DEV_FONT_DEFAULT)));
  if (!(devFont >= DEV_FONT_MIN && devFont <= DEV_FONT_MAX)) devFont = DEV_FONT_DEFAULT;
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
devTouchedAt = 0;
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

}
