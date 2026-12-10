import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { makeDocument,makeWindow } from './helpers/dom.mjs';
import { APP_MODULE_SOURCES, runAppWithModules } from './helpers/app-scripts.mjs';
const read = name => readFile(new URL(`../public/${name}`,import.meta.url),'utf8');
const [html,runtime,app,progressHTML,progressScript,progressJSON,controlLayoutScript] = await Promise.all(['index.html','i18n.js','app.js','progress.html','progress.js','progress.json','mobile-control-layout.js'].map(read));
const fixture={hostname:'test-desktop',windows:[{address:'0x123',title:'Notes <private>',class:'editor',workspace:{id:1,name:'1'}}],activeWindow:{address:'0x123',title:'Notes <private>',workspace:{id:1}},workspaces:[{id:1,name:'1',windows:1,monitor:'TEST-1'},{id:-99,name:'special:scratchpad',windows:0}],monitors:[{id:0,name:'TEST-1',width:1920,height:1080,focused:true}],volume:{value:0.3,muted:false},capabilities:{keyboard:true,mouse:true,screenshot:true,live:true,audio:true},warnings:[]};
function harness({stored={},page=html,runApp=false,response}={}){
 const document=makeDocument(page),window=makeWindow();const saved=new Map(Object.entries(stored));const calls=[];let timer=0;
 const context=vm.createContext({document,window,localStorage:{getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)},navigator:{language:'pt-BR',languages:['pt-BR'],userAgent:'Test browser'},location:{hash:'',pathname:'/',search:''},history:{replaceState(){}},CustomEvent:class{constructor(type,{detail}={}){this.type=type;this.detail=detail;}},Intl,Date,Error,TypeError,TextDecoder,Uint8Array,AbortController,URL,Blob,performance,setTimeout:()=>++timer,clearTimeout(){},setInterval:()=>++timer,clearInterval(){},fetch:async(path,options)=>{calls.push({path,options});return response?response(path,options):{ok:true,json:async()=>path==='/api/audio'?{recordings:[]}:fixture};}});
 vm.runInContext(runtime,context);if(runApp)runAppWithModules(context,app);
 return{context,window,document,saved,calls,i18n:window.PonteI18n,el:selector=>document.querySelector(selector),run:source=>vm.runInContext(source,context)};
}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};

