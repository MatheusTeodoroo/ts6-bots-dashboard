# Textos para a página do GitHub

## Descrição do repositório (About)

Painel de desktop para controlar bots de TeamSpeak 6 (música, vídeo e site em compartilhamento de tela) sem precisar de WebQuery.

## Tópicos (topics)

`teamspeak` `teamspeak6` `ts6` `bot` `music-bot` `screen-share` `electron` `typescript` `react` `webrtc`

## Título da release

TS6 Bots Dashboard v0.1.0

## Texto da release

Primeira versão pública.

**O que tem**
- Bots de **música** (YouTube e arquivos, com fila), de **vídeo** e de **site** (compartilhamento de tela do TS6)
- Painel para criar, ligar, desligar e mover bots; player com fila, volume, barra de progresso e avançar/voltar
- Bot de tela transmitindo a mesma tela em **várias calls**
- Comandos de chat (`!play`, `!pause`, `!skip`, `!seek`…) com **permissões por usuário**
- Lista de usuários conectados e lista de comandos dentro do app

**Instalação**
1. Baixe `TS6-Bots-Dashboard-Setup-0.1.0.exe` abaixo e execute (o Windows pode avisar “editor desconhecido”: o instalador não é assinado → *Mais informações → Executar assim mesmo*).
2. Rode `instalar-dependencias.cmd` (instala `yt-dlp` e `ffmpeg` pelo winget).
3. Abra o app, configure o servidor em **Servidor** e crie seu primeiro bot.

**Limitações conhecidas**
- Windows 64 bits apenas.
- A conexão de quem assiste a tela às vezes demora alguns segundos.
- O bot de site não transmite áudio.
- A senha do servidor fica salva em texto puro em `%APPDATA%\ts6-bots\state.json`.

Projeto não oficial, sem relação com a TeamSpeak Systems.

## Texto curto para divulgar

Fiz um painel para controlar bots de TeamSpeak 6 direto do PC: música, vídeo do YouTube e sites no compartilhamento de tela, com comandos de chat e permissões por usuário. Não precisa de WebQuery nem de admin no servidor. Código aberto (MIT).
