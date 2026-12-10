'use strict';
const screenPointers = new Map();
let screenPreview = null;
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
  $('#workspace-drop-targets').innerHTML = ids.map(id => `<button type="button" role="option" class="workspace-drop-target ${id === currentId ? 'current' : ''}" data-drop-workspace="${Number(id)}" aria-selected="false" aria-label="${escaped(t('Mover janela para área {workspace}',{workspace:id}))}">${Number(id)}</button>`).join('');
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

let keyboardCheckTimer = 0;
const TEXT_FOCUS_RETRY_MS = [180, 360, 700, 1100];
const AUTO_KEYBOARD_KEY = 'ponte-auto-keyboard';
let autoKeyboard = true;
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

// typed here is ever saved.
let screenInput = null;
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

function setWindowsPanel(open) {
  $('#screen-windows-panel').hidden = !open;
  $('#screen-windows-toggle').setAttribute('aria-expanded', String(open));
  if (open) { closeShortcuts(); renderWindows(); }
  (window.requestAnimationFrame || (callback => setTimeout(callback, 0)))(() => { applyScreenZoom(); placeScreenStatus(); });
}

function initScreenInput() {
  screenPreview = $('#screen-preview');
  screenInput = $('#screen-input');
  autoKeyboard = savedPreference(AUTO_KEYBOARD_KEY, 'on') !== 'off';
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
for (const name of ['pointerup','pointercancel','lostpointercapture']) screenPreview.addEventListener(name,finishScreenPointer);
screenPreview.addEventListener('contextmenu', event => { event.preventDefault(); });
// Scroll buttons: a press is one step of wheel notches, holding repeats. The
// wheel lands where the last touch was on this monitor, else at the centre of
// what the phone shows, so reading a terminal needs neither the keyboard nor
// a second finger.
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
$('#screen-auto-keyboard').setAttribute('aria-pressed', String(autoKeyboard));
$('#screen-auto-keyboard').addEventListener('click', () => {
  setAutoKeyboard(!autoKeyboard);
  toast(autoKeyboard ? t("Teclado automático ligado: abre ao tocar num campo de texto.") : t("Teclado automático desligado: use o botão do teclado."));
});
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

}