test('English is the fixed first-run language even on a Portuguese browser; keys and HTML bindings are complete',()=>{
 const h=harness();assert.equal(h.i18n.language,'en');assert.equal(h.document.documentElement.lang,'en');assert.equal(h.document.title,'Ponte — your Omarchy, within reach');assert.equal(h.el('.nav-item[data-nav="voz"]').textContent.trim(),'Voice');assert.equal(h.el('#screen-dictate').getAttribute('aria-label'),'Dictate to the PC');assert.equal(h.el('#open-screen').textContent.trim(),'Open screen');
 for(const name of ['data-i18n','data-i18n-aria-label','data-i18n-placeholder','data-i18n-title','data-i18n-alt','data-i18n-content'])for(const el of h.document.querySelectorAll(`[${name}]`))assert.ok(Object.hasOwn(h.i18n.messages,el.getAttribute(name)),el.getAttribute(name));
 for(const source of [app,...APP_MODULE_SOURCES,progressScript,controlLayoutScript])for(const match of source.matchAll(/\b(?:t|h)\((['"])(.*?)\1/g))assert.ok(Object.hasOwn(h.i18n.messages,match[2]),match[2]);
});

test('Portuguese selection persists across reload, synchronizes the selector, and sets DOM locale before title',()=>{
 const h=harness();h.i18n.setLanguage('pt');assert.equal(h.saved.get('ponte-language'),'pt');assert.equal(h.document.documentElement.lang,'pt-BR');assert.equal(h.el('[data-language-select]').value,'pt');assert.equal(h.document.title,'Ponte — seu Omarchy, por perto');assert.equal(h.el('#screen-dictate').getAttribute('aria-label'),'Ditar para o PC');assert.ok(h.document.titleEvents.filter(event=>event.title==='Ponte — seu Omarchy, por perto').every(event=>event.lang==='pt-BR'));
 const reloaded=harness({stored:Object.fromEntries(h.saved)});assert.equal(reloaded.i18n.language,'pt');assert.equal(reloaded.el('.nav-item[data-nav="voz"]').textContent.trim(),'Voz');reloaded.i18n.setLanguage('en');assert.equal(reloaded.document.documentElement.lang,'en');assert.equal(reloaded.saved.get('ponte-language'),'en');
});

test('Locale handles plurals, decimal sizes, parameterized feedback and escaped HTML',()=>{
 const h=harness();assert.equal(h.i18n.plural('{count} JANELA','{count} JANELAS',1),'1 WINDOW');assert.equal(h.i18n.plural('{count} JANELA','{count} JANELAS',2),'2 WINDOWS');assert.equal(h.i18n.formatBytes(1.5*1024*1024),'1.5 MB');const feedback=h.i18n.t('Área {workspace} em foco.',{workspace:'2'});assert.equal(feedback,'Workspace 2 focused.');assert.ok(h.i18n.html('Área {workspace}',{workspace:'<img src=x onerror=alert(1)>'}).includes('&lt;img'));h.i18n.setLanguage('pt');assert.equal(h.i18n.formatBytes(1.5*1024*1024),'1,5 MB');assert.equal(h.i18n.t(feedback),'Área 2 em foco.');
});

test('Ownership checks use own properties only, without Object.hasOwn',()=>{
 const h=harness();assert.equal(h.i18n.t('X {toString} Y',{toString:'Z'}),'X Z Y');assert.equal(h.i18n.t('X {toString} Y',{}),'X {toString} Y');assert.equal(h.i18n.t('X {constructor} Y',{}),'X {constructor} Y');assert.equal(h.i18n.apiMessage('WOL_INSTRUCTIONS',{interface:'enp12s0',mac:'d8:43:ae:8b:e8:a8'}),'Enable Wake-on-LAN in UEFI/BIOS (Power On By PCI-E) and Linux with sudo ethtool -s enp12s0 wol g. Wake with Magic Packet to d8:43:ae:8b:e8:a8 on UDP port 9.');
});

test('Every app page works in English, including internal Windows navigation and safe dynamic workspace labels',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();assert.equal(h.el('#hostname').textContent,'test-desktop');assert.equal(h.el('#window-count').textContent,'1 WINDOW');assert.equal(h.el('[data-window]').getAttribute('aria-label'),'Focus Notes <private>, workspace 1');assert.equal(h.el('#home-workspaces').querySelectorAll('button').length,1);
 h.run("navigate('inicio')");assert.equal(h.el('#page-inicio').hidden,false);for(const page of ['tela','controle','terminais','janelas','voz']){h.run(`navigate('${page}')`);assert.equal(h.el('#page-'+(['controle','janelas'].includes(page)?'tela':page)).hidden,false);assert.equal(h.el(`.nav-item[data-nav="${['controle','janelas'].includes(page)?'tela':page}"]`).getAttribute('aria-current'),'page');}await flush();assert.match(h.el('#recording-list').textContent,/No recordings yet/);assert.ok(h.calls.every(call=>call.options.headers['Accept-Language']==='en'));assert.ok(h.calls.every(call=>!call.options.method||call.options.method==='GET'));
});

test('Changing language preserves drafted text, selection, active controls, preview and live session without sending actions',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();h.run("navigate('tela')");const textarea=h.el('#terminal-input');textarea.value='Draft with accents: Olá 👋';textarea.selectionStart=6;textarea.selectionEnd=10;textarea.focus();h.el('#window-search').value='Notes';h.el('#live-quality').value='sharp';h.el('#record-audio').src='blob:preview';h.el('#record-preview').hidden=false;
 h.run("recordingURL='blob:preview';recordingBlob=new Blob(['synthetic']);screenMode='live';screenStatusMessage='';lastScreenTimestamp=1770000000000;liveSession={monitor:'TEST-1',profileLabel:'Mais nítido · até 6 quadros/s'};screenshotURL='blob:screen';screenZoomed=true;$('#record-state').textContent=t('PRÉVIA');$('#record-hint').textContent=t('Ouça antes. O envio é sua escolha.');");const live=h.run('liveSession');const blob=h.run('recordingBlob');h.i18n.setLanguage('pt');await flush();
 assert.equal(textarea.value,'Draft with accents: Olá 👋');assert.equal(textarea.selectionStart,6);assert.equal(textarea.selectionEnd,10);assert.equal(h.document.activeElement,textarea);assert.equal(h.el('#window-search').value,'Notes');assert.equal(h.el('#live-quality').value,'sharp');assert.equal(h.el('#record-audio').src,'blob:preview');assert.equal(h.el('#record-preview').hidden,false);assert.equal(h.run('recordingBlob'),blob);assert.equal(h.run('liveSession'),live);assert.equal(h.run('currentPage'),'tela');assert.equal(h.el('#record-state').textContent,'PRÉVIA');assert.equal(h.el('#live-badge').textContent,'AO VIVO');assert.match(h.el('#capture-time').textContent,/^Quadro às /);assert.equal(h.saved.get('ponte-pair-token'),'synthetic-test-token');assert.ok(h.calls.every(call=>!call.options.method||call.options.method==='GET'));
 h.i18n.setLanguage('en');assert.equal(h.el('#record-state').textContent,'PREVIEW');assert.match(h.el('#live-note').textContent,/Sharper/);
});

test('Both API transports negotiate the selected language and preserve authenticated requests',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();h.i18n.setLanguage('pt');await flush();await h.run("screenResponse('/screenshot?monitor=TEST-1',new AbortController())");await h.run("api('/audio')");for(const call of h.calls.slice(-2)){assert.equal(call.options.headers['Accept-Language'],'pt-BR');assert.equal(call.options.headers.Authorization,'Bearer synthetic-test-token');}assert.equal(h.calls.at(-2).path,'/api/screenshot?monitor=TEST-1');
});

test('Progress displays the same roadmap in English and saved Portuguese, including retry errors',async()=>{
 const h=harness({page:progressHTML,response:async()=>({ok:true,json:async()=>JSON.parse(progressJSON)})});vm.runInContext(progressScript,h.context);await flush();assert.match(h.el('#progress').textContent,/Experimental alpha/);assert.match(h.el('#progress').textContent,/Controls and live monitors/);h.i18n.setLanguage('pt');assert.match(h.el('#progress').textContent,/Alfa experimental/);assert.match(h.el('#progress').textContent,/Controle e monitores ao vivo/);h.run('progressFailed=true;renderProgress()');assert.match(h.el('#updated').textContent,/Aguardando atualização/);h.i18n.setLanguage('en');assert.match(h.el('#updated').textContent,/Waiting for a server update/);
});

test('Recorder permission, recording, finishing and preview translate without requesting another microphone or uploading',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();let requests=0;let trackStops=0;let active;
 h.context.navigator.mediaDevices={getUserMedia:async()=>{requests++;return{getTracks:()=>[{stop:()=>trackStops++}]};}};
 class Recorder {static isTypeSupported(){return true;}constructor(){active=this;this.state='inactive';this.mimeType='audio/webm';}start(){this.state='recording';}stop(){this.state='inactive';}}
 h.context.MediaRecorder=Recorder;h.window.MediaRecorder=Recorder;
 const starting=h.run('startRecording()');assert.equal(h.el('#record-state').textContent,'PERMISSION');assert.match(h.el('#record-button').textContent,/Cancel microphone access/);h.i18n.setLanguage('pt');assert.equal(h.el('#record-state').textContent,'PERMISSÃO');await starting;assert.equal(h.el('#record-state').textContent,'GRAVANDO');h.i18n.setLanguage('en');assert.equal(h.el('#record-state').textContent,'RECORDING');assert.equal(requests,1);assert.equal(trackStops,0);
 active.ondataavailable({data:new Blob(['synthetic recording'])});h.run('stopRecording()');assert.equal(h.el('#record-state').textContent,'FINISHING');h.i18n.setLanguage('pt');assert.equal(h.el('#record-state').textContent,'FINALIZANDO');active.onstop();assert.equal(h.el('#record-state').textContent,'PRÉVIA');assert.equal(h.el('#record-preview').hidden,false);assert.ok(trackStops>0);h.i18n.setLanguage('en');assert.equal(h.el('#record-state').textContent,'PREVIEW');assert.equal(h.el('#record-hint').textContent,'Listen first. You decide when to send.');assert.ok(h.calls.every(call=>!call.options.method||call.options.method==='GET'));h.run('clearRecording()');
});

test('Public API and native proxy translations remain in parity with authoritative catalogs',async()=>{
 const {messages}=await import('../backend/i18n.mjs');const h=harness();for(const [code,translations] of Object.entries(messages))assert.deepEqual(JSON.parse(JSON.stringify(h.i18n.apiMessages[code])),translations,code);
 const native=await readFile(new URL('../android/src/app/ponte/omarchy/ProxyMessages.java',import.meta.url),'utf8');for(const match of native.matchAll(/case "([^"]+)": return pt \? "([^"]+)" : "([^"]+)";/g))assert.deepEqual(JSON.parse(JSON.stringify(h.i18n.apiMessages[match[1]])),{en:match[3],pt:match[2]},match[1]);
});

test('Previously received warnings and API errors switch while offline using codes, preserving unknown messages',async()=>{
 let online=true;const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async(path)=>{if(!online)throw new TypeError('Synthetic offline');if(path==='/api/state')return{ok:true,json:async()=>({...fixture,warnings:['Mouse and shortcuts require the ydotool service.','Future server warning.'],warningCodes:['INPUT_UNAVAILABLE','FUTURE_WARNING']})};return{ok:false,status:400,json:async()=>({errorCode:'NUMBER_OUT_OF_RANGE',errorParameters:{min:1,max:10},error:'The number must be between 1 and 10.'})};}});await flush();await h.run("api('/action').catch(error=>recordError(error))");assert.equal(h.el('#record-error').textContent,'The number must be between 1 and 10.');assert.equal(h.el('#record-error').getAttribute('data-api-code'),'NUMBER_OUT_OF_RANGE');online=false;h.i18n.setLanguage('pt');await flush();assert.match(h.el('#warnings').textContent,/Mouse e atalhos dependem do serviço ydotool ativo/);assert.match(h.el('#warnings').textContent,/Future server warning/);assert.equal(h.el('#record-error').textContent,'Valor numérico deve estar entre 1 e 10.');h.i18n.setLanguage('en');await flush();assert.match(h.el('#warnings').textContent,/Mouse and shortcuts require/);assert.equal(h.el('#record-error').textContent,'The number must be between 1 and 10.');h.i18n.write(h.el('#record-error'),{errorCode:'FUTURE_ERROR',message:'Future server message.'});h.i18n.setLanguage('pt');assert.equal(h.el('#record-error').textContent,'Future server message.');
});

