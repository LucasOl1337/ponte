'use strict';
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

function updateInstalledState() {
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true || navigator.userAgent.includes('PonteAndroid/');
  if (installed) { $('#install-button').hidden = true; $('#install-hint').textContent = t("Ponte instalado. Abra pelo ícone da sua tela inicial."); }
  return installed;
}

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

let startAgent = 'claude';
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

function renderStartAgents(refill = false) {
  const agent = startAgentNow();
  $('#start-ssh').hidden = !startHosts.length;
  $$('[data-start-agent]').forEach(button => button.setAttribute('aria-checked',String(button.dataset.startAgent === agent)));
  const label = $('#start-project-label'), place = agent === 'ssh' ? 'MÁQUINA' : 'PASTA';
  if (refill || label.getAttribute('data-i18n') !== place) { label.setAttribute('data-i18n', place); label.textContent = t(place); fillPlaceSelect($('#start-project'), agent, startProjects, startHosts); }
  $('#start-go').disabled = startBusy;
}

function formatBytes(bytes) { return i18n.formatBytes(bytes); }
function recordingDate(createdAt) {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return t("Data indisponível");
  return date.toLocaleString(i18n.locale,{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
}

function initMediaUi() {
  startAgent = ['claude','codex','shell','ssh'].indexOf(savedPreference('ponte-start-agent')) >= 0 ? savedPreference('ponte-start-agent') : 'claude';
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
$('#start-project').addEventListener('change',event => savePlace(startAgentNow(),event.target.value));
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

}
