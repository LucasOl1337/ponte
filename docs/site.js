const portuguese={skip:'Pular para o conteúdo',strip:'O Ponte é uma alfa experimental. Veja as <a href="https://github.com/LucasOl1337/ponte/blob/main/docs/evidence.md">evidências reais no aparelho</a>.',language:'Idioma',menu:'Menu',navControls:'Controles',navLive:'Ao vivo',navSource:'Código aberto',navDeck:'Apresentação',alpha:'Alfa de código aberto',headline:'<span class="ln">Seu Omarchy,</span> <span class="ln"><em>por perto.</em></span>',intro:'Controle por toque e imagem dos monitores no seu Android.<br>Conectados pela sua própria rede Tailscale.',copy:'Copiar',noteHost:'Exige Node.js 22+, Python 3.12+, OpenSSL 3 e Tailscale nos dois aparelhos.',setup:'Configurar o Ponte ↗',deck:'Ver apresentação',figHero:'Arte da capa',capHero:'Fig. 01 | Capa gerada com IA. Não é uma captura do app.',cap0:'Fig. 02 | Prévia em inglês do app rodando no navegador.',cap1:'Fig. 03 | Controles de monitor, prévia em inglês no navegador.',cap2:'Fig. 04 | Captura original em um Redmi físico, sem edição, em português.',controlLabel:'No seu celular',controlTitle:'Os controles que você precisa.',controlText:'Mova o ponteiro, envie texto, troque de janela e ajuste o volume. Faça o pareamento uma vez e abra o app pela tela inicial.',languageNote:'Inglês por padrão. Mude para português quando quiser. O Ponte lembra sua escolha.',videoLabel:'Monitores ao vivo',videoTitle:'Veja o que acontece no seu PC.',videoText:'Escolha um monitor, pause a transmissão, amplie ou abra em tela cheia. A transmissão para ao sair da visualização.',videoLimit:'Perfis MJPEG de até 10 fps. Sem áudio do sistema. O teste local com três monitores mediu 7,1–7,3 fps por transmissão. A rede celular ainda não foi medida.',evidence:'Ver evidências reais no aparelho ↗',releaseLabel:'Primeira versão',releaseTitle:'Código aberto. Feito para seu PC.',releaseText:'Licença MIT, servidor Node.js local e nenhuma dependência npm de produção. Seu Android usa o endereço e o certificado do seu próprio servidor.',releaseLimit:'Esta é uma alfa experimental. A instalação inicial ainda exige compilar um APK pessoal e inserir a chave de pareamento. A gravação no Android está em validação.',source:'Explorar o código ↗',calloutTitle:'O que o Ponte não é.',calloutText:'Um projeto independente, sem endosso oficial do Omarchy. O servidor roda no seu PC, e o celular se conecta pela sua própria rede Tailscale.',c1t:'Sua rede',c1p:'O celular chega ao PC pela sua própria conta Tailscale.',c2t:'Seu certificado',c2p:'O build do Android usa o endereço e o certificado do seu próprio servidor.',c3t:'MIT, sem npm',c3p:'Um servidor Node.js local, sem dependências npm de produção.',independent:'Projeto independente para Omarchy, sem endosso oficial. Capa gerada com IA. As capturas do app estão identificadas separadamente.',credits:'Créditos',moreProjects:'Mais projetos gratuitos',support:'Apoie ↗'};
const nodes=[...document.querySelectorAll('[data-t]')];
const english=Object.fromEntries(nodes.map(n=>[n.dataset.t,n.innerHTML]));
const select=document.querySelector('#language');
const cmds={pc:{cmd:'<span class="p">$ </span>git clone https://github.com/LucasOl1337/ponte.git\n<span class="p">$ </span>cd ponte &amp;&amp; ./ponte setup &amp;&amp; ./ponte install',note:'noteHost'},android:{cmd:'<span class="p">$ </span>./android/build.sh',note:'noteApk'}};
english.noteApk='Writes .work/Ponte.apk. Transfer that file privately to your phone, install it and open Ponte.';
portuguese.noteApk='Grava .work/Ponte.apk. Transfira o arquivo em privado para o celular, instale e abra o Ponte.';
const stageTitles=['PONTE · '+'CONTROL','PONTE · LIVE MONITOR','PONTE · REDMI'];
let lang='en',tab='pc';
function text(k){return(lang==='pt'?portuguese:english)[k]}
function apply(l){lang=l==='pt'?'pt':'en';
 for(const n of nodes)if(n.dataset.t!=='noteHost')n.innerHTML=text(n.dataset.t);
 document.documentElement.lang=lang==='pt'?'pt-BR':'en';
 document.title=lang==='pt'?'Ponte · Seu Omarchy, por perto':'Ponte · Your Omarchy desktop, within reach';
 select.value=lang;
 document.querySelector('#home-link').setAttribute('aria-label',lang==='pt'?'Ponte, início':'Ponte home');
 document.querySelector('#app-preview').alt=lang==='pt'?'Interface de controle do Ponte em inglês':'Ponte control interface in English';
 select.setAttribute('aria-label',lang==='pt'?'Idioma':'Language');document.querySelector('[data-copy]').dataset.done=lang==='pt'?'Copiado':'Copied';
 document.querySelector('#dock-note').innerHTML=text(cmds[tab].note);
 document.querySelectorAll('.nav-links a[href^="https://github"]').forEach(a=>a.textContent='GitHub ↗');
 try{localStorage.setItem('ponte-site-language',lang)}catch{}}
document.querySelector('.dock').addEventListener('dock-select',e=>{tab=e.detail;document.querySelector('#cmd').innerHTML=cmds[tab].cmd;document.querySelector('#dock-note').innerHTML=text(cmds[tab].note)});
document.querySelectorAll('.story .chapter').forEach(c=>{});
let saved='en';try{saved=localStorage.getItem('ponte-site-language')||'en'}catch{}
apply(saved);
select.addEventListener('change',()=>apply(select.value));
/* palco: título e legenda acompanham o capítulo ativo */
const stageCap=document.querySelector('#stage-cap'),stageTitle=document.querySelector('#stage-title');
const chs=[...document.querySelectorAll('.story .chapter')];
new MutationObserver(()=>{const i=chs.findIndex(c=>c.classList.contains('is-active'));if(i<0)return;stageTitle.textContent=chs[i].dataset.stage;stageCap.dataset.t=chs[i].dataset.cap;stageCap.innerHTML=text(chs[i].dataset.cap)}).observe(document.querySelector('.story'),{subtree:true,attributeFilter:['class']});