test('Denied microphone access and native proxy failures relocalize without reopening capture',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();let attempts=0;h.context.navigator.mediaDevices={getUserMedia:async()=>{attempts++;throw Object.assign(new Error('Device-specific text'),{name:'NotAllowedError'});}};h.window.MediaRecorder=function(){};await h.run('startRecording()');assert.match(h.el('#record-error').textContent,/Microphone access was denied/);h.i18n.setLanguage('pt');assert.match(h.el('#record-error').textContent,/Microfone não permitido/);assert.equal(attempts,1);h.i18n.write(h.el('#record-error'),{errorCode:'proxy_unavailable',message:'Could not connect securely to the PC. Check Tailscale.'});assert.match(h.el('#record-error').textContent,/Não foi possível conectar ao PC com segurança/);h.i18n.setLanguage('en');assert.match(h.el('#record-error').textContent,/Could not connect securely/);assert.equal(attempts,1);
});

test('Network failures are localized for both ordinary API requests and monitor capture',async()=>{
 const h=harness({runApp:true,response:async()=>{throw new TypeError('Failed to fetch');}});h.i18n.setLanguage('pt');for(const request of ["api('/state')","screenResponse('/screenshot?monitor=TEST-1',new AbortController())"])await assert.rejects(h.run(request),/Sem resposta do PC/);h.i18n.setLanguage('en');for(const request of ["api('/state')","screenResponse('/screenshot?monitor=TEST-1',new AbortController())"])await assert.rejects(h.run(request),/No response from the PC/);
});

test('Saved recording dates and sizes relocalize in place without restarting browser playback or replacing its title',async()=>{
 const createdAt='2026-09-05T12:34:00.000Z';const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async path=>({ok:true,json:async()=>path==='/api/audio'?{recordings:[{id:'synthetic',name:'My own recording <title>',createdAt,size:1.5*1024*1024}]}:fixture})});await flush();h.run("navigate('voz')");await flush();const card=h.el('[data-recording="synthetic"]'),player=card.querySelector('audio'),date=card.querySelector('[data-i18n-date]');player.src='blob:already-loaded';player.currentTime=24.5;player.paused=false;assert.equal(date.textContent,new Date(createdAt).toLocaleString('en',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}));h.i18n.setLanguage('pt');await flush();assert.equal(card.querySelector('audio'),player);assert.equal(player.src,'blob:already-loaded');assert.equal(player.currentTime,24.5);assert.equal(player.paused,false);assert.equal(card.querySelector('strong').textContent,'My own recording <title>');assert.equal(date.textContent,new Date(createdAt).toLocaleString('pt-BR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}));assert.match(card.textContent,/1,5 MB/);assert.match(card.textContent,/Tocar no PC/);
});

