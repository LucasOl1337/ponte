'use strict';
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
let shortcuts = null;
let controlLayout = null;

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

function closeShortcuts() { if (!($('#shortcut-palette')?.hidden ?? true)) shortcuts?.close(); document.body.setAttribute('data-shortcuts-open', 'false'); }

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

function initLiveStream() {
// Omarchy Super shortcuts and the "Abrir terminal com Pi" preset
// (public/mobile-shortcuts.js). Each combo is one keyboard.combo action: the
// server presses and releases it in a single call, so nothing stays held.
shortcuts = window.PonteShortcuts && $('#shortcut-host') ? window.PonteShortcuts.mountShortcuts($('#shortcut-host'), {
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
// Editable spots of the phone's floating controls (public/mobile-control-layout.js).
controlLayout = window.PonteControlLayout?.mount({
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
$('#live-quality').value = LIVE_PROFILES[savedPreference('ponte-quality','auto')] ? savedPreference('ponte-quality','auto') : 'auto';
$('#live-quality').addEventListener('change',() => { savePreference('ponte-quality',$('#live-quality').value); if (liveSession) startLive(); });
$('#screen-image').addEventListener('load',() => {
  const image = $('#screen-image');
  if (!screenCanvasOn) screenSourceResized(`${image.naturalWidth}x${image.naturalHeight}`);
});
window.addEventListener('resize',applyScreenZoom);
if (window.ResizeObserver) {
  const observer = new window.ResizeObserver(applyScreenZoom);
  // The controls too: the free area changes when buttons hide (typing bar),
  // the workspace strip fills in, or the rail turns into a row.
  for (const selector of ['#screen-preview', '.screen-fabs', '#screen-workspaces']) { const element = $(selector); if (element) observer.observe(element); }
}
}
