# TS6 Bots Dashboard

Painel de desktop (Windows) para controlar **vários bots de TeamSpeak 6** que rodam no seu próprio PC:
bots de **música**, de **vídeo** e de **site** (os dois últimos usam o compartilhamento de tela do TS6).

Os bots entram no servidor como clientes comuns. **Não precisa de WebQuery, de acesso de administrador nem de plugin no servidor.**

> Projeto independente, sem ligação com a TeamSpeak Systems. Veja os [avisos](#avisos).

## O que faz

| Bot | O que faz |
| --- | --- |
| 🎵 **Música** | Toca áudio de links do YouTube, buscas e arquivos do PC, com fila |
| 🖥️ **Tela · vídeo** | Transmite um vídeo (YouTube, link direto ou arquivo) no compartilhamento de tela, com áudio |
| 🌐 **Tela · site** | Abre um site numa janela invisível e transmite o que ele mostra (sem áudio) |

No painel você pode:

- criar, remover, ligar, desligar e mover bots de canal;
- controlar o player: tocar, fila, pausar, pular, volume, barra de progresso, avançar/voltar 10 s;
- ver a **letra** da música em tempo real (no painel, no chat e, se quiser, **na tela compartilhada**);
- fazer o bot de tela **transmitir a mesma tela em várias calls** ao mesmo tempo (campo “Também transmitir em”);
- ver **quem está conectado** e dar **permissões por pessoa** para os comandos de chat;
- consultar a lista de **comandos de chat** (botão “Comandos”) e acompanhar os logs.

Os bots sempre começam **desligados** quando o app abre.

## Instalação

1. Baixe o instalador `TS6-Bots-Dashboard-Setup-x.y.z.exe` na página de [Releases](../../releases) e execute.
   O Windows pode avisar “editor desconhecido”, porque o instalador não é assinado: *Mais informações → Executar assim mesmo*.
2. Instale as duas ferramentas externas que os bots usam, rodando **`instalar-dependencias.cmd`** (usa o `winget`) ou manualmente:
   - [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) — para links do YouTube;
   - [`ffmpeg`](https://ffmpeg.org/) — para áudio e vídeo.

   Os dois precisam estar no `PATH`. Depois de instalar, feche e abra o app.
3. Abra o app, clique em **Servidor** e informe o endereço, a porta de voz (padrão 9987) e a senha (se houver).
4. **+ Novo bot**, escolha o tipo e o canal, e clique em **Ligar**.

## Rádio

O bot do tipo **Rádio ao vivo** toca uma emissora no canal e passa a se chamar "{nome do bot} - {rádio atual}", alternando com a música (no painel dá para desligar e escolher o intervalo, de 10 a 600 s). O painel tem uma lista de rádios que você edita (adicionar, renomear, excluir). Ao ligar, toca a última escolhida (padrão: Antena 1 94,7 FM). No painel ou com `!radio <nome ou link>` você troca de emissora; a busca por nome usa o diretório aberto [radio-browser.info](https://www.radio-browser.info). Se o stream cair, o bot reconecta sozinho. Precisa do ffmpeg.

A música atual aparece no painel e no `!np` (Antena 1 pelo site dela; outras rádios quando mandam o título no stream). Dá para ligar o aviso no chat a cada música (`!radio aviso`) e compartilhar uma tela gráfica da rádio com capa e histórico (`!radio tela`).

## Comandos de chat

Digite no chat do canal ou em mensagem privada para o bot. O bot de site não tem comandos.

| Comando | O que faz | Bots |
| --- | --- | --- |
| `!ligar <bot>` | Chama outro bot para o seu canal | qualquer um |
| `!desligar <bot>` | Desliga um bot | qualquer um |
| `!bots` | Lista os bots e quais estão ligados | qualquer um |
| `!radio <nome ou link>` | Troca a rádio | rádio |
| `!play <link ou busca>` (`!p`, `!add`) | Toca ou coloca na fila | música, vídeo |
| `!pause` | Pausa | música, vídeo |
| `!resume` (`!unpause`) | Continua | música, vídeo |
| `!skip` (`!next`) | Pula para o próximo | música, vídeo |
| `!stop` | Para e limpa a fila | música, vídeo |
| `!vol <0-100>` (`!volume`) | Volume | música, vídeo |
| `!np` | Mostra o que está tocando | música, vídeo |
| `!queue` (`!q`) | Mostra a fila | música, vídeo |
| `!lyrics` (`!letra`) | Mostra no chat o trecho da letra que está sendo cantado | música |
| `!lyrics screen` | Liga/desliga a letra sincronizada na tela compartilhada | música |
| `!lyrics +0.5` / `-0.5` | Ajusta a sincronia da letra (+ adianta, − atrasa; máx. 3 s) | música |
| `!lyrics artista - música` | Troca a letra da música atual por outra da busca | música |
| `!seek <tempo>` (`!goto`) | Vai para um ponto: `1:30`, `90`, `+30`, `-30` | vídeo |
| `!ff [segundos]` | Avança (10 s se omitido) | vídeo |
| `!rw [segundos]` | Volta (10 s se omitido) | vídeo |

Arquivos do seu PC só podem ser tocados pelo **painel**; o chat aceita apenas links e buscas.

### Permissões

Em **Usuários** você vê quem está conectado e escolhe, por pessoa, quais grupos de comandos ela pode usar:
*Tocar*, *Pausar/pular/parar*, *Volume*, *Avançar/voltar* e *Ver fila*. A linha “Todos os outros” define a regra padrão
(por padrão, tudo liberado). As regras seguem a **identidade (UID)** da pessoa, não o apelido. O painel do app sempre pode tudo.

## Letras

O bot de música busca a letra da faixa atual na [LRCLIB](https://lrclib.net), um banco de letras aberto (sem chave de API). Só o título e o
artista da faixa são enviados. A letra aparece:

- **no chat**, com `!lyrics` (um trecho em volta do ponto atual, para não causar flood);
- **no painel**, no cartão do bot: 3 linhas ao vivo, botão **Letra completa**, ajuste de sincronia de ±3 s e uma caixa para buscar outra letra;
- **na tela compartilhada**, ligando **Mostrar na tela** (ou `!lyrics screen`): o bot abre um compartilhamento com a linha atual em destaque
  enquanto toca e fecha quando a fila acaba.

Quando a LRCLIB só tem texto sem tempo por linha, a letra rola de forma aproximada e o app avisa “sem sincronia”. Nem toda música tem letra lá.
Se o bot achar a música errada, use `!lyrics artista - música` ou a caixa de busca do painel.

## Administração do servidor (aba "Servidor")

Um bot do tipo **Admin** entra no servidor sem voz e executa, a pedido do painel, tarefas chatas de fazer no TeamSpeak: criar, renomear, mover (arrastando) e apagar canais, editar tópico, limite, senha e permissões, salvar **modelos** de canais (com subcanais) e recriá-los, criar/copiar cargos e editar as permissões deles (lista em português, com busca por todas), dar e tirar cargos de quem está online ou já entrou, e ver o **histórico** das ações.

Configuração única: no TeamSpeak crie um cargo de servidor "Bot Admin", marque as permissões listadas na própria aba e coloque o bot nele (a aba mostra o UID). O bot só consegue o que esse cargo permite, nada é feito por comandos de chat, e só fica com poder enquanto estiver ligado. Use um cargo mínimo e dedicado.

## Compartilhamento de tela: como funciona

Os bots usam a biblioteca [`@honeybbq/teamspeak`](https://github.com/honeybbq/teamspeak-js), que fala o protocolo do TS6 em TypeScript
(incluindo a sinalização P2P de compartilhamento de tela). O vídeo é enviado por WebRTC a partir de uma janela escondida do Electron.

- Quem assiste conecta **diretamente** com o seu PC (P2P). Se o seu PC estiver atrás de NAT restritivo, pode ser que quem está fora da sua rede não consiga assistir.
- A conexão do espectador às vezes demora alguns segundos para fechar; o app tenta reiniciar a negociação sozinho.
- O bot de site não transmite o som da página.

Cada bot de tela tem um seletor de **qualidade**: Normal (720p, ~3 Mbps), Alta (1080p, ~6 Mbps, padrão) ou Máxima (1080p 60 fps, ~10 Mbps). No bot de vídeo há também **Original**: usa a resolução e os quadros do próprio vídeo, até 1440p 60 fps (~16 Mbps), e pede bem mais do processador. O gasto de upload é por espectador.

Na rádio, o link pode ser um stream direto (MP3, AAC), HLS (`.m3u8`) ou um arquivo de lista (`.pls`, `.m3u`, `.asx`, `.xspf`).

Com um bot já no canal, `!ligar música` (ou rádio, youtube, site, ou o nome do bot) chama outro bot já criado no painel para o seu canal, `!desligar <bot>` o desliga e `!bots` lista todos. `!ligar` e `!desligar` exigem a permissão **Ligar bots**, desmarcada por padrão em Usuários. O bot Admin não pode ser chamado pelo chat.

## Onde ficam os dados

Em `%APPDATA%\ts6-bots\`: `state.json` (configuração, **incluindo a senha do servidor em texto puro**), `identities\` (a identidade
de cada bot) e `ts6-bots.log`. Nada disso faz parte do repositório nem do instalador. **Não compartilhe essa pasta.**

## Desenvolvimento

Requisitos: Node.js 22+, `yt-dlp` e `ffmpeg` no `PATH`.

```powershell
npm install
npm run dev          # modo desenvolvimento
npm run typecheck
npm run dist         # gera o instalador em release\
```

Estrutura: `src/main` (processo principal: bots, TS6, mídia), `src/renderer` (painel React e a janela escondida de WebRTC),
`src/preload`, `src/shared` (tipos, comandos, permissões).

## Avisos

- Projeto **não oficial**, sem relação com a TeamSpeak Systems. “TeamSpeak” é marca de seus donos.
- Use apenas em servidores **seus ou em que você tenha permissão** para colocar bots, e respeite as regras deles.
- Baixar ou retransmitir conteúdo do YouTube e de outros serviços pode violar os termos deles e direitos autorais. A responsabilidade pelo uso é sua.
- O software é fornecido “como está”, sem garantias (veja a [licença](LICENSE)).

## Licença

[MIT](LICENSE)

---

## English summary

Windows desktop dashboard to run several **TeamSpeak 6** bots from your own PC — music, video and website bots (the last two via TS6
screen sharing). Bots join as normal voice clients; **no WebQuery or server admin access needed**. Chat commands (`!play`, `!pause`,
`!skip`, `!seek`, …), per-user command permissions, and one screen bot can stream the same screen into several channels.
Download the installer from [Releases](../../releases), then run `instalar-dependencias.cmd` (installs `yt-dlp` and `ffmpeg` via winget).
Unofficial project, MIT licensed.