test('Screen is the first destination and native pause prevents polling from restarting capture',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 assert.equal(h.run('currentPage'),'tela');assert.equal(h.el('#page-tela').hidden,false);
 h.window.dispatchEvent({type:'ponte-native-pause'});await flush();
 const before=h.calls.filter(call=>call.path.startsWith('/api/stream')).length;
 await h.run('pollState()');await flush();
 assert.equal(h.calls.filter(call=>call.path.startsWith('/api/stream')).length,before);
 assert.equal(h.run('screenIsVisible()'),false);
 h.window.dispatchEvent({type:'ponte-native-resume'});await flush();
 assert.equal(h.run('screenIsVisible()'),true);
 assert.ok(h.calls.filter(call=>call.path.startsWith('/api/stream')).length>before);
});

test('Native pause stops state polling until resume instead of reporting the PC offline',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 const polls=()=>h.calls.filter(call=>call.path==='/api/state').length;
 h.window.dispatchEvent({type:'ponte-native-pause'});await flush();
 const paused=polls();
 await h.run('pollState()');await flush();
 assert.equal(polls(),paused,'no /api/state while the native proxy is paused');
 assert.equal(h.run('connected'),true);
 h.window.dispatchEvent({type:'ponte-native-resume'});await flush();
 assert.equal(polls(),paused+1,'resume polls at once');
});

test('The screen is one direct-touch mode with mouse-style tap, drag, hold, zoom and scroll gestures',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 assert.equal(h.run('currentPage'),'tela');
 assert.equal(h.el('.control-tabs'),null,'no mode tabs');
 assert.equal(h.el('#touchpad'),null,'no touchpad panel');
 assert.equal(h.el('#keyboard-text'),null,'no keyboard panel');
 assert.equal(h.el('#live-toggle'),null);assert.equal(h.el('#zoom-button'),null);assert.equal(h.el('#fullscreen-button'),null);
 assert.match(h.el('#screen-preview').getAttribute('aria-label'),/Tap clicks, drag selects or moves like a mouse/);
 h.run("connected=true;screenshotURL='blob:screen'");
 const pixel=h.run("JSON.stringify(mapTouchToMonitorPixel(240,135,{imageWidth:480,imageHeight:270,monitorWidth:1920,monitorHeight:1080}))");
 assert.equal(pixel,'{"x":960,"y":540}');
 await h.run("sendMonitorClick({x:100,y:40},'left')");await flush();
 await h.run("sendMonitorClick({x:8,y:9},'right')");await flush();
 const actions=h.calls.filter(call=>call.path==='/api/action').map(call=>JSON.parse(call.options.body));
 assert.deepEqual(actions,[
  {type:'mouse.clickAt',monitor:'TEST-1',x:100,y:40,button:'left'},
  {type:'mouse.clickAt',monitor:'TEST-1',x:8,y:9,button:'right'},
 ]);
 assert.equal(h.run("classifyScreenGesture({pointerCount:1,moved:true,durationMs:40})"),'pan');
 assert.equal(h.run("classifyScreenGesture({pointerCount:2,moved:false,durationMs:40})"),'pinch');
});

test('Zoom is a continuous client-side transform on the whole frame and never re-crops the stream',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 h.run("screenshotURL='blob:screen';screenMode='live';liveSession={monitor:'TEST-1',fps:15,scale:1,region:null,refreshing:false};$('#screen-preview').clientWidth=390;$('#screen-preview').clientHeight=220;$('#screen-image').naturalWidth=1920;$('#screen-image').naturalHeight=1080;applyScreenZoom()");
 assert.equal(h.run('screenScale'),1);
 h.run('zoomScreenAround(2.2, 195, 110)');
 assert.ok(Math.abs(h.run('screenScale')-2.2)<0.001,'pinch sets an exact continuous scale');
 assert.ok(h.el('#screen-stage').classList.contains('zoomed'));
 assert.match(String(h.el('#screen-image').style.transform||''),/scale\(/);
 assert.equal(h.run('liveSession.region'),null,'the stream is never re-cropped');
 assert.equal(h.run('liveSession.refreshing')||false,false,'no reconnect on zoom');
 h.run('zoomScreenAround(0.5)');
 assert.equal(h.run('screenScale'),1,'never below fit');
 assert.equal(h.el('#screen-stage').classList.contains('zoomed'),false);
 assert.ok(h.calls.every(call=>!call.options.method||call.options.method==='GET'));
});

test('Leaving the screen page stops the stream and closes the typing bar; returning restarts it',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 h.run("stopLive();liveSession={monitor:'TEST-1'};screenMode='live';liveWanted=true;openScreenComposer()");
 assert.equal(h.document.activeElement,h.el('#screen-input'));assert.equal(h.el('#screen-composer').hidden,false);
 h.run("navigate('inicio')");
 assert.equal(h.el('#page-tela').hidden,true);assert.equal(h.run('liveSession'),null);
 assert.equal(h.el('#screen-composer').hidden,true);assert.equal(h.document.activeElement,null);
 h.run("navigate('tela')");
 assert.equal(h.el('#page-tela').hidden,false);assert.equal(h.run('screenIsVisible()'),true);assert.equal(h.run('liveWanted'),true);
 assert.ok(h.calls.every(call=>!call.options.method||call.options.method==='GET'));
});

test('Leaving the screen discards queued scroll and releases a held drag',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 h.run("connected=true;moveQueue={dx:0,dy:0,scroll:4};hold.dragging=true;$('#drag-indicator').hidden=false;navigate('inicio')");await flush();
 assert.equal(h.run('hold.dragging'),false);assert.equal(h.el('#drag-indicator').hidden,true);
 assert.equal(h.run('JSON.stringify(moveQueue)'),'{"dx":0,"dy":0,"scroll":0}');
 const actions=h.calls.filter(call=>call.path==='/api/action').map(call=>JSON.parse(call.options.body));
 assert.deepEqual(actions,[{type:'mouse.drag',pressed:false}]);
});

