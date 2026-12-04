'use strict';
(() => {
  // The hasOwn() static needs Chrome 93, but minSdk 26 promises older WebViews.
  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  // Portuguese source messages are stable translation keys. English is the global default.
  const english = {
  "Conectar": "Connect",
  "{online} de {total} online · {name} em uso": "{online} of {total} online · using {name}",
  "Conectada agora": "Connected now",
  "Indisponível": "Unavailable",
  "Trocar de máquina": "Switch machine",
  "{count} área": "{count} workspace",
  "{count} áreas": "{count} workspaces",
  "{count} janela": "{count} window",
  "{count} janelas": "{count} windows",
  "Subir": "Up",
  "Descer": "Down",
  "Girar": "Rotate",
  "Suas máquinas": "Your machines",
  "Máquinas": "Machines",
  "Escolha uma máquina para ver a tela.": "Choose a machine to view its screen.",
  "Atualizar máquinas": "Refresh machines",
  "Conexões e outros aparelhos": "Connections and other devices",
  "Controles e conexões": "Controls and connections",
  "Conectando à máquina…": "Connecting to machine…",
  "Atualizando máquinas…": "Refreshing machines…",
  "Máquina atual: {name}": "Current machine: {name}",
  "Não foi possível atualizar as máquinas. Tente novamente.": "Could not refresh machines. Try again.",
  "Aguardando conexão": "Waiting for connection",
  "{action}: {name}": "{action}: {name}",
  "Atual": "Current",
  "Procurando máquinas…": "Looking for machines…",
  "Nenhuma máquina com tela disponível. Confira as conexões.": "No machine with a screen available. Check connections.",
  "A máquina não confirmou a conexão.": "The machine did not confirm the connection.",
  "Não foi possível abrir a máquina. O destino anterior foi mantido.": "Could not open the machine. The previous target was kept.",
  "Nova missão": "New mission",
  "Carregando…": "Loading…",
  "Suas sessões": "Your sessions",
  "{count} de 4 ativas": "{count} of 4 active",
  "O que vamos fazer?": "What shall we work on?",
  "Máquina": "Machine",
  "Este nó Ponte": "This Ponte node",
  "Modelo e provedor": "Model and provider",
  "Diretório do projeto": "Project directory",
  "Sua missão": "Your mission",
  "Descreva o resultado que quer, ou dite e revise.": "Describe the result you want, or dictate and review it.",
  "Pronta para continuar": "Ready to continue",
  "Erro na execução": "Execution failed",
  "Encerrada": "Ended",
  "Outro terminal": "Other terminal",
  "Iniciar missão": "Start mission",
  "Continuar conversa": "Continue conversation",
  "Continuar no Dev": "Continue in Dev",
  "Minha missão": "My mission",
  "Automática": "Automatic",
  "Conferindo capacidades no destino…": "Checking capabilities on the destination…",
  "Catálogo indisponível neste nó.": "Catalog unavailable on this node.",
  "Estas escolhas valem para a próxima missão.": "These choices apply to the next mission.",
  "Nenhum harness com modelo configurado neste destino.": "No harness with a configured model on this destination.",
  "Escreva a missão e confira as escolhas.": "Write the mission and check your choices.",
  "Há um envio sem confirmação. Retome o texto original ou confira as sessões antes de iniciar outra missão.": "A request has not been confirmed. Restore the original text or check sessions before starting another mission.",
  "Em execução": "Running",
  "Título": "Title",
  "Ao vivo": "Live",
  "Regente (conexões do canvas)": "Team lead (canvas connections)",
  "Equipe de {name}": "Team of {name}",
  "{count} agentes": "{count} agents",
  "{count} AGENTES · {busy} EM AÇÃO": "{count} AGENTS · {busy} BUSY",
  "Só leitura por enquanto. Envio pelo Maestri precisa de uma ponte autorizada e conectada a este agente.": "Read-only for now. Sending through Maestri needs an authorized bridge connected to this agent.",
  "Conferir todas as conexões": "Check every connection",
  "SESSÕES DE AGENTES": "AGENT SESSIONS",
  "Continuar aqui traz o projeto por fast-forward, copia a conversa e reabre o agente num terminal do Ponte. Nada é descartado: se o destino tiver mudanças ou a branch divergir, para e avisa.": "Continue here fast-forwards the project, copies the conversation and reopens the agent in a Ponte terminal. Nothing is discarded: if the destination has changes or the branch diverged, it stops and tells you.",
  "Sem conexão": "No connection",
  "Offline": "Offline",
  "SSH {ms} ms": "SSH {ms} ms",
  "SSH: {code}": "SSH: {code}",
  "Tailscale direto": "Tailscale direct",
  "Tailscale via relay {relay}": "Tailscale via relay {relay}",
  "{count} agente aberto": "{count} open agent",
  "{count} agentes abertos": "{count} open agents",
  "sessão lida": "session read",
  "projeto encontrado": "project found",
  "projeto clonado": "project cloned",
  "código atualizado": "code updated",
  "mudanças aplicadas": "changes applied",
  "conversa copiada": "conversation copied",
  "agente reaberto": "agent reopened",
  "Continuando {kind} de {name}…": "Continuing {kind} from {name}…",
  "Continuar mesmo assim": "Continue anyway",
  "{kind} continua aqui.": "{kind} continues here.",
  "Abrir terminal": "Open terminal",
  "aberto lá": "open there",
  "Continuar aqui": "Continue here",
  "Procurando sessões…": "Looking for sessions…",
  "Ver": "View",
  "Ver e controlar": "View and control",
  "Toque direto": "Direct touch",
  "Toque direto ativo": "Direct touch on",
  "Toque agora clica no PC.": "A tap now clicks the PC.",
  "Toque = clique, toque longo = clique direito, arraste = mover a imagem, pinça = zoom.": "Tap = click, long-press = right click, drag pans the image, pinch zooms.",
  "Abra o toque direto, o touchpad ou o teclado sem perder a imagem. Use Ver para expandir o monitor.": "Open Direct touch, the touchpad or the keyboard while keeping the screen in view. Choose View to expand the monitor.",
  "Tela do PC. Pinça amplia em resolução real. Arraste para mover o recorte.": "PC screen. Pinch zooms at full resolution. Drag to pan the crop.",
  "Tela do PC. Toque para clicar, toque longo para botão direito, arraste para mover e pinça para ampliar.": "PC screen. Tap to click, long-press for right click, drag to pan and pinch to zoom.",
  "Seu Omarchy ao alcance da mão. Controle seu PC, organize janelas e envie áudio pelo celular.": "Your Omarchy within reach. Control your PC, manage windows and send audio from your phone.",
  "Ponte — seu Omarchy, por perto": "Ponte — your Omarchy, within reach",
  "Ponte, início": "Ponte, home",
  "ponte": "ponte",
  "OMARCHY, POR PERTO": "OMARCHY, WITHIN REACH",
  "Conexão e instalação": "Connection and installation",
  "Tentar agora": "Try now",
  "SEU CELULAR + SEU OMARCHY": "YOUR PHONE + YOUR OMARCHY",
  "Dois dispositivos.": "Two devices.",
  "Um só lugar.": "One place.",
  "Uma ponte para o seu computador. Navegue, troque de janela e envie sua voz de onde estiver.": "A bridge to your computer. Navigate, switch windows and send your voice from wherever you are.",
  "CONECTAR COM SEGURANÇA": "CONNECT SECURELY",
  "SEM SENHA, PELO TAILSCALE": "NO PASSWORD, OVER TAILSCALE",
  "Conectando ao seu PC pela rede Tailscale…": "Connecting to your PC over Tailscale…",
  "Não achei seu PC. Confira que os dois estão no mesmo Tailscale e que o PC está ligado.": "Couldn't find your PC. Check that both are on the same Tailscale and the PC is on.",
  "Nada de chave nem senha. Estando os dois no mesmo Tailscale e o PC acordado, o app entra sozinho.": "No key, no password. With both on the same Tailscale and the PC awake, the app connects on its own.",
  "Tentar de novo": "Try again",
  "Chave de pareamento": "Pairing key",
  "Cole a chave gerada no PC": "Paste the key from your PC",
  "Conectar ao meu PC": "Connect to my PC",
  "Abra o link de pareamento do PC para conectar automaticamente. A chave fica somente neste navegador.": "Open the PC pairing link to connect automatically. The key stays in this browser only.",
  "Acesso privado pela sua rede Tailscale.": "Private access over your Tailscale network.",
  "CONECTANDO AO PC": "CONNECTING TO PC",
  "Tudo perto.": "Your desktop.",
  "Mesmo longe.": "From anywhere.",
  "Seu Omarchy, ao alcance da mão.": "Your Omarchy, within reach.",
  "SEU COMPUTADOR": "YOUR COMPUTER",
  "Conectando…": "Connecting…",
  "aguarde": "please wait",
  "janelas": "windows",
  "áreas ativas": "active workspaces",
  "ligado há": "uptime",
  "Buscando a janela em foco…": "Finding the focused window…",
  "Abra caminho": "Open something",
  "NO SEU PC": "ON YOUR PC",
  "Navegador": "Browser",
  "Terminal": "Terminal",
  "Arquivos": "Files",
  "Seu espaço": "Your workspaces",
  "Ver janelas": "View windows",
  "Carregando áreas de trabalho…": "Loading workspaces…",
  "O SOM DO SEU PC": "YOUR PC AUDIO",
  "No seu ritmo": "Sound and media",
  "Silenciar som do PC": "Mute PC audio",
  "Volume do PC": "PC volume",
  "Controle de mídia": "Media controls",
  "Faixa anterior": "Previous track",
  "Reproduzir ou pausar mídia": "Play or pause media",
  "Próxima faixa": "Next track",
  "Leve sua voz até lá.": "Send your voice over.",
  "Mande um print pro PC.": "Send a screenshot over.",
  "Copie no PC ou cole o caminho num terminal.": "Copy it on the PC or paste its path into a terminal.",
  "PRINT PRO PC": "IMAGE TO PC",
  "Mandar imagem pro PC": "Send an image to the PC",
  "Tire um print e compartilhe com o Ponte, ou escolha uma imagem aqui.": "Take a screenshot and share it with Ponte, or pick an image here.",
  "Escolher imagem": "Choose image",
  "Imagem a enviar": "Image to send",
  "Imagem anterior": "Previous image",
  "Próxima imagem": "Next image",
  "DESTINO": "DESTINATION",
  "Copiar pro PC": "Copy to the PC",
  "Terminal de destino": "Target terminal",
  "Nenhum terminal do Ponte aberto": "No Ponte terminal open",
  "Colar caminho": "Paste path",
  "Só salvar no PC": "Just save on the PC",
  "Escolher outra imagem": "Choose another image",
  "Últimos envios": "Recent images",
  "Atualizar envios": "Refresh recent images",
  "Nenhuma imagem enviada ainda.": "No images sent yet.",
  "Não foi possível carregar os envios.": "Could not load recent images.",
  "Usar": "Use",
  "Apagar": "Delete",
  "Imagem apagada do PC.": "Image deleted from the PC.",
  "Enviando imagem…": "Sending image…",
  "Copiada no PC. Cole com Ctrl+V onde quiser.": "Copied on the PC. Paste it with Ctrl+V wherever you like.",
  "Caminho colado em {terminal}. Confira e aperte Enter lá.": "Path pasted into {terminal}. Check it and press Enter there.",
  "Salva no PC: {path}": "Saved on the PC: {path}",
  "Abra um terminal na aba Terminais para colar o caminho.": "Open a terminal in the Terminals tab to paste the path.",
  "{current} de {total}": "{current} of {total}",
  "Grave no celular. Ouça no PC.": "Record on your phone. Listen on your PC.",
  "p.": "p.",
  "O computador é seu. O controle também.": "Your computer. Your control.",
  "01 / CONTROLE": "01 / CONTROL",
  "Na ponta": "At your",
  "dos dedos.": "fingertips.",
  "Um gesto aqui. Uma ação no seu PC.": "A gesture here. An action on your PC.",
  "Tipo de controle": "Control type",
  "Mouse": "Mouse",
  "Teclado": "Keyboard",
  "Tela": "Screen",
  "Seu PC ao vivo": "Your PC, live",
  "PRONTO": "READY",
  "MONITOR": "MONITOR",
  "Monitor para visualizar": "Monitor to view",
  "Buscando monitores…": "Finding monitors…",
  "QUALIDADE": "QUALITY",
  "Qualidade da transmissão": "Stream quality",
  "Equilibrado": "Balanced",
  "Mais nítido": "Sharper",
  "Acompanhe seu computador": "Keep up with your computer",
  "Toque para iniciar a transmissão.": "Tap to start streaming.",
  "Conectando ao monitor…": "Connecting to the monitor…",
  "Monitor do PC": "PC monitor",
  "Pronto para iniciar": "Ready to start",
  "Pausar transmissão": "Pause stream",
  "Ampliar imagem para ler": "Zoom in to read",
  "Abrir tela cheia": "Enter fullscreen",
  "Iniciar ao vivo": "Start live view",
  "Foto": "Snapshot",
  "Veja as mudanças do monitor enquanto esta tela estiver aberta.": "Watch the monitor change while this screen is open.",
  "Touchpad": "Touchpad",
  "PRONTO PARA O TOQUE": "READY FOR TOUCH",
  "Touchpad remoto. Arraste um dedo para mover, toque para clicar, dois dedos para rolar ou toque com dois dedos para botão direito. Use as setas do teclado para mover o cursor.": "Remote touchpad. Drag one finger to move, tap to click, use two fingers to scroll or tap with two fingers to right-click. Use the keyboard arrows to move the pointer.",
  "Deslize. Toque. Controle.": "Swipe. Tap. Control.",
  "1 dedo move · 2 dedos rolam": "1 finger moves · 2 fingers scroll",
  "TOQUE PARA CLICAR": "TAP TO CLICK",
  "Clique": "Click",
  "Arrastar": "Drag",
  "Botão direito": "Right click",
  "Entrada do mouse indisponível no PC. Confira a conexão para detalhes.": "Mouse input is unavailable on the PC. Check the connection for details.",
  "NA JANELA EM FOCO": "IN THE FOCUSED WINDOW",
  "Texto para digitar no PC": "Text to type on the PC",
  "Escreva aqui para digitar no PC…": "Write here to type on the PC…",
  "Envia para a janela ativa.": "Sends to the active window.",
  "Enviar texto": "Send text",
  "Esc": "Esc",
  "Tab ⇥": "Tab ⇥",
  "⌫ Apagar": "⌫ Delete",
  "Enter ↵": "Enter ↵",
  "Copiar": "Copy",
  "Colar": "Paste",
  "Desfazer": "Undo",
  "Selecionar": "Select all",
  "Seta para esquerda": "Left arrow",
  "Seta para baixo": "Down arrow",
  "Seta para cima": "Up arrow",
  "Seta para direita": "Right arrow",
  "Entrada do teclado indisponível no PC.": "Keyboard input is unavailable on the PC.",
  "02 / JANELAS": "02 / WINDOWS",
  "Encontre seu": "Find your",
  "próximo foco.": "next window.",
  "Suas janelas. Um toque para chegar lá.": "Your windows. One tap to get there.",
  "Buscar janela ou aplicativo": "Search windows or apps",
  "Janelas abertas": "Open windows",
  "CARREGANDO": "LOADING",
  "Buscando suas janelas…": "Finding your windows…",
  "03 / VOZ": "03 / VOICE",
  "Fale daqui.": "Record here.",
  "Chegue até lá.": "Send to your PC.",
  "Seu áudio sai do celular e chega ao PC.": "Your audio goes from your phone to your PC.",
  "Uma mensagem de voz": "A voice message",
  "Duração da gravação": "Recording duration",
  "Grave, confira e envie quando quiser.": "Record, review and send when you are ready.",
  "Começar gravação": "Start recording",
  "Descartar": "Discard",
  "Enviar ao PC": "Send to PC",
  "O áudio só toca no PC quando você pedir.": "Audio plays on the PC only when you ask.",
  "Já chegaram ao PC": "Saved on your PC",
  "Atualizar áudios salvos": "Refresh saved recordings",
  "Escolha onde ouvir cada gravação.": "Choose where to listen to each recording.",
  "Parar áudio no PC": "Stop PC audio",
  "Sua voz ganha um lugar aqui.": "No recordings yet.",
  "Os áudios enviados aparecem nesta lista.": "Your uploaded recordings appear here.",
  "Navegação principal": "Main navigation",
  "Início": "Home",
  "Controle": "Control",
  "Janelas": "Windows",
  "Voz": "Voice",
  "SUA PONTE": "YOUR PONTE",
  "Fechar conexão": "Close connection details",
  "Uma conexão.": "Your connection.",
  "Muitas possibilidades.": "Ready when you are.",
  "Seu Omarchy": "Your Omarchy",
  "Não conectado": "Not connected",
  "Um lugar na sua tela inicial": "A place on your home screen",
  "No menu do navegador, escolha “Instalar aplicativo” ou “Adicionar à tela inicial”.": "In your browser menu, choose “Install app” or “Add to Home screen”.",
  "Instalar Ponte": "Install Ponte",
  "Acompanhar a construção": "Follow development",
  "Desconectar este navegador": "Unpair this browser",
  "Isso remove a chave salva somente deste navegador.": "This only removes the key saved in this browser.",
  "Ponte — em construção": "Ponte — in progress",
  "Abrir app ↗": "Open app ↗",
  "CONSTRUÇÃO ABERTA": "BUILDING IN THE OPEN",
  "De ideia": "From an idea",
  "a controle.": "to control.",
  "Acompanhe a evolução do Ponte. Esta página atualiza automaticamente.": "Follow Ponte's progress. This page updates automatically.",
  "Carregando progresso…": "Loading progress…",
  "Não foi possível concluir a ação.": "The action could not be completed.",
  "A chave não foi aceita. Cole a chave atual do PC para reconectar.": "The key was not accepted. Paste the current PC key to reconnect.",
  "O PC demorou para responder. Tente novamente.": "The PC took too long to respond. Try again.",
  "Sem resposta do PC. Confira o Tailscale e a conexão.": "No response from the PC. Check Tailscale and your connection.",
  "Reconecte ao PC para usar este controle.": "Reconnect to the PC to use this control.",
  "SEU PC ESTÁ CONECTADO": "YOUR PC IS CONNECTED",
  "RECONEXÃO AUTOMÁTICA": "AUTOMATIC RECONNECTION",
  "Conexão privada · navegador pareado": "Private connection · paired browser",
  "Aguardando resposta do computador": "Waiting for the computer to respond",
  "Conexão interrompida. Tentando reconectar…": "Connection interrupted. Reconnecting…",
  "AGUARDANDO CONEXÃO": "WAITING FOR CONNECTION",
  "INDISPONÍVEL NO PC": "UNAVAILABLE ON PC",
  "Foto do monitor": "Monitor snapshot",
  "Tela ao vivo": "Live screen",
  "Áudio no PC": "PC audio",
  "Nenhuma janela em foco": "No focused window",
  "Ativar som do PC": "Unmute PC audio",
  "Monitor alterado. Inicie a transmissão do monitor escolhido.": "Monitor changed. Start the stream for the selected monitor.",
  "Nenhum monitor": "No monitor",
  "Nenhuma janela com esse nome.": "No windows with that name.",
  "Um espaço para começar.": "Room to get started.",
  "Tente outro título ou nome de aplicativo.": "Try another title or app name.",
  "As janelas abertas no PC aparecerão aqui.": "Windows open on your PC will appear here.",
  "Janela sem título": "Untitled window",
  "Abrindo no PC…": "Opening on PC…",
  "Janela em foco no PC.": "Window focused on the PC.",
  "Sua ponte está pronta.": "Your Ponte is ready.",
  "Escreva o texto que deseja enviar.": "Write the text you want to send.",
  "Texto digitado no PC.": "Text typed on the PC.",
  "Resposta de vídeo inválida.": "Invalid video response.",
  "Quadro JPEG inválido.": "Invalid JPEG frame.",
  "Cabeçalho do vídeo inválido.": "Invalid video header.",
  "Formato de transmissão não reconhecido.": "Unrecognized stream format.",
  "Tamanho do quadro inválido.": "Invalid frame size.",
  "Retomar transmissão ao vivo": "Resume live stream",
  "Reconectando ao monitor…": "Reconnecting to the monitor…",
  "A imagem está parada. Reconectando ao monitor…": "The image is a still. Reconnecting to the monitor…",
  "Último quadro · imagem parada": "Last frame · still image",
  "Transmissão pausada": "Stream paused",
  "Sem novos quadros": "No new frames",
  "Aguardando primeiro quadro": "Waiting for the first frame",
  "Transmissão pausada. Toque em iniciar para acompanhar novamente.": "Stream paused. Tap start to watch again.",
  "Esta é uma foto. Inicie ao vivo para ver as mudanças do monitor.": "This is a snapshot. Start live view to see changes on the monitor.",
  "Ajustar imagem inteira à tela": "Fit the full image on screen",
  "Não foi possível abrir o monitor.": "The monitor could not be opened.",
  "Não foi possível decodificar a imagem do monitor.": "The monitor image could not be decoded.",
  "Aguardando novos quadros do monitor…": "Waiting for new monitor frames…",
  "O PC não ofereceu uma transmissão compatível.": "The PC did not offer a compatible stream.",
  "Resposta de transmissão incompleta.": "Incomplete stream response.",
  "A transmissão foi interrompida.": "The stream was interrupted.",
  "Conexão interrompida.": "Connection interrupted.",
  "Transmissão indisponível. Confira a conexão com o PC.": "Streaming is unavailable. Check the PC connection.",
  "Mais nítido · até 6 quadros/s": "Sharper · up to 6 fps",
  "Equilibrado · até 10 quadros/s": "Balanced · up to 10 fps",
  "Automático": "Auto",
  "Sair da tela cheia": "Exit fullscreen",
  "Nenhum monitor disponível.": "No monitor available.",
  "A foto demorou para chegar. Tente novamente.": "The snapshot took too long to arrive. Try again.",
  "Arraste no touchpad. Toque em Soltar ao terminar.": "Drag on the touchpad. Tap Release when you are done.",
  "O microfone precisa de uma conexão HTTPS. Abra o endereço seguro do Ponte pelo Tailscale.": "Use the Ponte Android app or an HTTPS browser connection to record.",
  "Este navegador não oferece gravação de áudio. Abra o Ponte no Chrome ou em outro navegador atualizado.": "This browser does not support audio recording. Open Ponte in Chrome or another current browser.",
  "PERMISSÃO": "PERMISSION",
  "Permita o microfone. Você pode cancelar a espera.": "Allow microphone access. You can cancel while waiting.",
  "A permissão do microfone não chegou em 25 segundos. Libere o acesso no navegador e tente novamente.": "Microphone permission did not arrive within 25 seconds. Allow access in your browser and try again.",
  "Pedido de microfone cancelado.": "Microphone request canceled.",
  "Nenhum formato de gravação compatível neste navegador. Tente abrir no Chrome.": "No supported recording format in this browser. Try opening Ponte in Chrome.",
  "Gravação pausada perto do limite de 25 MB. Confira e envie este áudio.": "Recording stopped near the 25 MB limit. Review and send this audio.",
  "A gravação foi interrompida. Tente gravar novamente.": "Recording was interrupted. Try recording again.",
  "Nenhum áudio foi capturado. Tente novamente.": "No audio was captured. Try again.",
  "PRÉVIA": "PREVIEW",
  "Ouça antes. O envio é sua escolha.": "Listen first. You decide when to send.",
  "Só você está ouvindo. Pare para conferir.": "Recording stays on this device. Stop to review it.",
  "Microfone não permitido. Nas permissões deste site, libere o microfone e tente novamente.": "Microphone access was denied. Allow the microphone in this site's permissions and try again.",
  "Nenhum microfone encontrado neste dispositivo.": "No microphone found on this device.",
  "O microfone está ocupado. Feche outros apps que estejam gravando e tente novamente.": "The microphone is busy. Close other recording apps and try again.",
  "Não foi possível abrir o microfone.": "The microphone could not be opened.",
  "Acesso ao microfone cancelado. Você pode tentar novamente.": "Microphone access canceled. You can try again.",
  "Conecte ao PC para enviar. Sua gravação continua disponível aqui.": "Connect to the PC to send. Your recording is still available here.",
  "O áudio excede 25 MB. Grave uma mensagem mais curta.": "The audio exceeds 25 MB. Record a shorter message.",
  "Áudio salvo no PC. Escolha onde ouvir.": "Audio saved on the PC. Choose where to listen.",
  "Data indisponível": "Date unavailable",
  "Mensagem de voz": "Voice message",
  "Reprodução de áudio indisponível no PC.": "Audio playback is unavailable on the PC.",
  "Reproduzindo áudio no PC.": "Playing audio on the PC.",
  "Toque no player para ouvir neste dispositivo.": "Tap the player to listen on this device.",
  "Áudio do Ponte parado no PC.": "Ponte audio stopped on the PC.",
  "Chave removida deste navegador.": "Key removed from this browser.",
  "Ponte instalado. Abra pelo ícone da sua tela inicial.": "Ponte is installed. Open it from your home screen.",
  "Instale para abrir o Ponte direto da tela inicial, como um app.": "Install Ponte to open it from your home screen, like an app.",
  "Ponte instalado. Seu PC ganhou um atalho na tela inicial.": "Ponte is installed. Your PC now has a home screen shortcut.",
  "Este dispositivo está sem conexão.": "This device is offline.",
  "Conectando ao seu computador…": "Connecting to your computer…",
  "Imagem do monitor do PC": "Image of the PC monitor",
  "Nenhum monitor disponível": "No monitor available",
  "Nenhuma área de trabalho disponível.": "No workspaces available.",
  "Todas": "All",
  "JANELA": "WINDOW",
  "JANELAS": "WINDOWS",
  "janela": "window",
  "Aplicativo": "App",
  " · em foco": " · focused",
  "CONECTANDO": "CONNECTING",
  "AO VIVO": "LIVE",
  "RECONECTANDO": "RECONNECTING",
  "PAUSADO": "PAUSED",
  "FOTO": "SNAPSHOT",
  "Pausar ao vivo": "Pause live view",
  "O monitor ficou sem enviar imagens.": "The monitor stopped sending frames.",
  "Soltar": "Release",
  "GRAVANDO": "RECORDING",
  "FINALIZANDO": "FINISHING",
  "Parar gravação": "Stop recording",
  "Cancelar acesso ao microfone": "Cancel microphone access",
  "Enviando…": "Sending…",
  "Buscando seus áudios…": "Loading your recordings…",
  "Tocar no PC": "Play on PC",
  "Ouvir aqui": "Listen here",
  "Não foi possível carregar os áudios.": "Recordings could not be loaded.",
  "Toque em atualizar para tentar novamente.": "Tap refresh to try again.",
  "Ir para área {workspace}, {count} janela": "Go to workspace {workspace}, {count} window",
  "Ir para área {workspace}, {count} janelas": "Go to workspace {workspace}, {count} windows",
  "Filtrar área {workspace}": "Filter workspace {workspace}",
  "Focar {title}, área {workspace}": "Focus {title}, workspace {workspace}",
  "Área {workspace}": "Workspace {workspace}",
  "Área {workspace} em foco.": "Workspace {workspace} focused.",
  "{count} JANELA": "{count} WINDOW",
  "{count} JANELAS": "{count} WINDOWS",
  "Quadro às {time}": "Frame at {time}",
  "Foto às {time} · imagem parada": "Snapshot at {time} · still image",
  "Ao vivo · {profile}. O ritmo depende da conexão e do monitor.": "Live · {profile}. Frame rate depends on the connection and monitor.",
  "Monitor {monitor}": "Monitor {monitor}",
  "{message} Tentando novamente em {seconds}s.": "{message} Retrying in {seconds}s.",
  "Idioma": "Language",
  // Remote desktop client (rd.html).
  "Ponte — área de trabalho remota": "Ponte — remote desktop",
  "Aparelho": "Device",
  "Monitor": "Monitor",
  "Ponteiro": "Pointer",
  "Direto": "Direct",
  "Travado (jogos e 3D)": "Locked (games and 3D)",
  "Direto: o ponteiro do aparelho vai exatamente aonde você aponta. É o normal pra trabalhar.": "Direct: the device's pointer goes exactly where you point. The usual way to work.",
  "Travado: o ponteiro some deste PC e o movimento vai cru, como num jogo ou programa 3D. Esc devolve o ponteiro.": "Locked: the pointer disappears from this PC and raw movement goes out, as in a game or 3D app. Esc gives the pointer back.",
  "Tela cheia": "Full screen",
  "A tela cheia também manda Super, Alt+Tab e Ctrl+W pro aparelho": "Full screen also sends Super, Alt+Tab and Ctrl+W to the device",
  "Configurações": "Settings",
  "Teclado e mouse neste aparelho": "Keyboard and mouse on this device",
  "Teclado e mouse → {name}": "Keyboard and mouse → {name}",
  "Teclado e mouse → este aparelho": "Keyboard and mouse → this device",
  "o aparelho da tela": "the device on the screen",
  "Ctrl+X volta pra este aparelho. Super e Ctrl+T ficam aqui (a tela cheia leva tudo).": "Ctrl+X comes back to this device. Super and Ctrl+T stay here (full screen takes everything).",
  "Tudo vai pro aparelho, até Super. Ctrl+X ou segure Esc pra voltar.": "Everything goes to the device, Super included. Ctrl+X or hold Esc to come back.",
  "Ctrl+X ou clique na tela pra controlar {name}.": "Ctrl+X or click the screen to control {name}.",
  "Teclado e atalhos": "Keyboard and shortcuts",
  "Alterna o teclado e o mouse entre este aparelho e o que está na tela. Funciona com ou sem tela cheia.": "Switches the keyboard and mouse between this device and the one on the screen. Works with or without full screen.",
  "Segurar Esc 2 s": "Hold Esc 2 s",
  "Em tela cheia, sai e volta pra este aparelho.": "In full screen, leaves and comes back to this device.",
  "Clique na tela": "Click the screen",
  "Começa a controlar.": "Starts controlling.",
  "Na janela, letras, números e Ctrl+C/V vão pro aparelho, mas Super (os atalhos do Omarchy) e os atalhos do navegador (Ctrl+T, Ctrl+W) ficam neste PC: o navegador só entrega essas teclas em tela cheia. Em tela cheia vai tudo.": "In the window, letters, numbers and Ctrl+C/V go to the device, but Super (the Omarchy shortcuts) and the browser's own shortcuts (Ctrl+T, Ctrl+W) stay on this PC: the browser only hands those keys over in full screen. In full screen everything goes.",
  "O atalho Ctrl+X": "The Ctrl+X shortcut",
  "Teclado: {seen} eventos na página, {sent} enviados.": "Keyboard: {seen} page events, {sent} sent.",
  "Destino: {received} recebidos, {injected} injetados, {pending} pendentes.": "Target: {received} received, {injected} injected, {pending} pending.",
  "Últimas 12 teclas, só nesta página: código físico e se saiu. IME/229 indica composição local. Não é salvo nem enviado como texto.": "Last 12 keys, only on this page: physical code and whether it was sent. IME/229 means local composition. Not saved or sent as text.",
  "enviado": "sent",
  "local": "local",
  "alternou": "switched",
  "atalho reservado": "reserved shortcut",
  "Ctrl aguardando a próxima tecla": "Ctrl awaiting the next key",
  "repetição local": "local repeat",
  "sem código físico": "no physical code",
  "sem sessão": "no session",
  "teclado indisponível": "keyboard unavailable",
  "soltura sem pressão enviada": "release without a sent press",
  "Ctrl+X é reservado pra alternar, não recorta nesta janela. Ctrl+Shift+X não alterna.": "Ctrl+X is reserved for switching, not cutting in this window. Ctrl+Shift+X does not switch.",
  "só alterna o controle": "only switches control",
  "alterna e entra em tela cheia (leva o Super)": "switches and enters full screen (takes Super too)",
  "Imagem": "Picture",
  "Limite de quadros": "Frame limit",
  "60 por segundo (padrão)": "60 per second (default)",
  "30 por segundo": "30 per second",
  "15 por segundo (conexão fraca)": "15 per second (weak connection)",
  "A qualidade se ajusta sozinha à conexão; aqui fica só o teto. Mudar reconecta.": "Quality adapts to the connection by itself; this is only the ceiling. Changing it reconnects.",
  "Acompanhar o monitor em foco": "Follow the focused monitor",
  "Quando um atalho como Super+2 abre um espaço de trabalho que mora em outro monitor, a tela vai junto. Escolher um monitor na lista acima só muda a vista agora; o próximo Super+N continua acompanhando.": "When a shortcut like Super+2 opens a workspace that lives on another monitor, the screen goes with it. Picking a monitor in the list above only moves the view now; the next Super+N still follows.",
  "Área de transferência": "Clipboard",
  "Copiar e colar entre este aparelho e o da tela": "Copy and paste between this device and the one on the screen",
  "Detalhes técnicos": "Technical details",
  "Detalhes da conexão": "Connection details",
  "fps: quadros desenhados por segundo. RTT: ida e volta até o aparelho. quadro: do envio até aparecer aqui (média e p95, o pior em 20). hw/sw: decodificação na placa de vídeo ou no processador.": "fps: frames drawn per second. RTT: round trip to the device. frame: from sending to showing here (mean and p95, the worst in 20). hw/sw: decoding on the graphics card or on the processor.",
  "Conexão boa": "Good connection",
  "Conexão instável": "Unstable connection",
  "Conexão ruim": "Bad connection",
  "ida e volta de {ms} ms": "{ms} ms round trip",
  "imagem chegando com atraso (até {ms} ms)": "picture arriving late (up to {ms} ms)",
  "só {fps} quadros por segundo": "only {fps} frames per second",
  "{count} quadros perdidos": "{count} frames lost",
  "Nada fora do normal agora.": "Nothing out of the ordinary right now.",
  "Tela remota. Clique para controlar.": "Remote screen. Click to control.",
  "Retomar o controle": "Take control back",
  "Abra pelo ./ponte rd ou por um link de pareamento: este navegador ainda não tem a chave.": "Open it with ./ponte rd or a pairing link: this browser has no key yet.",
  "Reconectando…": "Reconnecting…",
  "Outro aparelho assumiu o controle deste PC.": "Another device took control of this PC.",
  "A chave foi recusada. Pareie de novo com ./ponte rd.": "The key was refused. Pair again with ./ponte rd.",
  "Sem conexão. Tentando de novo em {seconds} s…": "No connection. Trying again in {seconds} s…",
  "O PC recusou a sessão.": "The PC refused the session.",
  "O decodificador de vídeo falhou: {error}": "The video decoder failed: {error}",
  "quadro": "frame",
  "vidro": "glass",
  "sonda": "probe",
  "Sonda": "Probe",
  "Sonda: medindo…": "Probe: measuring…",
  "indisponível": "unavailable",
  "fundo animado demais": "background moves too much",
  "nenhuma mudança em 2 s": "no change in 2 s",
  "sem resultado": "no result",
  "O navegador recusou travar o ponteiro.": "The browser refused to lock the pointer.",
  "O navegador recusou a tela cheia.": "The browser refused full screen.",
  "Sem trava de teclado: atalhos do sistema continuam no seu PC.": "No keyboard lock: system shortcuts stay on your PC.",
  "Área de transferência grande demais para enviar (máx. 1 MiB).": "Clipboard too large to send (max. 1 MiB).",
  "Área de transferência enviada ({count} caracteres).": "Clipboard sent ({count} characters).",
  "Área de transferência recebida ({count} caracteres).": "Clipboard received ({count} characters).",
  "Este aparelho": "This device",
  "Sem controle daqui": "Cannot be controlled from here",
  "O controle remoto não está disponível nesse aparelho (falta captura ou entrada).": "Remote control is not available on that device (capture or input missing).",
  "A captura de tela falhou no aparelho.": "Screen capture failed on the device.",
  "O aparelho não informou nenhum monitor.": "The device reported no monitor.",
  "Esse monitor não existe mais.": "That monitor no longer exists.",
  "O aparelho não aceitou a área de transferência.": "The device did not accept the clipboard.",
  "Alfa experimental": "Experimental alpha",
  "Ponte para Omarchy": "Ponte for Omarchy",
  "Controle e monitores ao vivo": "Controls and live monitors",
  "Gravação no Android": "Android recording",
  "Validação em andamento": "Verification in progress",
  "Pareamento inicial mais simples": "Simpler first pairing",
  "Planejado": "Planned",
  "Em andamento": "In progress",
  "Ponte em construção": "Ponte in development",
  "Etapa": "Stage",
  "Atualizado {time}": "Updated {time}",
  "Progresso sincronizado agora.": "Progress just synchronized.",
  "Aguardando atualização do servidor. Tentando novamente automaticamente.": "Waiting for a server update. Retrying automatically.",
  "Acesse pelo app Ponte ou pelo navegador com HTTPS para gravar.": "Use the Ponte app or an HTTPS browser connection to record.",
  "Terminais": "Terminals",
  "Tela do PC. Use pinça para ampliar e arraste para explorar.": "PC screen. Pinch to zoom, then drag to explore.",
  "Diminuir zoom": "Zoom out",
  "Gire o celular para ver maior. Use pinça para ampliar e arraste para ler.": "Turn your phone sideways for a larger view. Pinch to zoom and drag to read.",
  "Nova sessão": "New session",
  "Sessões de texto para usar pelo celular, sem mudar o foco do PC.": "Text sessions for your phone, without changing the PC's focus.",
  "Sessão do terminal": "Terminal session",
  "Escolha ou crie uma sessão": "Choose or create a session",
  "Pausar leitura": "Pause output",
  "Retomar leitura": "Resume output",
  "Saída do terminal": "Terminal output",
  "Largura": "Width",
  "Celular · 40 colunas": "Phone · 40 columns",
  "Desktop · 80 colunas": "Desktop · 80 columns",
  "Amplo · 120 colunas": "Wide · 120 columns",
  "Encerrar": "Close session",
  "Texto para esta sessão": "Text for this session",
  "Digite aqui e depois envie": "Type here, then send",
  "Digitar": "Type text",
  "Digitar envia o texto. Enter executa separadamente. Evite enviar senhas pelo campo de texto.": "Type text sends the text. Enter executes separately. Avoid sending passwords through the text field.",
  "Comando anterior": "Previous command",
  "Próximo comando": "Next command",
  "Apagar caractere": "Backspace",
  "Você pode sair do app e voltar. Parar o serviço, sair da sessão do Linux ou reiniciar o PC pode encerrar estes terminais.": "You can leave the app and return. Stopping the service, logging out of Linux or restarting the PC may end these terminals.",
  "Terminais abertos no PC": "Terminal windows on your PC",
  "Veja a janela no monitor. O texto dessas janelas não é importado para as sessões acima.": "View the window on its monitor. Text from these windows is not imported into the sessions above.",
  "Focar e ver no monitor": "Focus and view on monitor",
  "Nenhuma janela de terminal aberta.": "No terminal windows are open.",
  "Agentes e terminais": "Agents and terminals",
  "Tudo o que está aberto no PC e no celular. Toque num agente para ler a conversa.": "Everything open on the PC and on this phone. Tap an agent to read its conversation.",
  "Conversa do agente": "Agent conversation",
  "Ver na tela": "View on screen",
  "Abrir sessão": "Open session",
  "Resposta para o agente": "Reply to the agent",
  "Responder…": "Reply…",
  "Trabalhando": "Working",
  "Esperando você": "Waiting for you",
  "Parado": "Idle",
  "Pronto": "Ready",
  "Mostrar automáticos ({count})": "Show automated ({count})",
  "Avisos de agentes": "Agent alerts",
  "Permita notificações do Ponte nas configurações pra avisar com o app fechado": "Allow Ponte notifications in Settings to get alerts with the app closed",
  "{title} precisa de você": "{title} needs you",
  "{title} terminou": "{title} finished",
  "Aberto": "Open",
  "agora": "just now",
  "há {count} min": "{count} min ago",
  "há {count} h": "{count} h ago",
  "há {count} d": "{count} d ago",
  "Sessão do Ponte": "Ponte session",
  "Janela no workspace {workspace}": "Window on workspace {workspace}",
  "Janela no PC": "Window on the PC",
  "Maestri": "Maestri",
  "Dentro de {app}": "Inside {app}",
  "Sem janela (automático)": "No window (automated)",
  "Sem janela": "No window",
  "{count} ATIVOS": "{count} ACTIVE",
  "Nenhum agente ou terminal aberto.": "No agents or terminals are open.",
  "Este agente não está mais rodando.": "This agent is no longer running.",
  "Só leitura aqui: responda pelo canvas do Maestri. O Maestri não aceita mensagem de fora dele.": "Read-only here: reply on the Maestri canvas. Maestri does not accept messages from outside it.",
  "Só leitura: este agente não tem janela de terminal nem sessão do Ponte para digitar.": "Read-only: this agent has no terminal window or Ponte session to type into.",
  "Enviar para a sessão": "Send to the session",
  "Responder no PC": "Reply on the PC",
  "Digita na sessão do Ponte e aperta Enter, sem mudar o foco do PC.": "Types into the Ponte session and presses Enter, without changing the PC's focus.",
  "Atenção: traz esta janela para a frente no PC e digita o texto + Enter nela.": "Heads up: this brings the window to the front on the PC and types the text + Enter into it.",
  "Você": "You",
  "Agente": "Agent",
  "Ação": "Action",
  "Nada escrito ainda.": "Nothing written yet.",
  "Sem conversa legível para este agente.": "No readable conversation for this agent.",
  "Carregando conversa…": "Loading conversation…",
  "Enviado para o agente.": "Sent to the agent.",
  "Conectado à sessão de texto.": "Connected to the text session.",
  "Crie uma sessão para começar.": "Create a session to begin.",
  "Instale tmux no PC para usar sessões de texto.": "Install tmux on the PC to use text sessions.",
  "Encerrar esta sessão?": "Close this session?",
  "Os processos neste terminal serão encerrados. Esta ação não pode ser desfeita.": "Processes in this terminal will end. This cannot be undone.",
  "Cancelar": "Cancel",
  "Encerrar sessão": "Close session",
  "Ler em alta resolução": "Freeze & read",
  "Ver na resolução original": "View at original resolution",
  "Painel do PC": "PC dashboard",
  "Texto vai para a janela em foco: {title}": "Text goes to the focused window: {title}",
  "Modo de cópia ativo. Saia dele no terminal do PC para voltar a digitar.": "Copy mode is active. Leave it in the PC terminal to type again.",
  "Abrir esta mesma sessão no PC": "Open this same session on the PC",
  "Comando para conectar no PC": "Command to attach on the PC",
  "Execute este comando em um terminal do PC. O texto e os processos serão os mesmos.": "Run this command in a PC terminal. Both devices share the same text and processes.",
  "Ocultar controles": "Hide controls",
  "Mostrar controles da tela": "Show screen controls",
  "Controles": "Controls",
  "ENERGIA DO PC": "PC POWER",
  "Energia": "Power",
  "Telas e monitores": "Monitors & screens",
  "Monitores": "Monitors",
  "Carregando monitores…": "Loading monitors…",
  "Nenhum monitor disponível.": "No monitors available.",
  "Superbotões": "Superbuttons",
  "Dormir inteligente": "Smart sleep",
  "Apaga telas e luzes RGB": "Turns off screens and RGB lights",
  "Acordar": "Wake up",
  "Liga telas e restaura luzes": "Turns on screens and restores lights",
  "Desligar computador": "Turn off computer",
  "Desligar PC": "Turn off PC",
  "Desligar o computador?": "Turn off computer?",
  "A máquina será completamente desligada. Para religar, use Wake-on-LAN ou o botão físico no gabinete.": "The machine will be completely shut down. To turn it back on, use Wake-on-LAN or the physical power button on the case.",
  "Confirmar e desligar": "Confirm & power off",
  "Desligar monitor {name}": "Turn off monitor {name}",
  "Ligar monitor {name}": "Turn on monitor {name}",
  "Ligado": "On",
  "Desligado": "Off",
  "Dormindo: monitores e luzes apagados.": "Smart sleep: monitors and lights turned off.",
  "PC acordado: monitores e luzes restaurados.": "PC awake: monitors and lights restored.",
  "Desligando o PC…": "Shutting down PC…",
  "Monitor ligado.": "Monitor turned on.",
  "Monitor desligado.": "Monitor turned off.",
  "Wake-on-LAN": "Wake-on-LAN",
  "MAC da Ethernet": "Ethernet MAC",
  "Ditar um comando": "Dictate a command",
  "Enviar digita o comando e executa. Toque num comando anterior para reusar. Evite senhas por aqui.": "Send types the command and runs it. Tap a past command to reuse it. Avoid passwords here.",
  "Escreva um comando…": "Write a command…",
  "Digite aqui: vai direto pro PC…": "Type here: it goes straight to the PC…",
  "Digitação indisponível neste PC.": "Typing is unavailable on this PC.",
  "Teclado automático": "Auto keyboard",
  "Teclado automático ligado: abre ao tocar num campo de texto.": "Auto keyboard on: it opens when you tap a text field.",
  "Teclado automático desligado: use o botão do teclado.": "Auto keyboard off: use the keyboard button.",
  "Enter": "Enter",
  "Histórico e opções": "History and options",
  "Novo comando": "New command",
  "Novo": "New",
  "O comando não entrou. Tente de novo.": "The command did not go through. Try again.",
  "Só colar": "Paste only",
  "Conectado pela sua rede Tailscale.": "Connected over your Tailscale network.",
  "No mesmo Tailscale, o app entra sozinho. Precisando da chave, gere com ./ponte pair no PC. Ela fica só neste aparelho.": "On the same Tailscale, the app connects on its own. If you need the key, generate it with ./ponte pair on the PC. It stays on this device only.",
  "Trocar de monitor": "Switch monitor",
  "Forçar paisagem": "Force landscape",
  "Soltar orientação": "Release orientation",
  "Só um monitor disponível.": "Only one monitor is available.",
  "Monitor {name}": "Monitor {name}",
  "Este navegador não permite girar a tela.": "This browser cannot rotate the screen.",
  "Abrir tela": "Open screen",
  "Digitar no PC": "Type on the PC",
  "Rolar o PC": "Scroll the PC",
  "Rolar para cima": "Scroll up",
  "Rolar para baixo": "Scroll down",
  "Teclas especiais": "Special keys",
  "Áreas de trabalho": "Workspaces",
  "Preencher": "Fill",
  "Mandar o texto ao PC": "Send the text to the PC",
  "Preencher: digita no PC sem Enter": "Fill: types on the PC without Enter",
  "Enviar: digita e aperta Enter": "Send: types and presses Enter",
  "Digite aqui: Preencher não aperta Enter": "Type here: Fill never presses Enter",
  "Preencher só digita. Enter só com Enviar ou ⏎.": "Fill only types. Enter only with Send or ⏎.",
  "Organizar botões": "Arrange buttons",
  "Restaurar padrão": "Restore default",
  "Próximo": "Next",
  "Selecionar o próximo botão": "Select the next button",
  "Antes": "Before",
  "Depois": "After",
  "Mover para antes": "Move earlier",
  "Mover para depois": "Move later",
  "Mover para a esquerda": "Move left",
  "Mover para cima": "Move up",
  "Mover para baixo": "Move down",
  "Mover para a direita": "Move right",
  "Selecionado: {name}": "Selected: {name}",
  "Arraste um botão ou escolha com Próximo.": "Drag a button or pick one with Next.",
  "Não deu para salvar neste aparelho.": "Could not save on this device.",
  "Organize os botões no celular.": "Arrange the buttons on your phone.",
  "Este PC": "This PC",
  "O texto tem quebra de linha, que vira Enter no PC. Tire a quebra ou use Enviar.": "The text has a line break, which becomes Enter on the PC. Remove it or use Send.",
  "Nada para preencher. Digite o texto primeiro.": "Nothing to fill. Type the text first.",
  "O PC pode já ter recebido este texto. Confira a tela e toque de novo para repetir.": "The PC may already have this text. Check the screen and tap again to repeat it.",
  "Sem confirmação do PC: o texto pode ter entrado. Confira a tela antes de repetir.": "No confirmation from the PC: the text may have gone in. Check the screen before repeating.",
  "Revise o texto e toque em Preencher ou Enviar.": "Review the text and tap Fill or Send.",
  "O texto não entrou. Tente de novo.": "The text did not go through. Try again.",
  "A tecla não chegou ao PC.": "The key did not reach the PC.",
  "Cima": "Up",
  "Baixo": "Down",
  "Esquerda": "Left",
  "Direita": "Right",
  "TELA": "SCREEN",
  "Tela do PC. Toque clica, arraste seleciona ou move como o mouse, toque longo usa o botão direito ou abre a prateleira de workspaces, pinça amplia, dois dedos rolam e segurar um dedo enquanto arrasta outro rola sob o dedo parado.": "PC screen. Tap clicks, drag selects or moves like a mouse, long-press right-clicks or opens the workspace shelf, pinch zooms, two fingers scroll, and holding one finger while dragging another scrolls under the held finger.",
  "Toque clica, arraste seleciona ou move como o mouse, toque longo abre o botão direito ou a prateleira de workspaces, pinça amplia e dois dedos rolam. Para rolar com zoom, segure um dedo e arraste outro, ou use as setas ao lado. Ao tocar num campo de texto, o teclado do celular aparece.": "Tap clicks, drag selects or moves like a mouse, long-press opens right-click or the workspace shelf, pinch zooms and two fingers scroll. To scroll while zoomed, hold one finger and drag another, or use the arrows at the side. Tapping a text field brings up the phone keyboard.",
  "A senha é digitada no PC como se fosse no teclado e não fica salva no celular.": "The password is typed on the PC as if on its keyboard and is never saved on the phone.",
  "Apagar luzes": "Lights off",
  "Arrastando · solte para largar": "Dragging · lift to drop",
  "Aurora": "Aurora",
  "Bloquear": "Lock",
  "Bloqueio da sessão": "Session lock",
  "Bloqueio do Omarchy indisponível neste PC.": "The Omarchy lock is unavailable on this PC.",
  "Brasa": "Ember",
  "Carregando luzes…": "Loading lights…",
  "Crie ou escolha uma sessão antes de falar.": "Create or choose a session before speaking.",
  "Desbloquear": "Unlock",
  "Desbloquear o PC?": "Unlock the PC?",
  "Desligar todos": "All off",
  "Digitar senha e desbloquear": "Type password and unlock",
  "Ditado por voz": "Voice dictation",
  "Ditar para o PC": "Dictate to the PC",
  "Enviar": "Send",
  "Escreva aqui, Enter envia…": "Write here, Enter sends…",
  "Estado das luzes indisponível.": "Light status unavailable.",
  "Estado do bloqueio desconhecido.": "Lock state unknown.",
  "Executar com Enter": "Run with Enter",
  "Falar no terminal": "Speak to terminal",
  "Fechar": "Close",
  "Floresta": "Forest",
  "Gravando… toque de novo para enviar.": "Recording… tap again to send.",
  "Lava": "Lava",
  "Leve · até 8 quadros/s": "Light · up to 8 fps",
  "Ligar todos": "All on",
  "Lua": "Moon",
  "Luzes RGB": "RGB lights",
  "Luzes acesas no preset {preset}.": "Lights on with the {preset} preset.",
  "Luzes apagadas.": "Lights off.",
  "Luzes apagadas. Toque em um preset ou em Restaurar.": "Lights are off. Tap a preset or Restore.",
  "Luzes apagadas, menos: {devices}. Toque em Apagar luzes de novo ou em Restaurar luzes.": "Lights are off except: {devices}. Tap Lights off again or Restore lights.",
  "Não encontrado (desligado?): {devices}.": "Not found (turned off?): {devices}.",
  "As luzes ainda estão mudando no PC. O resultado aparece aqui.": "The lights are still changing on the PC. The result will show here.",
  "Estas luzes não responderam: {devices}.": "These lights did not respond: {devices}.",
  "Luzes no preset {preset}.": "Lights set to {preset}.",
  "Luzes restauradas.": "Lights restored.",
  "MOVER PARA": "MOVE TO",
  "Monitor e qualidade": "Monitor and quality",
  "Mover janela para a área": "Move window to workspace",
  "Mover janela para área {workspace}": "Move window to workspace {workspace}",
  "Nítido · até 15 quadros/s": "Sharp · up to 15 fps",
  "Nativo · vídeo até 60 quadros/s": "Native · video up to 60 fps",
  "Este aparelho não decodifica o vídeo do PC. Usando imagens.": "This device cannot decode the PC's video. Using images.",
  "Outro aparelho está com o vídeo deste PC. Usando imagens.": "Another device has this PC's video. Using images.",
  "Oceano": "Ocean",
  "Não foi possível identificar a janela arrastada.": "The dragged window could not be identified.",
  "PC bloqueado.": "PC locked.",
  "PC bloqueado. Desbloqueie digitando a senha por aqui.": "PC locked. Unlock by typing the password from here.",
  "PC desbloqueado.": "PC unlocked.",
  "Para acordar depois, use Wake-on-LAN no mesmo Wi-Fi ou o botão do gabinete.": "To wake it later, use Wake-on-LAN on the same Wi-Fi or the case button.",
  "Parar e enviar": "Stop and send",
  "Permita o microfone…": "Allow the microphone…",
  "Programas abertos serão fechados. O Ponte volta quando o PC terminar de reiniciar.": "Open programs will close. Ponte returns when the PC finishes restarting.",
  "Reconhecimento de voz indisponível no PC. Abra o Sussurro ou o OmniVoice Studio.": "Speech recognition is unavailable on the PC. Start Sussurro or OmniVoice Studio.",
  "Reiniciando o PC…": "Restarting the PC…",
  "Reiniciar": "Restart",
  "Reiniciar agora": "Restart now",
  "Reiniciar o computador?": "Restart the computer?",
  "Restaurar luzes": "Restore lights",
  "SESSÃO": "SESSION",
  "Sair da tela": "Leave screen",
  "Senha digitada no PC.": "Password typed on the PC.",
  "Senha do PC": "PC password",
  "Sessão": "Session",
  "Suspendendo o PC…": "Suspending the PC…",
  "Suspender": "Suspend",
  "Suspender agora": "Suspend now",
  "Suspender o computador?": "Suspend the computer?",
  "Tela do PC. Um dedo move o cursor, toque clica, dois dedos rolam, pinça amplia.": "PC screen. One finger moves the pointer, tap clicks, two fingers scroll, pinch zooms.",
  "Telinha apagada": "Cooler screen off",
  "Telinha do cooler apagada.": "Cooler screen turned off.",
  "Telinha do cooler ligada.": "Cooler screen turned on.",
  "Telinha ligada": "Cooler screen on",
  "Texto digitado e Enter no PC.": "Text typed and Enter pressed on the PC.",
  "Todos os monitores desligados.": "All monitors turned off.",
  "Todos os monitores ligados.": "All monitors turned on.",
  "Janela movida para a área {workspace}.": "Window moved to workspace {workspace}.",
  "Trackpad": "Trackpad",
  "Transcrevendo…": "Transcribing…",
  "Um dedo move o cursor, toque clica, dois dedos rolam, toque longo arrasta, pinça amplia.": "One finger moves the pointer, tap clicks, two fingers scroll, long-press drags, pinch zooms.",
  "Verificando bloqueio…": "Checking lock…",
  "Você disse: {text}": "You said: {text}",
  "ativo na placa de rede": "enabled on the network card",
  "desativado na placa de rede": "disabled on the network card",
  "estado desconhecido": "unknown state",
  "COMEÇAR TRABALHO": "START WORKING",
  "Chame um agente": "Call an agent",
  "Onde começar": "Where to start",
  "Pedido": "Request",
  "O que é pra fazer? Digite ou fale (opcional)": "What should it do? Type or speak (optional)",
  "Falar o pedido": "Speak the request",
  "Começar": "Start",
  "Abre uma sessão de texto no PC, sem mexer no foco, e leva você direto pra ela.": "Opens a text session on the PC without changing focus and takes you straight to it.",
  "Abrindo {title}…": "Opening {title}…",
  "PASTA": "FOLDER",
  "MÁQUINA": "MACHINE",
  "Pasta pessoal (~)": "Home folder (~)",
  "Sessão de desenvolvimento": "Development session",
  "Nenhuma sessão": "No session",
  "Abrir no PC": "Open on the PC",
  "Texto menor": "Smaller text",
  "Texto maior": "Larger text",
  "Criar": "Create",
  "Saída da sessão": "Session output",
  "Roda no PC, na pasta do projeto, como se você tivesse aberto lá.": "Runs on the PC, in the project folder, as if you had opened it there.",
  "PC {size} · ajustar": "PC {size} · fit",
  "{size} · ajustar": "{size} · fit",
  "Ajustar a sessão ao celular": "Fit the session to the phone",
  "Atual · {cols} colunas": "Current · {cols} columns",
  "↓ ao vivo": "↓ live",
  "Teclas do agente": "Agent keys",
  "Mensagem para a sessão": "Message to the session",
  "Fale com o agente…": "Talk to the agent…",
  "Ditar": "Dictate",
  "Anexar imagem": "Attach image",
  "Desenvolvimento": "Development",
  "Abrir esta sessão no PC?": "Open this session on the PC?",
  "Abre uma janela de terminal na tela do PC, ligada a esta mesma sessão. O celular continua conectado.": "Opens a terminal window on the PC screen, attached to this same session. The phone stays connected.",
  "Só pergunto na primeira vez de cada sessão.": "Asked only the first time for each session.",
  "Novo Claude em {project}": "New Claude in {project}",
  "Texto longo demais: até {max} caracteres.": "Text too long: up to {max} characters.",
  "Imagem anexada: o caminho foi colado na sessão.": "Image attached: its path was pasted into the session.",
  "Aberta numa janela do PC.": "Opened in a PC window.",
  "Controlar qual aparelho": "Control which device",
  "APARELHOS": "DEVICES",
  "{name} · este aparelho": "{name} · this device",
  "{name} · offline": "{name} · offline",
  "Controlando {name}": "Controlling {name}",
  "Controlando {name}. Trocar de aparelho": "Controlling {name}. Switch device",
  "{name} pede para controlar este aparelho": "{name} asks to control this device",
  "Código {code}": "Code {code}",
  "Aprovar": "Approve",
  "Negar": "Deny",
  "Controlar": "Control",
  "Revogar": "Revoke",
  "Pedir acesso": "Ask for access",
  "Seus aparelhos": "Your devices",
  "este aparelho": "this device",
  "controlando {name}": "controlling {name}",
  "PC": "PC",
  "Notebook": "Notebook",
  "Celular": "Phone",
  "Servidor": "Server",
  "Outro": "Other",
  "online": "online",
  "offline": "offline",
  "sem conferir": "not checked",
  "pareado": "paired",
  "disponível": "available",
  "não pareado": "not paired",
  "aguardando aprovação": "waiting for approval",
  "negado": "denied",
  "expirou": "expired",
  "controla este aparelho": "controls this device",
  "conectado": "connected",
  "sem autorização": "not authorized",
  "Ver tela": "View screen",
  "Agentes": "Agents",
  "Sessões": "Sessions",
  "Espelhar no PC": "Mirror on the PC",
  "Informações": "Info",
  "É este aparelho.": "It is this device.",
  "Não roda a Ponte.": "Does not run Ponte.",
  "Ainda não está pareado.": "Not paired yet.",
  "Aguardando aprovação no outro aparelho.": "Waiting for approval on the other device.",
  "Já está pareado.": "Already paired.",
  "Está offline.": "It is offline.",
  "Nenhum caminho até ele: nem Ponte, nem SSH.": "No way to reach it: neither Ponte nor SSH.",
  "Sem SSH configurado para ele.": "No SSH set up for it.",
  "O SSH dele não está na lista da Ponte (ssh.hosts).": "Its SSH is not in the Ponte list (ssh.hosts).",
  "O SSH não respondeu.": "SSH did not answer.",
  "Ainda não conferido.": "Not checked yet.",
  "Não deu para ler as sessões dele.": "Could not read its sessions.",
  "Não está ligado por ADB neste PC.": "Not connected to this PC over ADB.",
  "Ainda não existe na Ponte.": "Not in Ponte yet.",
  "Agora controlando {name}.": "Now controlling {name}.",
  "Código {code}: aprove no {name}.": "Code {code}: approve it on {name}.",
  "Aprovado: {name} já pode controlar este aparelho.": "Approved: {name} can now control this device.",
  "Pedido de {name} negado.": "{name}'s request denied.",
  "Acesso com {name} revogado.": "Access with {name} revoked.",
  "Aprovar e negar só no aparelho que vai ser controlado, nunca a partir de outro.": "Approve or deny only on the device that will be controlled, never from another one.",
  "controlando agora": "controlling now",
  "Mais ações de {name}": "More actions for {name}",
  "Mostrar {count} aparelho offline": "Show {count} offline device",
  "Mostrar {count} aparelhos offline": "Show {count} offline devices",
  "Esconder os offline": "Hide offline devices",
  "Procurando aparelhos…": "Looking for devices…",
  "Procurar sessões de novo": "Look for sessions again",
  "Sessões de {name} · mostrar todas": "Sessions on {name} · show all",
  "Nenhuma sessão recente em outro aparelho.": "No recent session on another device.",
  "Interromper (Ctrl+C)": "Interrupt (Ctrl+C)",
  "Copiar (Ctrl+C)": "Copy (Ctrl+C)",
  "Opção 1": "Option 1",
  "Opção 2": "Option 2",
  "Opção 3": "Option 3",
  "Opção 4": "Option 4",
  "Trocar o modo (Shift+Tab)": "Switch mode (Shift+Tab)",
  "Nova linha sem enviar": "New line without sending",
  "Esc duas vezes (voltar a uma mensagem)": "Esc twice (go back to a message)",
  "Ctrl+C duas vezes (sair)": "Ctrl+C twice (quit)",
  "Detalhes (Ctrl+O)": "Details (Ctrl+O)",
  "Lista de tarefas (Ctrl+T)": "Task list (Ctrl+T)",
  "Comando (/)": "Command (/)",
  "Arquivo (@)": "File (@)",
  "Comando de shell (!)": "Shell command (!)",
  "Tab": "Tab",
  "Início (Home)": "Start (Home)",
  "Fim (End)": "End",
  "Página acima": "Page up",
  "Página abaixo": "Page down",
  "Apagar à frente (Delete)": "Delete forward",
  "Início da linha (Ctrl+A)": "Line start (Ctrl+A)",
  "Fim da linha (Ctrl+E)": "Line end (Ctrl+E)",
  "Apagar a linha (Ctrl+U)": "Erase the line (Ctrl+U)",
  "Apagar a palavra (Ctrl+W)": "Erase the word (Ctrl+W)",
  "Colar (Ctrl+V)": "Paste (Ctrl+V)",
  "Copiar no terminal (Ctrl+Shift+C)": "Copy in a terminal (Ctrl+Shift+C)",
  "Colar no terminal (Ctrl+Shift+V)": "Paste in a terminal (Ctrl+Shift+V)",
  "Desfazer (Ctrl+Z)": "Undo (Ctrl+Z)",
  "Refazer (Ctrl+Shift+Z)": "Redo (Ctrl+Shift+Z)",
  "Selecionar tudo (Ctrl+A)": "Select all (Ctrl+A)",
  "Repetir o último comando": "Repeat the last command",
  "Buscar no histórico (Ctrl+R)": "Search history (Ctrl+R)",
  "Limpar a tela (Ctrl+L)": "Clear the screen (Ctrl+L)",
  "Fim da entrada (Ctrl+D)": "End of input (Ctrl+D)",
  "Suspender (Ctrl+Z)": "Suspend (Ctrl+Z)",
  "Voltar o programa suspenso (fg)": "Resume the suspended program (fg)",
  "Trocar de janela (Alt+Tab)": "Switch window (Alt+Tab)",
  "Tecla Super": "Super key",
  "Próxima aba (Ctrl+Tab)": "Next tab (Ctrl+Tab)",
  "Nova aba (Ctrl+T)": "New tab (Ctrl+T)",
  "Fechar aba (Ctrl+W)": "Close tab (Ctrl+W)",
  "Buscar (Ctrl+F)": "Find (Ctrl+F)",
  "Salvar (Ctrl+S)": "Save (Ctrl+S)",
  "Recarregar (F5)": "Reload (F5)",
  "Fechar janela (Alt+F4)": "Close window (Alt+F4)",
  "Navegação": "Navigation",
  "Edição": "Editing",
  "Janelas e apps": "Windows and apps",
  "Mais teclas": "More keys",
  "Todos os atalhos": "All shortcuts",
  "Atalhos": "Shortcuts",
  "Fixar na fileira": "Pin to the row",
  "Toque numa tecla para fixar ou soltar. Toque num comando para apagar.": "Tap a key to pin or unpin it. Tap a command to delete it.",
  "Comandos salvos": "Saved commands",
  "Novo comando, ex.: npm test": "New command, e.g. npm test",
  "Novo comando": "New command",
  "Salvar": "Save",
  "Teclas do terminal": "Terminal keys",
  "Mais projetos gratuitos": "More free projects",
  "Apoiar o projeto": "Support the project",
  "Comando IA": "AI Command",
  "Sugerir comando com IA": "Suggest command with AI",
  "Descreva o que você quer fazer no terminal…": "Describe what you want to do in the terminal…",
  "Sugerir": "Suggest",
  "Consultando IA…": "Asking AI…",
  "Risco baixo": "Low risk",
  "Risco médio": "Medium risk",
  "Risco alto": "High risk",
  "Revise antes de executar. O Ponte nunca executa comandos da IA automaticamente.": "Review before running. Ponte never runs AI commands automatically.",
  "Inserir no campo": "Insert in input",
  "Executar (Confirmar)": "Run (Confirm)",
  "Comando inserido no campo. Revise antes de enviar.": "Command inserted in input. Review before sending.",
  "Sugestão descartada.": "Suggestion dismissed.",
  "Descreva o que você quer fazer primeiro.": "Describe what you want to do first."
};
  // Public API/proxy copy mirrors the authoritative catalogs; parity is tested.
  const apiMessages = {
  INVALID_MISSION: { en: 'Check the mission, destination and model before starting.', pt: 'Confira missão, destino e modelo antes de iniciar.' },
  MISSION_OPTION_UNAVAILABLE: { en: 'This harness/model is not configured on the selected machine.', pt: 'Este harness/modelo não está configurado na máquina selecionada.' },
  MISSION_DESTINATION_UNAVAILABLE: { en: 'Cannot reach the selected machine or read its capabilities. No fallback was used.', pt: 'Não foi possível acessar a máquina selecionada ou ler suas capacidades. Nenhum destino alternativo foi usado.' },
  MISSION_REQUEST_CONFLICT: { en: 'This request already belongs to another mission. Refresh before starting again.', pt: 'Este pedido já pertence a outra missão. Atualize antes de iniciar novamente.' },
  MISSION_LAUNCH_UNCERTAIN: { en: 'A launch was already attempted. Check existing sessions before creating another mission.', pt: 'Já houve uma tentativa de início. Confira as sessões existentes antes de criar outra missão.' },
  MISSION_NOT_READY: { en: 'Wait for the current response or inspect the session error before continuing.', pt: 'Aguarde a resposta atual ou confira o erro da sessão antes de continuar.' },
  "INVALID_AGENT_QUERY": {"en":"Invalid conversation cursor or wait time.","pt":"Cursor de conversa ou tempo de espera inválido."},
  "HOST_NOT_ALLOWED": {
    "en": "This host is not allowed.",
    "pt": "Host não autorizado."
  },
  "ORIGIN_NOT_ALLOWED": {
    "en": "This origin is not allowed.",
    "pt": "Origem não autorizada."
  },
  "PAYLOAD_TOO_LARGE": {
    "en": "The request exceeds the allowed size.",
    "pt": "O conteúdo excede o tamanho permitido."
  },
  "UPLOAD_TIMEOUT": {
    "en": "The upload took too long.",
    "pt": "O envio demorou demais."
  },
  "UPLOAD_INTERRUPTED": {
    "en": "The upload was interrupted.",
    "pt": "Envio interrompido."
  },
  "RATE_LIMITED": {
    "en": "Too many requests. Try again shortly.",
    "pt": "Muitas solicitações. Aguarde um instante."
  },
  "OPERATION_BUSY": {
    "en": "An operation is in progress. Try again shortly.",
    "pt": "Operação em andamento. Tente novamente em instantes."
  },
  "SERVER_RESTARTING": {
    "en": "The server is restarting.",
    "pt": "O servidor está reiniciando."
  },
  "ACTION_QUEUE_FULL": {
    "en": "Too many commands are queued.",
    "pt": "Há muitos comandos na fila."
  },
  "FILE_NOT_FOUND": {
    "en": "File not found.",
    "pt": "Arquivo não encontrado."
  },
  "METHOD_NOT_ALLOWED": {
    "en": "This method is not allowed.",
    "pt": "Método não permitido."
  },
  "INVALID_URL": {
    "en": "Invalid URL.",
    "pt": "URL inválida."
  },
  "CROSS_SITE_NOT_ALLOWED": {
    "en": "Cross-site requests are not allowed.",
    "pt": "Solicitação entre sites não permitida."
  },
  "PAIRING_REQUIRED": {
    "en": "Pair this device to continue.",
    "pt": "Pareie este dispositivo para continuar."
  },
  "JSON_REQUIRED": {
    "en": "Send the action as JSON.",
    "pt": "Envie a ação como JSON."
  },
  "INVALID_JSON": {
    "en": "Invalid JSON.",
    "pt": "JSON inválido."
  },
  "ROUTE_NOT_FOUND": {
    "en": "Route not found.",
    "pt": "Rota não encontrada."
  },
  "INTERNAL_ERROR": {
    "en": "The server could not complete the operation.",
    "pt": "O servidor não conseguiu concluir a operação."
  },
  "REPEATED_PARAMETER": {
    "en": "A parameter was repeated.",
    "pt": "Parâmetro repetido."
  },
  "INVALID_FRAME_RATE": {
    "en": "Frame rate must be between 1 and 20 frames per second.",
    "pt": "A taxa deve estar entre 1 e 20 quadros por segundo."
  },
  "INVALID_SCALE": {
    "en": "Scale must be between 0.2 and 1.",
    "pt": "A escala deve estar entre 0,2 e 1."
  },
  "WORKSPACE_MONITOR_CHANGED": { "en": "This workspace moved to another monitor. Choose again.", "pt": "A área mudou de monitor. Escolha novamente." },
  "WINDOW_MONITOR_CHANGED": { "en": "This window moved to another monitor. Choose again.", "pt": "A janela mudou de monitor. Escolha novamente." },
  "INVALID_MONITOR": {
    "en": "Invalid monitor.",
    "pt": "Monitor inválido."
  },
  "INVALID_REGION": {
    "en": "The visible monitor region is invalid.",
    "pt": "A região visível do monitor é inválida."
  },
  "STREAM_ENDED": {
    "en": "The live stream ended.",
    "pt": "Transmissão encerrada."
  },
  "INVALID_JPEG_FRAME": {
    "en": "The capture did not return a valid JPEG frame.",
    "pt": "A captura não retornou um quadro JPEG válido."
  },
  "STREAM_TOO_SLOW": {
    "en": "The connection is too slow for live streaming.",
    "pt": "A conexão está lenta demais para transmissão."
  },
  "STREAM_LIMIT_REACHED": {
    "en": "Three live views are already open. Pause one to open another.",
    "pt": "Já existem três telas ao vivo. Pause uma para abrir outra."
  },
  "HYPRLAND_UNAVAILABLE": {
    "en": "The Hyprland session is unavailable.",
    "pt": "A sessão Hyprland não está disponível."
  },
  "HYPRLAND_INVALID_RESPONSE": {
    "en": "Hyprland returned an invalid response.",
    "pt": "Resposta inválida do Hyprland."
  },
  "VOLUME_UNAVAILABLE": {
    "en": "Volume is unavailable.",
    "pt": "Volume indisponível."
  },
  "INPUT_UNAVAILABLE": {
    "en": "Mouse and shortcuts require the ydotool service.",
    "pt": "Mouse e atalhos dependem do serviço ydotool ativo."
  },
  "POINTER_INACCURATE": {
    "en": "The last pointer placement missed: pointer acceleration is still scaling the virtual mouse.",
    "pt": "O último posicionamento do ponteiro errou: a aceleração do mouse ainda está escalando o mouse virtual."
  },
  "TEXT_UNAVAILABLE": {
    "en": "Text input is unavailable: wtype was not found.",
    "pt": "Envio de texto indisponível: wtype não encontrado."
  },
  "SCREENSHOT_UNAVAILABLE": {
    "en": "Screen capture is unavailable: grim was not found.",
    "pt": "Captura de tela indisponível: grim não encontrado."
  },
  "PLAYBACK_UNAVAILABLE": {
    "en": "PC playback is unavailable: ffplay was not found.",
    "pt": "Reprodução no PC indisponível: ffplay não encontrado."
  },
  "ACTIVE_WINDOW_UNAVAILABLE": {
    "en": "The active window is unavailable.",
    "pt": "Janela ativa indisponível."
  },
  "MONITORS_UNAVAILABLE": {
    "en": "Monitors are unavailable.",
    "pt": "Monitores indisponíveis."
  },
  "WORKSPACES_UNAVAILABLE": {
    "en": "Workspaces are unavailable.",
    "pt": "Áreas de trabalho indisponíveis."
  },
  "WINDOWS_UNAVAILABLE": {
    "en": "Windows are unavailable.",
    "pt": "Janelas indisponíveis."
  },
  "INVALID_ACTION": {
    "en": "Invalid action.",
    "pt": "Ação inválida."
  },
  "INVALID_BUTTON": {
    "en": "Invalid mouse button.",
    "pt": "Botão inválido."
  },
  "INVALID_DRAG_STATE": {
    "en": "Invalid drag state.",
    "pt": "Estado de arraste inválido."
  },
  "INVALID_TEXT": {
    "en": "Send 1 to 4000 text characters without control characters.",
    "pt": "Envie texto de 1 a 4000 caracteres, sem controles."
  },
  "KEY_NOT_ALLOWED": {
    "en": "This key is not allowed.",
    "pt": "Tecla não permitida."
  },
  "TERMINAL_TEXT_INVALID": {
    "en": "Send 1 to 16000 characters; line breaks are allowed, other control characters are not.",
    "pt": "Envie de 1 a 16000 caracteres; quebras de linha podem, outros controles não."
  },
  "TERMINAL_PC_LOCKED": {
    "en": "The PC is locked. Unlock it before opening this session there.",
    "pt": "O PC está bloqueado. Desbloqueie antes de abrir esta sessão nele."
  },
  "TERMINAL_OPEN_FAILED": {
    "en": "The PC could not open a terminal window for this session.",
    "pt": "O PC não conseguiu abrir uma janela de terminal para esta sessão."
  },
  "MULTILINE_NOT_SUPPORTED": {
    "en": "This terminal is not waiting for pasted text now, so several lines would run one by one. Send one line at a time.",
    "pt": "Este terminal não está esperando texto colado agora, então várias linhas rodariam uma a uma. Mande uma linha por vez."
  },
  "INVALID_WINDOW": {
    "en": "Invalid window identifier.",
    "pt": "Identificador de janela inválido."
  },
  "WINDOW_CLOSED": {
    "en": "This window is no longer open.",
    "pt": "A janela não está mais aberta."
  },
  "AGENT_NOT_FOUND": {
    "en": "This agent or terminal is no longer running.",
    "pt": "Este agente ou terminal não está mais rodando."
  },
  "AGENT_NOT_INTERACTIVE": {
    "en": "This agent has no terminal window or Ponte session to type into.",
    "pt": "Este agente não tem janela de terminal nem sessão do Ponte para digitar."
  },
  "AGENT_FOCUS_FAILED": {
    "en": "The agent's window did not take focus, so nothing was typed.",
    "pt": "A janela do agente não recebeu o foco, então nada foi digitado."
  },
  "AGENT_PC_LOCKED": {
    "en": "The PC is locked. Unlock it before replying to an agent.",
    "pt": "O PC está bloqueado. Desbloqueie antes de responder a um agente."
  },
  "APP_NOT_ALLOWED": {
    "en": "This application is not allowed.",
    "pt": "Aplicativo não permitido."
  },
  "ACTION_NOT_ALLOWED": {
    "en": "This action is not allowed.",
    "pt": "Ação não permitida."
  },
  "AUDIO_NOT_FOUND": {
    "en": "Audio recording not found.",
    "pt": "Áudio não encontrado."
  },
  "UNSUPPORTED_AUDIO_FORMAT": {
    "en": "Use WebM, Ogg, MP4 or WAV audio.",
    "pt": "Use áudio WebM, Ogg, MP4 ou WAV."
  },
  "EMPTY_RECORDING": {
    "en": "The recording is empty or incomplete.",
    "pt": "A gravação está vazia ou incompleta."
  },
  "AUDIO_TOO_LARGE": {
    "en": "Audio recordings must not exceed 25 MiB.",
    "pt": "O áudio deve ter no máximo 25 MiB."
  },
  "AUDIO_FORMAT_MISMATCH": {
    "en": "The content does not match its audio format.",
    "pt": "O conteúdo não corresponde ao formato de áudio."
  },
  "AUDIO_STORAGE_FULL": {
    "en": "Audio storage is full.",
    "pt": "O armazenamento de áudios está cheio."
  },
  "AUDIO_ONLY_REQUIRED": {
    "en": "Send a recording containing audio only.",
    "pt": "Envie uma gravação contendo apenas áudio."
  },
  "AUDIO_TOO_LONG": {
    "en": "Each recording must not exceed 30 minutes.",
    "pt": "Cada áudio deve durar no máximo 30 minutos."
  },
  "IMAGE_NOT_FOUND": {
    "en": "Image not found.",
    "pt": "Imagem não encontrada."
  },
  "UNSUPPORTED_IMAGE_FORMAT": {
    "en": "Use a PNG, JPEG or WebP image.",
    "pt": "Use uma imagem PNG, JPEG ou WebP."
  },
  "EMPTY_IMAGE": {
    "en": "The image is empty or incomplete.",
    "pt": "A imagem está vazia ou incompleta."
  },
  "IMAGE_TOO_LARGE": {
    "en": "Images must not exceed 20 MiB.",
    "pt": "A imagem deve ter no máximo 20 MiB."
  },
  "IMAGE_FORMAT_MISMATCH": {
    "en": "The content does not match its image format.",
    "pt": "O conteúdo não corresponde ao formato da imagem."
  },
  "INVALID_IMAGE_TARGET": {
    "en": "Choose one Ponte terminal to paste into.",
    "pt": "Escolha um terminal do Ponte para colar."
  },
  "CLIPBOARD_UNAVAILABLE": {
    "en": "The PC clipboard is unavailable. Check that wl-copy is installed and the desktop session is running.",
    "pt": "A área de transferência do PC está indisponível. Verifique se o wl-copy está instalado e a sessão gráfica está ativa."
  },
  "INVALID_RECORDING": {
    "en": "This audio recording could not be validated.",
    "pt": "Não foi possível validar esta gravação de áudio."
  },
  "PLAYBACK_FAILED": {
    "en": "The recording could not be played on the PC.",
    "pt": "Não foi possível reproduzir o áudio no PC."
  },
  "NUMBER_OUT_OF_RANGE": {
    "en": "The number must be between {min} and {max}.",
    "pt": "Valor numérico deve estar entre {min} e {max}."
  },
  "COMMAND_FAILED": {
    "en": "Could not run {command}.",
    "pt": "Não foi possível executar {command}."
  },
  "proxy_redirect": {
    "en": "The PC tried to redirect the connection.",
    "pt": "O PC tentou redirecionar a conexão."
  },
  "proxy_certificate": {
    "en": "The PC certificate changed. Rebuild and reinstall the app from your PC.",
    "pt": "O certificado do PC mudou. Gere e instale o app de novo a partir do PC."
  },
  "proxy_unavailable": {
    "en": "Could not connect securely to the PC. Check Tailscale.",
    "pt": "Não foi possível conectar ao PC com segurança. Confira o Tailscale."
  },
  "proxy_background": {
    "en": "Ponte is in the background.",
    "pt": "Ponte está em segundo plano."
  },
  "proxy_incomplete": {
    "en": "Incomplete request.",
    "pt": "Pedido incompleto."
  },
  "proxy_headers_large": {
    "en": "Request headers are too large.",
    "pt": "Cabeçalho muito grande."
  },
  "proxy_request": {
    "en": "Invalid request.",
    "pt": "Pedido inválido."
  },
  "proxy_path": {
    "en": "Invalid path.",
    "pt": "Caminho inválido."
  },
  "proxy_path_denied": {
    "en": "Path is not allowed.",
    "pt": "Caminho não permitido."
  },
  "proxy_header": {
    "en": "Invalid header.",
    "pt": "Cabeçalho inválido."
  },
  "proxy_host": {
    "en": "Invalid local origin.",
    "pt": "Origem local inválida."
  },
  "proxy_origin": {
    "en": "Origin is not allowed.",
    "pt": "Origem não permitida."
  },
  "proxy_encoding": {
    "en": "Transfer-Encoding is not allowed in requests.",
    "pt": "Transfer-Encoding não permitido no pedido."
  },
  "proxy_expect": {
    "en": "Expect is not allowed.",
    "pt": "Expect não permitido."
  },
  "proxy_size": {
    "en": "Invalid request size.",
    "pt": "Tamanho inválido."
  },
  "proxy_limit": {
    "en": "The upload exceeds 26 MB.",
    "pt": "O envio excede 26 MB."
  },
  "proxy_body": {
    "en": "A request body is not allowed.",
    "pt": "Corpo não permitido."
  },
  "TERMINAL_IN_COPY_MODE": {
    "en": "This terminal is in copy mode. Exit that mode in the PC terminal before sending input.",
    "pt": "Este terminal está no modo de cópia. Saia desse modo no terminal do PC antes de enviar comandos."
  },
  "TERMINAL_UNAVAILABLE": {
    "en": "Terminals are unavailable. Check that tmux is installed and private terminal storage is accessible.",
    "pt": "Terminais indisponíveis. Verifique se o tmux está instalado e se o armazenamento privado está acessível."
  },
  "TERMINAL_NOT_FOUND": {
    "en": "This terminal session is no longer available.",
    "pt": "Esta sessão de terminal não está mais disponível."
  },
  "TERMINAL_CHANGED": {
    "en": "This terminal was changed outside Ponte and cannot be controlled here.",
    "pt": "Este terminal foi alterado fora do Ponte e não pode ser controlado aqui."
  },
  "TERMINAL_LIMIT_REACHED": {
    "en": "Four terminals are already open. Close one to create another.",
    "pt": "Já existem quatro terminais abertos. Feche um para criar outro."
  },
  "INVALID_TERMINAL_SIZE": {
    "en": "Terminal size must be 20–240 columns and 8–100 rows.",
    "pt": "O terminal deve ter de 20 a 240 colunas e de 8 a 100 linhas."
  },
  "INVALID_TERMINAL_INPUT": {
    "en": "Send either text or one terminal key.",
    "pt": "Envie texto ou uma tecla do terminal."
  },
  "AGENT_NOT_ALLOWED": {
    "en": "Choose Claude, Codex, Terminal or SSH to start a session.",
    "pt": "Escolha Claude, Codex, Terminal ou SSH para começar uma sessão."
  },
  "SSH_HOST_NOT_ALLOWED": {
    "en": "That machine is not in this computer's SSH list.",
    "pt": "Essa máquina não está na lista de SSH deste computador."
  },
  "AGENT_UNAVAILABLE": {
    "en": "{agent} is not installed on the PC.",
    "pt": "{agent} não está instalado no PC."
  },
  "INVALID_PROMPT": {
    "en": "The request must have 1–4000 characters of plain text, not starting with a dash.",
    "pt": "O pedido deve ter de 1 a 4000 caracteres de texto simples, sem começar com hífen."
  },
  "PROJECT_NOT_ALLOWED": {
    "en": "That folder is not a project in ~/Projects.",
    "pt": "Essa pasta não é um projeto em ~/Projects."
  },
  "INVALID_POWER_STATE": {
    "en": "Power state must be either on or off.",
    "pt": "O estado de energia deve ser ligado ou desligado."
  },
  "STT_UNAVAILABLE": {
    "en": "Speech recognition is unavailable on the PC. Start Sussurro or OmniVoice Studio.",
    "pt": "Reconhecimento de voz indisponível no PC. Abra o Sussurro ou o OmniVoice Studio."
  },
  "STT_FAILED": {
    "en": "The PC could not transcribe this audio.",
    "pt": "O PC não conseguiu transcrever este áudio."
  },
  "STT_EMPTY": {
    "en": "No speech was recognized. Try again closer to the microphone.",
    "pt": "Nenhuma fala reconhecida. Tente de novo mais perto do microfone."
  },
  "INVALID_PRESET": {
    "en": "Unknown light preset.",
    "pt": "Preset de luzes desconhecido."
  },
  "INVALID_PASSWORD": {
    "en": "Send the unlock password as text with 1 to 256 characters.",
    "pt": "Envie a senha de desbloqueio como texto de 1 a 256 caracteres."
  },
  "LOCK_UNAVAILABLE": {
    "en": "The Omarchy lock screen is unavailable on the PC.",
    "pt": "A tela de bloqueio do Omarchy está indisponível no PC."
  },
  "SESSION_NOT_LOCKED": {
    "en": "The PC is not locked, so no password was typed.",
    "pt": "O PC não está bloqueado, então nenhuma senha foi digitada."
  },
  "LIGHTS_UNAVAILABLE": {
    "en": "The Magma lights controller is not installed on the PC.",
    "pt": "O controlador de luzes Magma não está instalado no PC."
  },
  "LIGHTS_FAILED": {
    "en": "These lights did not respond: {devices}. Details are in the PC journal.",
    "pt": "Estas luzes não responderam: {devices}. Detalhes no journal do PC."
  },
  "SLEEP_LIGHTS_FAILED": {
    "en": "Monitors are off, but these lights stayed on: {devices}. Details are in the PC journal.",
    "pt": "Monitores apagados, mas estas luzes ficaram acesas: {devices}. Detalhes no journal do PC."
  },
  "INVALID_QUALITY": {
    "en": "JPEG quality must be between 30 and 90.",
    "pt": "A qualidade JPEG deve estar entre 30 e 90."
  },
  "AUTOPAIR_DENIED": {
    "en": "This device is not on your tailnet, so it needs the pairing key.",
    "pt": "Este aparelho não está no seu tailnet, então precisa da chave de pareamento."
  },
  "MESH_NOT_OWNER": {
    "en": "Only a device of this computer's owner on the tailnet, without tags, can ask for access.",
    "pt": "Só um aparelho do dono deste computador no tailnet, sem tag, pode pedir acesso."
  },
  "MESH_INVALID_REQUEST": {
    "en": "Invalid pairing request.",
    "pt": "Pedido de pareamento inválido."
  },
  "MESH_TOO_MANY_REQUESTS": {
    "en": "There are already 5 pending requests. Approve or deny one, or wait 10 minutes.",
    "pt": "Já há 5 pedidos pendentes. Aprove ou negue um, ou espere 10 minutos."
  },
  "MESH_REQUEST_NOT_FOUND": {
    "en": "This access request no longer exists. Ask again.",
    "pt": "Este pedido de acesso não existe mais. Peça de novo."
  },
  "MESH_CODE_NOT_FOUND": {
    "en": "No pending request has this code.",
    "pt": "Nenhum pedido pendente tem esse código."
  },
  "MESH_OWNER_ONLY": {
    "en": "Only this device's owner manages pairings, never another device.",
    "pt": "Só o dono deste aparelho gerencia pareamentos, nunca outro aparelho."
  },
  "MESH_CHAIN_DENIED": {
    "en": "A paired device cannot relay to a third device.",
    "pt": "Um aparelho pareado não pode repassar para um terceiro."
  },
  "MESH_PEER_ADDRESS": {
    "en": "This device key works only from the device it was approved for.",
    "pt": "Esta chave de aparelho só vale do aparelho para o qual foi aprovada."
  },
  "MESH_PEER_NOT_FOUND": {
    "en": "No device with that name or id was found.",
    "pt": "Nenhum aparelho com esse nome ou id foi encontrado."
  },
  "MESH_PEER_AMBIGUOUS": {
    "en": "More than one device has this name. Use its id.",
    "pt": "Mais de um aparelho tem esse nome. Use o id."
  },
  "MESH_PEER_NOT_PAIRED": {
    "en": "{name} runs Ponte but is not paired with this device yet. Ask for access first.",
    "pt": "{name} tem Ponte, mas ainda não está pareado com este aparelho. Peça acesso primeiro."
  },
  "DEVICE_NOT_PONTE": {
    "en": "{name} does not run Ponte: it can be reached by SSH, not controlled.",
    "pt": "{name} não roda a Ponte: dá para chegar por SSH, não controlar."
  },
  "WINDOWS_AGENT_UNAVAILABLE": {
    "en": "{name} is on, but its Ponte screen helper is not answering.",
    "pt": "{name} está ligado, mas o ajudante de tela da Ponte não está respondendo."
  },
  "RD_PEER_CONTROL": {
    "en": "{name} is controlling this screen through Ponte.",
    "pt": "{name} está controlando esta tela pela Ponte."
  },
  "PEER_OFFLINE": {
    "en": "{name} is not answering. Check that it is on and on Tailscale.",
    "pt": "{name} não está respondendo. Confira se está ligado e no Tailscale."
  },
  "PEER_REVOKED": {
    "en": "{name} no longer accepts this device. Pair again.",
    "pt": "{name} não aceita mais este aparelho. Pareie de novo."
  },
  "PEER_UNTRUSTED": {
    "en": "{name} presented a certificate that does not match the one saved when pairing.",
    "pt": "{name} apresentou um certificado diferente do salvo no pareamento."
  },
  "FLEET_UNAVAILABLE": {
    "en": "The fleet folder is not private. Check the permissions of Ponte's data folder.",
    "pt": "A pasta da frota não está privada. Confira as permissões da pasta de dados do Ponte."
  },
  "FLEET_MACHINE_NOT_FOUND": {
    "en": "This machine is not in the fleet. Refresh the list.",
    "pt": "Esta máquina não está na frota. Atualize a lista."
  },
  "FLEET_INVALID_REQUEST": {
    "en": "Invalid fleet request.",
    "pt": "Pedido inválido para a frota."
  },
  "FLEET_PROBE_REFUSED": {
    "en": "The machine refused the request ({reason}).",
    "pt": "A máquina recusou o pedido ({reason})."
  },
  "FLEET_HANDOFF_BUSY": {
    "en": "This session is already being moved.",
    "pt": "Esta sessão já está sendo transferida."
  },
  "FLEET_JOB_NOT_FOUND": {
    "en": "This transfer is no longer tracked.",
    "pt": "Esta transferência não está mais registrada."
  },
  "FLEET_SESSION_LIVE": {
    "en": "The agent is still open on the other machine. Close it there, or continue anyway with force.",
    "pt": "O agente ainda está aberto na outra máquina. Feche lá ou continue mesmo assim forçando."
  },
  "FLEET_RESUME_FAILED": {
    "en": "The session was copied but could not be opened in a terminal.",
    "pt": "A sessão foi copiada, mas não abriu num terminal."
  },
  "FLEET_HANDOFF_FAILED": {
    "en": "The transfer stopped at {stage}. Nothing was discarded.",
    "pt": "A transferência parou em {stage}. Nada foi descartado."
  },
  "FLEET_NO_ROUTE": {
    "en": "There is no SSH route to this machine. Add it to ~/.ssh/config.",
    "pt": "Não há rota SSH para esta máquina. Adicione em ~/.ssh/config."
  },
  "FLEET_NO_CHECKOUT": {
    "en": "The project is not on the destination and could not be cloned ({dir}).",
    "pt": "O projeto não está no destino e não deu para clonar ({dir})."
  },
  "FLEET_DEST_DIRTY": {
    "en": "The destination has uncommitted changes in {dir}. Commit or stash them there first; nothing was touched.",
    "pt": "O destino tem mudanças sem commit em {dir}. Faça commit ou stash lá antes; nada foi mexido."
  },
  "FLEET_DIVERGED": {
    "en": "Branch {branch} diverged between the machines. Merge or rebase by hand; nothing was touched.",
    "pt": "A branch {branch} divergiu entre as máquinas. Faça merge ou rebase à mão; nada foi mexido."
  },
  "FLEET_HEAD_MISMATCH": {
    "en": "The source branch moved during the transfer. Try again.",
    "pt": "A branch de origem andou durante a transferência. Tente de novo."
  },
  "FLEET_UNTRACKED_EXISTS": {
    "en": "A new file from the source already exists on the destination. Nothing was overwritten.",
    "pt": "Um arquivo novo da origem já existe no destino. Nada foi sobrescrito."
  },
  "FLEET_PATCH_FAILED": {
    "en": "The uncommitted changes did not apply cleanly on the destination. Nothing was changed.",
    "pt": "As mudanças sem commit não entraram limpas no destino. Nada foi alterado."
  },
  "FLEET_DEST_NEWER": {
    "en": "The destination has a newer copy of this session. Continue with force to replace it (a backup is kept).",
    "pt": "O destino tem uma cópia mais nova desta sessão. Continue forçando para substituir (fica um backup)."
  },
  "FLEET_SESSION_NOT_FOUND": {
    "en": "This session no longer exists on the source machine.",
    "pt": "Esta sessão não existe mais na máquina de origem."
  },
  "FLEET_CLONE_FAILED": {
    "en": "Cloning the project on the destination failed. Check its access to the repository.",
    "pt": "Falhou ao clonar o projeto no destino. Confira o acesso dele ao repositório."
  },
  "FLEET_TIMEOUT": {
    "en": "The machine did not answer in time.",
    "pt": "A máquina não respondeu a tempo."
  },
  "FLEET_AUTH": {
    "en": "SSH refused the key. Check the key on that machine.",
    "pt": "O SSH recusou a chave. Confira a chave nessa máquina."
  },
  "FLEET_UNREACHABLE": {
    "en": "The machine is unreachable.",
    "pt": "A máquina está inalcançável."
  },
  "FLEET_TAILSCALE_CHECK": {
    "en": "Tailscale SSH asks for a browser check on this route. Use a key route instead.",
    "pt": "O Tailscale SSH pede checagem no navegador nesta rota. Use uma rota por chave."
  },
  "WOL_INSTRUCTIONS": {
    "en": "Enable Wake-on-LAN in UEFI/BIOS (Power On By PCI-E) and Linux with sudo ethtool -s {interface} wol g. Wake with Magic Packet to {mac} on UDP port 9.",
    "pt": "Habilite Wake-on-LAN na BIOS/UEFI (Power On By PCI-E) e no Linux com sudo ethtool -s {interface} wol g. Acorde com Magic Packet para {mac} na porta UDP 9."
  },
  "AI_INVALID_INTENT": {
    "en": "Describe what you want to do in 1 to 500 plain characters.",
    "pt": "Descreva o que você quer fazer em 1 a 500 caracteres de texto simples."
  },
  "AI_QUOTA_EXCEEDED": {
    "en": "Daily AI suggestion limit reached. Try again tomorrow or type your command directly.",
    "pt": "Cota diária de sugestões de IA atingida. Tente novamente amanhã ou digite o comando diretamente."
  },
  "AI_UNAVAILABLE": {
    "en": "AI command suggestion is currently unavailable (offline or gateway unreachable). Your terminal still works normally.",
    "pt": "Sugestão de comando por IA indisponível no momento (sem conexão ou gateway inacessível). Seu terminal continua funcionando normalmente."
  }
};
  // Device vocabulary (ADR 0002): each code of /api/devices to its words, so every
  // surface says the same thing. Values are keys of `english` (or proper names).
  const deviceWords = {
    kind: {pc:'PC',notebook:'Notebook',phone:'Celular',server:'Servidor',other:'Outro'},
    status: {online:'online',offline:'offline',unknown:'sem conferir'},
    route: {ponte:'Ponte',tailscale:'Tailscale',ssh:'SSH',adb:'ADB'},
    ponte: {self:'este aparelho',paired:'pareado',available:'disponível',known:'não pareado',pending:'aguardando aprovação',denied:'negado',expired:'expirou',controlsMe:'controla este aparelho'},
    adb: {device:'conectado',unauthorized:'sem autorização',offline:'offline'},
    action: {screen:'Ver tela',control:'Controlar',terminal:'Terminal',agents:'Agentes',sessions:'Sessões',info:'Informações',files:'Arquivos',wake:'Acordar',pair:'Pedir acesso',revoke:'Revogar',mirror:'Espelhar no PC',approve:'Aprovar',deny:'Negar',continue:'Continuar aqui'},
    why: {SELF:'É este aparelho.',NO_PONTE:'Não roda a Ponte.',NOT_PAIRED:'Ainda não está pareado.',PAIRING_PENDING:'Aguardando aprovação no outro aparelho.',ALREADY_PAIRED:'Já está pareado.',OFFLINE:'Está offline.',NO_ROUTE:'Nenhum caminho até ele: nem Ponte, nem SSH.',NO_SSH:'Sem SSH configurado para ele.',SSH_NOT_LISTED:'O SSH dele não está na lista da Ponte (ssh.hosts).',SSH_UNREACHABLE:'O SSH não respondeu.',UNCHECKED:'Ainda não conferido.',PROBE_FAILED:'Não deu para ler as sessões dele.',NO_ADB:'Não está ligado por ADB neste PC.',NOT_AVAILABLE:'Ainda não existe na Ponte.'},
  };
  // deviceWord('why','NO_PONTE') -> 'Does not run Ponte.'; an unknown code gives '' (never the raw code).
  const deviceWord = (group,code) => hasOwn(deviceWords,group) && hasOwn(deviceWords[group],code) ? t(deviceWords[group][code]) : '';
  const storageKey = 'ponte-language';
  let language = 'en';
  try { if (localStorage.getItem(storageKey) === 'pt') language = 'pt'; } catch {}
  const reverse = new Map(Object.entries(english).map(([key,value]) => [value,key]));
  const rendered = new Map();
  const canonical = key => hasOwn(english,key) ? key : reverse.get(key) || key;
  const locale = () => language === 'pt' ? 'pt-BR' : 'en';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function t(key, values = {}) {
    if (rendered.has(key) && !Object.keys(values).length) { const previous = rendered.get(key); key = previous.key; values = previous.values; }
    key = canonical(key);
    const message = language === 'pt' ? key : english[key] ?? key;
    const result = message.replace(/\{([a-zA-Z]+)\}/g, (match,name) => hasOwn(values,name) ? String(values[name]) : match);
    if (hasOwn(english,key) && Object.keys(values).length) {
      if (rendered.size >= 200) rendered.delete(rendered.keys().next().value);
      rendered.set(result,{key,values});
    }
    return result;
  }
  function plural(one,many,count,values = {}) {
    return t(new Intl.PluralRules(locale()).select(count) === 'one' ? one : many,{...values,count:new Intl.NumberFormat(locale()).format(count)});
  }
  function html(key,values = {}) {
    return `<span data-i18n="${escape(canonical(key))}" data-i18n-values="${escape(JSON.stringify(values))}">${escape(t(key,values))}</span>`;
  }
  function apiMessage(code,parameters = {},fallback = '') {
    const entry = hasOwn(apiMessages,code) ? apiMessages[code] : null;
    if (!entry) return fallback;
    return entry[language].replace(/\{(\w+)\}/g, (match,name) => hasOwn(parameters,name) ? String(parameters[name]) : match);
  }
  function write(element,value) {
    element.removeAttribute('data-api-code'); element.removeAttribute('data-api-parameters');
    const code = value && typeof value === 'object' ? value.errorCode : null;
    const fallback = value && typeof value === 'object' ? value.message : String(value ?? '');
    if (code && hasOwn(apiMessages,code)) {
      const parameters = value.errorParameters || {};
      element.setAttribute('data-api-code',code);
      element.setAttribute('data-api-parameters',JSON.stringify(parameters));
      element.textContent = apiMessage(code,parameters,fallback);
    } else element.textContent = fallback;
  }
  function read(element) {
    const errorCode = element.getAttribute('data-api-code');
    return errorCode ? {errorCode,errorParameters:JSON.parse(element.getAttribute('data-api-parameters') || '{}'),message:element.textContent} : t(element.textContent);
  }
  function formatBytes(bytes) {
    return bytes >= 1024*1024 ? `${new Intl.NumberFormat(locale(),{minimumFractionDigits:1,maximumFractionDigits:1}).format(bytes/1024/1024)} MB` : `${new Intl.NumberFormat(locale()).format(Math.max(1,Math.round(bytes/1024)))} KB`;
  }
  function apply(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(element => {
      const values = JSON.parse(element.getAttribute('data-i18n-values') || '{}');
      element.textContent = t(element.getAttribute('data-i18n'),values);
    });
    for (const attr of ['aria-label','placeholder','title','alt','content']) {
      root.querySelectorAll(`[data-i18n-${attr}]`).forEach(element => element.setAttribute(attr,t(element.getAttribute(`data-i18n-${attr}`))));
    }
    root.querySelectorAll('[data-i18n-date]').forEach(element => {
      const date = new Date(element.getAttribute('data-i18n-date'));
      element.textContent = Number.isNaN(date.getTime()) ? t('Data indisponível') : date.toLocaleString(locale(),{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
    });
    root.querySelectorAll('[data-api-code]').forEach(element => { element.textContent = apiMessage(element.getAttribute('data-api-code'),JSON.parse(element.getAttribute('data-api-parameters') || '{}'),element.textContent); });
    root.querySelectorAll('[data-i18n-bytes]').forEach(element => { element.textContent = formatBytes(Number(element.getAttribute('data-i18n-bytes'))); });
    root.querySelectorAll('[data-language-select]').forEach(select => { select.value = language; });
  }
  function setLanguage(next) {
    if (!['en','pt'].includes(next)) return;
    language = next;
    try { localStorage.setItem(storageKey,language); } catch {}
    document.documentElement.lang = locale();
    apply();
    const title = document.querySelector('title[data-i18n]');
    if (title) document.title = t(title.dataset.i18n);
    document.dispatchEvent(new CustomEvent('ponte-language-change',{detail:{language,locale:locale()}}));
  }
  window.PonteI18n = {t,html,plural,formatBytes,apiMessage,write,read,apiMessages,apply,setLanguage,canonical,escape,get language(){return language;},get locale(){return locale();},messages:english};
  document.documentElement.lang = locale();
  document.addEventListener('change',event => { if (event.target.matches('[data-language-select]')) setLanguage(event.target.value); });
  window.addEventListener('storage',event => { if (event.key === storageKey) setLanguage(event.newValue === 'pt' ? 'pt' : 'en'); });
  window.PonteI18n.deviceWord = deviceWord; window.PonteI18n.deviceWords = deviceWords;
  apply();
})();