test('A tap on a PC text field only lights the keyboard button; the typing bar opens from that button, fills on the phone keyboard action key, sends with Enter only from Send, and never persists what is typed',async()=>{
 let focused=true;
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async(path,options)=>path==='/api/textinput'?{ok:true,json:async()=>({available:true,focused})}:{ok:true,json:async()=>path==='/api/audio'?{recordings:[]}:fixture}});await flush();
 h.window.innerWidth=390;h.window.innerHeight=844;
 // Android only raises the keyboard inside a user gesture, so a detected PC text field never focuses anything by itself.
 await h.run('checkTextInput()');await flush();
 assert.equal(h.el('#screen-keyboard').getAttribute('data-text-focused'),'true');
 assert.notEqual(h.document.activeElement,h.el('#screen-input'));assert.equal(h.el('#screen-composer').hidden,true);
 assert.equal(h.el('#screen-input').getAttribute('enterkeyhint'),'done','the phone keyboard action key does not promise a send');
 assert.equal(h.el('#screen-input-paste'),null,'no hidden send-without-Enter: Fill is the visible primary action');
 assert.ok(h.el('#screen-input-fill').classList.contains('primary'));
 assert.equal(h.el('#screen-input-send').classList.contains('primary'),false);
 // The keyboard button opens the bar and focuses its field in the same tap.
 h.el('#screen-keyboard').click();
 assert.equal(h.el('#screen-composer').hidden,false);assert.equal(h.document.activeElement,h.el('#screen-input'));
 assert.equal(h.document.body.getAttribute('data-screen-composer'),'true');
 // The IME shrinking the viewport is the keyboard signal, whatever has focus at that instant.
 h.window.innerHeight=420;h.run('syncRemoteViewport()');
 assert.equal(h.document.body.getAttribute('data-keyboard-open'),'true');
 assert.equal(h.document.body.getAttribute('data-screen-keyboard'),'true');
 const keys=h.el('#screen-input');
 // Edits stay on the phone: no keystroke leaves while the line is being written.
 keys.value='ola';keys.dispatchEvent({type:'input'});await h.run('keyQueue');await flush();
 keys.value='ol';keys.dispatchEvent({type:'input'});await h.run('keyQueue');await flush();
 keys.value='olá mundo';keys.dispatchEvent({type:'input'});await h.run('keyQueue');await flush();
 const actions=()=>h.calls.filter(call=>call.path==='/api/action').map(call=>JSON.parse(call.options.body));
 assert.deepEqual(actions(),[]);
 // The phone keyboard's action key (keydown Enter) only fills: no Enter reaches the PC.
 keys.dispatchEvent({type:'keydown',key:'Enter',preventDefault(){}});await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[{type:'keyboard.text',text:'olá mundo'}],'the action key types the line without Enter');
 assert.equal(keys.value,'');
 assert.equal(h.el('#screen-composer').hidden,false,'the bar stays for the next field');
 // Send is the explicit Enter: one action types the line and presses Enter, then the bar closes like a chat.
 h.calls.length=0;keys.value='ls';keys.dispatchEvent({type:'input'});
 h.el('#screen-input-send').click();await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[{type:'keyboard.text',text:'ls',enter:true}]);
 assert.equal(h.el('#screen-composer').hidden,true);
 assert.equal(h.document.body.getAttribute('data-screen-composer'),'false');
 // Security: the screen bar types into arbitrary PC fields (passwords included),
 // so nothing typed there is ever saved to the command history.
 assert.equal(h.run('cmdHistory.length'),0,'screen typing is never persisted to history');
 assert.equal(h.el('#screen-cmd-history'),null,'the screen bar has no history list');
 // Empty line + action key sends nothing; empty line + Send is a bare Enter on the PC.
 h.el('#screen-keyboard').click();h.calls.length=0;
 keys.dispatchEvent({type:'keydown',key:'Enter',preventDefault(){}});await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[],'the action key on an empty field never becomes Enter');
 h.el('#screen-input-send').click();await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[{type:'keyboard.key',key:'Enter'}]);
 assert.equal(h.el('#screen-composer').hidden,false);
 // A hardware keyboard sends deliberately with Ctrl+Enter.
 h.calls.length=0;keys.value='pwd';keys.dispatchEvent({type:'input'});
 keys.dispatchEvent({type:'keydown',key:'Enter',ctrlKey:true,preventDefault(){}});await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[{type:'keyboard.text',text:'pwd',enter:true}]);
 // Focus leaving the PC field only dims the cue; the bar stays until closed.
 h.el('#screen-keyboard').click();
 focused=false;await h.run('checkTextInput()');await flush();
 assert.equal(h.el('#screen-keyboard').getAttribute('data-text-focused'),'false');assert.equal(h.el('#screen-composer').hidden,false);
 h.el('#screen-input-more').click();
 assert.equal(h.el('#screen-composer-tools').hidden,false);
 h.el('#screen-input-close').click();
 assert.equal(h.el('#screen-composer').hidden,true);assert.equal(h.document.activeElement,null);
 h.window.innerHeight=844;h.run('syncRemoteViewport()');
 assert.equal(h.document.body.getAttribute('data-keyboard-open'),'false');
});

test('the screen typing bar swallows Enter during IME composition, keeps the draft when the PC refused it and never repeats an unconfirmed line on one tap',async()=>{
 let failStatus=0;
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async(path)=>{
  if(path==='/api/action'&&failStatus)return{ok:false,status:failStatus,json:async()=>({error:'x'})};
  if(path==='/api/textinput')return{ok:true,json:async()=>({available:true,focused:false})};
  return{ok:true,json:async()=>path==='/api/audio'?{recordings:[]}:fixture};
 }});await flush();
 h.window.innerWidth=390;h.window.innerHeight=844;
 h.el('#screen-keyboard').click();
 const keys=h.el('#screen-input');
 assert.equal(h.el('#screen-composer').hidden,false);
 // Mid-composition: Enter is swallowed (isComposing/keycode 229), nothing is sent.
 keys.dispatchEvent({type:'compositionstart'});
 keys.value='码';keys.dispatchEvent({type:'input'});await h.run('keyQueue');await flush();
 keys.dispatchEvent({type:'keydown',key:'Enter',isComposing:true,preventDefault(){}});await flush();
 keys.dispatchEvent({type:'beforeinput',inputType:'insertLineBreak',isComposing:true,preventDefault(){}});await flush();
 let actions=()=>h.calls.filter(c=>c.path==='/api/action').map(c=>JSON.parse(c.options.body));
 assert.equal(actions().length,0,'nothing sent while the IME is composing');
 keys.dispatchEvent({type:'compositionend'});await flush();
 assert.equal(actions().length,0,'the committed candidate still waits for an action');
 // The PC answered no (4xx): nothing was typed, so the draft stays and one tap retries.
 failStatus=400;
 h.el('#screen-input-send').click();await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[{type:'keyboard.text',text:'码',enter:true}]);
 assert.equal(keys.value,'码','the draft survives a refused send');
 assert.equal(h.el('#screen-composer').hidden,false);
 // No answer (5xx, timeout): the PC may have typed it. The draft stays with a warning,
 // the next tap only arms the repeat, and only a second deliberate tap repeats it.
 failStatus=503;h.calls.length=0;
 h.el('#screen-input-send').click();await h.run('keyQueue');await flush();
 assert.equal(actions().length,1);
 assert.equal(keys.value,'码');
 assert.ok(h.el('#screen-input-hint').classList.contains('warn'),'an unconfirmed send is flagged');
 failStatus=0;h.calls.length=0;
 h.el('#screen-input-send').click();await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[],'one tap after an unconfirmed send does not retype it');
 h.el('#screen-input-send').click();await h.run('keyQueue');await flush();
 assert.deepEqual(actions(),[{type:'keyboard.text',text:'码',enter:true}]);
 assert.equal(h.el('#screen-composer').hidden,true);
});
test('the command composer sends text with an atomic Enter, records reusable history and reuses a past command',async()=>{
 const session={id:'123456789abcdef0123456789',title:'Terminal 1',cols:40,rows:24,inMode:false,attachCommand:'x'};
 const sent=[];
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async(path,options)=>{
  if(path==='/api/terminals')return{ok:true,json:async()=>({available:true,sessions:[session],limit:4})};
  if(path.endsWith('/input')){sent.push(JSON.parse(options.body));return{ok:true,json:async()=>({ok:true})};}
  if(path.startsWith('/api/terminals/'))return{ok:true,json:async()=>({...session,text:'$ '})};
  return{ok:true,json:async()=>fixture};
 }});await flush();
 h.run("navigate('terminais')");await flush();await flush();
 const box=h.el('#terminal-input');
 // Send types the command AND runs it in one call.
 box.value='npm test';h.el('#terminal-send').click();await flush();await flush();
 assert.deepEqual(sent.at(-1),{text:'npm test',enter:true});
 assert.equal(box.value,'','the field clears after sending');
 // Paste only sends the text without Enter.
 box.value='cd ~/proj';h.el('#terminal-paste').click();await flush();await flush();
 assert.deepEqual(sent.at(-1),{text:'cd ~/proj'});
 // The sent command is remembered as a chip; a paste-only command is not.
 const chips=h.el('#cmd-history').querySelectorAll('.cmd-chip').map(chip=>chip.textContent.trim());
 assert.deepEqual(chips,['npm test']);
 // Tapping a chip loads it back into the composer to edit and resend.
 h.el('#cmd-history').querySelectorAll('.cmd-chip')[0].click();
 assert.equal(box.value,'npm test');
 assert.ok(h.calls.filter(call=>call.path.endsWith('/input')).every(call=>call.options.method==='POST'));
});

test('Terminal polling lists sessions every 5 s, sends the shown hash, keeps text on unchanged, and backs off while idle',async()=>{
 const session={id:'123456789abcdef0123456789',title:'Terminal 1',cols:40,rows:24,inMode:false,attachCommand:'synthetic attachment'};
 let text='$ ls\nfile.txt',hash='h1',unchanged=false,inMode=false;
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async path=>({ok:true,json:async()=>path==='/api/terminals'?{available:true,sessions:[session],limit:4}:path.startsWith('/api/terminals/')?(unchanged?{...session,inMode,hash,unchanged:true}:{...session,inMode,hash,text}):path==='/api/audio'?{recordings:[]}:fixture})});await flush();
 h.run("navigate('terminais')");await flush();await flush();
 const output=h.el('#terminal-output');
 const calls=()=>h.calls.map(call=>call.path).filter(path=>path.startsWith('/api/terminals'));
 assert.deepEqual(calls(),['/api/terminals',`/api/terminals/${session.id}`],'first visit: list, then a full read');
 assert.equal(output.textContent,'$ ls\nfile.txt');
 const tick=async()=>{h.calls.length=0;await h.run('readTerminals(terminalGeneration)');await flush();return calls();};
 // Same generation, within 5 s: no list; the read carries the hash and the answer is only "unchanged".
 unchanged=true;
 assert.deepEqual(await tick(),[`/api/terminals/${session.id}?since=h1`]);
 assert.equal(output.textContent,'$ ls\nfile.txt','unchanged keeps the text on screen');
 await tick();await tick();await tick();await tick();
 assert.equal(h.run('terminalQuietTicks'),5);
 assert.equal(h.run('TERMINAL_POLL_MS[Math.min(terminalQuietTicks,TERMINAL_POLL_MS.length-1)]'),3000,'idle pane is polled every 3 s at most');
 // Copy mode shows up from the read itself, without waiting for the list.
 inMode=true;await tick();
 assert.equal(h.el('#terminal-mode').hidden,false);
 // New output: text and hash update, polling is fast again.
 unchanged=false;text='$ ls\nfile.txt\n$ pwd';hash='h2';
 await tick();
 assert.equal(output.textContent,'$ ls\nfile.txt\n$ pwd');
 assert.equal(h.run('terminalQuietTicks'),0);
 assert.equal(h.run('TERMINAL_POLL_MS[Math.min(terminalQuietTicks,TERMINAL_POLL_MS.length-1)]'),800);
 unchanged=true;assert.deepEqual(await tick(),[`/api/terminals/${session.id}?since=h2`]);
 // After 5 s the list comes back.
 h.run('terminalListedAt-=5000');
 assert.deepEqual(await tick(),['/api/terminals',`/api/terminals/${session.id}?since=h2`]);
 // An action starts a new generation: list at once and full speed.
 h.run('terminalQuietTicks=4');h.calls.length=0;h.run('updateTerminalNavigation()');await flush();
 assert.equal(calls()[0],'/api/terminals');
 assert.ok(h.run('terminalQuietTicks')<=1);
 // Text held back under a finger keeps the old hash, so it is sent again.
 unchanged=false;text='held back';hash='h3';
 output.dispatchEvent({type:'touchstart'});
 await tick();
 assert.notEqual(output.textContent,'held back');
 output.dispatchEvent({type:'touchend'});h.run('terminalScrolledAt=0');
 assert.deepEqual(await tick(),[`/api/terminals/${session.id}?since=h2`]);
 assert.equal(output.textContent,'held back');
});

test('Terminal reader keeps the line being read when old lines scroll off, waits for a finger or fling, and still follows the tail',async()=>{
 const session={id:'123456789abcdef0123456789',title:'Terminal 1',cols:40,rows:24,inMode:false,attachCommand:'synthetic attachment'};
 const lines=(from,to)=>Array.from({length:to-from},(_,i)=>`line ${from+i}`).join('\n');
 let text=lines(0,100);
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async path=>({ok:true,json:async()=>path==='/api/terminals'?{available:true,sessions:[session],limit:4}:path.startsWith('/api/terminals/')?{...session,text}:path==='/api/audio'?{recordings:[]}:fixture})});await flush();
 h.run("navigate('terminais')");await flush();await flush();
 const output=h.el('#terminal-output');
 assert.equal(output.textContent,lines(0,100));
 const read=async()=>{await h.run('readTerminals(terminalGeneration)');await flush();};
 // Reading back: 20 px lines, the reader sits at line 20. Five lines scroll off the top.
 output.scrollHeight=2000;output.clientHeight=200;output.scrollTop=400;
 text=lines(5,105);await read();
 assert.equal(output.textContent,lines(5,105));
 assert.equal(output.scrollTop,300,'line 20 stays under the reader');
 // A cut first line (byte cap) still lines up.
 text='ne 8\n'+lines(9,106);await read();
 assert.equal(output.scrollTop,240);
 // A finger on the output (or a fling still running) holds the text as it is.
 output.dispatchEvent({type:'touchstart'});
 text=lines(20,120);await read();
 assert.notEqual(output.textContent,lines(20,120),'no replacement under the finger');
 output.dispatchEvent({type:'touchend'});await read();
 assert.notEqual(output.textContent,lines(20,120),'a fling after lifting is left alone');
 h.run('terminalScrolledAt=0');await read();
 assert.equal(output.textContent,lines(20,120),'settled: the text catches up');
 // At the bottom it keeps following new output.
 output.scrollTop=output.scrollHeight-output.clientHeight;
 text=lines(21,121);await read();
 assert.equal(output.scrollTop,output.scrollHeight);
 assert.equal(h.run("terminalLinesDropped('a\\nb\\nc\\nd\\ne','c\\nd\\ne\\nf')"),2);
 assert.equal(h.run("terminalLinesDropped('a\\nb','x\\ny\\nz')"),0,'unrelated text never jumps');
});

test('Terminal text remains readable above empty pane rows and relocalizes without losing input or pause',async()=>{
 const session={id:'123456789abcdef0123456789',title:'Terminal 1',cols:40,rows:24,inMode:false,attachCommand:'synthetic attachment'};
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async path=>({ok:true,json:async()=>path==='/api/terminals'?{available:true,sessions:[session],limit:4}:path.startsWith('/api/terminals/')?{...session,text:'Output belongs to the session\n$ '+ '\n'.repeat(23)}:fixture})});await flush();
 h.run("navigate('terminais')");await flush();await flush();
 assert.equal(h.el('#terminal-output').textContent,'Output belongs to the session\n$ ');
 h.el('#terminal-input').value='Unsent terminal draft';h.run('terminalPaused=true;terminalControls()');
 h.i18n.setLanguage('pt');await flush();
 assert.equal(h.el('#terminal-pause').textContent,'Retomar leitura');
 assert.equal(h.el('#terminal-status').textContent,'Conectado à sessão de texto.');
 h.i18n.setLanguage('en');await flush();
 assert.equal(h.el('#terminal-pause').textContent,'Resume output');
 assert.equal(h.el('#terminal-status').textContent,'Connected to the text session.');
 assert.equal(h.el('#terminal-input').value,'Unsent terminal draft');
 assert.ok(h.calls.every(call=>!call.options.method||call.options.method==='GET'));
});

test('Home start-work opens an agent session with the reviewed request and lands on it in Terminals',async()=>{
 const session={id:'abcdef0123456789abcdef01',title:'Codex 1',cols:40,rows:24,inMode:false,attachCommand:'x'};
 const created=[];let refuse=false;
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true,response:async(path,options)=>{
  if(path==='/api/terminals'&&options.method==='POST'){created.push(JSON.parse(options.body));if(refuse)return{ok:false,status:503,json:async()=>({errorCode:'AGENT_UNAVAILABLE',errorParameters:{agent:'Claude'},error:'Claude is not installed on the PC.'})};return{ok:true,json:async()=>session};}
  if(path==='/api/terminals?projects=1')return{ok:true,json:async()=>({projects:['ponte','dailywork']})};
  if(path==='/api/terminals')return{ok:true,json:async()=>({available:true,sessions:created.length?[session]:[],limit:4})};
  if(path.startsWith('/api/terminals/'))return{ok:true,json:async()=>({...session,text:'codex> '})};
  return{ok:true,json:async()=>fixture};
 }});await flush();
 h.run("navigate('inicio')");await flush();
 assert.equal(h.el('[data-start-agent="claude"]').getAttribute('aria-checked'),'true','Claude is the default');
 h.el('[data-start-agent="codex"]').click();
 assert.equal(h.el('[data-start-agent="codex"]').getAttribute('aria-checked'),'true');
 assert.equal(h.saved.get('ponte-start-agent'),'codex');
 assert.deepEqual(h.el('#start-project').querySelectorAll('option').map(option=>option.getAttribute('value')),['','ponte','dailywork']);
 assert.equal(h.calls.filter(call=>call.path==='/api/terminals?projects=1').length,1,'projects are fetched once');
 h.el('#start-project').value='ponte';
 const box=h.el('#start-prompt');box.value='  corrige o teste\nque falha  ';
 h.el('#start-go').click();await flush();await flush();
 assert.deepEqual(created.at(-1),{cols:40,rows:24,agent:'codex',prompt:'corrige o teste\nque falha',project:'ponte'});
 assert.equal(h.run('currentPage'),'terminais');
 assert.equal(h.run('terminalId'),session.id);
 assert.equal(box.value,'','the request is cleared once the session exists');
 // A shell gets one line; an empty request is simply omitted.
 h.run("navigate('inicio')");h.el('#start-project').value='';h.el('[data-start-agent="shell"]').click();
 box.value='git status\n  && ls';h.el('#start-go').click();await flush();await flush();
 assert.deepEqual(created.at(-1),{cols:40,rows:24,agent:'shell',prompt:'git status && ls'});
 h.run("navigate('inicio')");h.el('[data-start-agent="claude"]').click();box.value='   ';
 refuse=true;h.el('#start-go').click();await flush();await flush();
 assert.deepEqual(created.at(-1),{cols:40,rows:24,agent:'claude'});
 assert.equal(h.run('currentPage'),'inicio','a refused start stays on Home');
 assert.equal(h.el('#start-dictate-status').hidden,false);
 assert.match(h.el('#start-dictate-status').textContent,/Claude is not installed on the PC/);
 assert.equal(h.el('#start-go').disabled,false);
});

test('Status lines of the print dialog and the agent reply follow a language change',async()=>{
 const h=harness({stored:{'ponte-pair-token':'synthetic-test-token'},runApp:true});await flush();
 h.run("imageResult(t('Salva no PC: {path}',{path:'/home/lol/Imagens/Ponte/a.png'}));$('#agent-reply-status').textContent=t('Enviado para o agente.');");
 assert.equal(h.el('#image-result').textContent,'Saved on the PC: /home/lol/Imagens/Ponte/a.png');
 h.i18n.setLanguage('pt');await flush();
 assert.equal(h.el('#image-result').textContent,'Salva no PC: /home/lol/Imagens/Ponte/a.png');assert.equal(h.el('#agent-reply-status').textContent,'Enviado para o agente.');
 h.run("imageResult(t('Copiada no PC. Cole com Ctrl+V onde quiser.'))");h.i18n.setLanguage('en');await flush();
 assert.equal(h.el('#image-result').textContent,'Copied on the PC. Paste it with Ctrl+V wherever you like.');assert.equal(h.el('#agent-reply-status').textContent,'Sent to the agent.');
});

// ADR 0002, slice 3: every code /api/devices can send has words in both
// languages, so no surface ever shows a raw code.
test('device vocabulary: kinds, states, routes, actions and every why code read in English and Portuguese', async () => {
 const {DEVICE_KINDS,CAPABILITIES}=await import('../backend/devices.mjs');
 const source=await readFile(new URL('../backend/devices.mjs',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('function capabilities('),source.indexOf('// The pure part'));
 const whys=[...new Set([...body.matchAll(/'([A-Z][A-Z_]{3,})'/g)].map(match=>match[1]))];
 assert.ok(whys.length>=12,whys.join());
 const h=harness();const word=h.i18n.deviceWord;
 const groups={kind:DEVICE_KINDS,status:['online','offline','unknown'],route:['ponte','tailscale','ssh','adb'],ponte:['self','paired','available','known','pending','denied','expired','controlsMe'],adb:['device','unauthorized','offline'],action:[...CAPABILITIES,'approve','deny','continue'],why:whys};
 const english={};
 for(const [group,codes] of Object.entries(groups))for(const code of codes){const text=word(group,code);assert.ok(text,`${group}.${code}`);english[`${group}.${code}`]=text;}
 assert.equal(word('why','NO_PONTE'),'Does not run Ponte.');assert.equal(word('kind','phone'),'Phone');assert.equal(word('status','unknown'),'not checked');
 assert.equal(word('why','FUTURE_CODE'),'');assert.equal(word('nada','x'),'');assert.equal(word('why','toString'),'');
 h.i18n.setLanguage('pt');
 assert.equal(word('why','NO_PONTE'),'Não roda a Ponte.');assert.equal(word('kind','phone'),'Celular');assert.equal(word('ponte','pending'),'aguardando aprovação');assert.equal(word('action','mirror'),'Espelhar no PC');
 for(const [group,codes] of Object.entries(groups))for(const code of codes){const key=h.i18n.deviceWords[group][code];assert.ok(Object.hasOwn(h.i18n.messages,key)||group==='route',`${group}.${code} has an English entry`);if(Object.hasOwn(h.i18n.messages,key)&&key!==h.i18n.messages[key])assert.notEqual(word(group,code),english[`${group}.${code}`],`${group}.${code} is translated`);}
});
