import type { Perm } from './types'

export interface CommandHelp {
  usage: string
  aliases?: string
  desc: string
  perm: Perm
  /** Em quais bots existe. */
  bots: 'música e vídeo' | 'só vídeo' | 'só música' | 'só rádio' | 'qualquer um'
}

/** Lista dos comandos de chat, usada na tela "Comandos" do app e no README. */
export const COMMANDS: CommandHelp[] = [
  { usage: '!ligar <bot>', desc: 'Chama outro bot para o seu canal, pelo nome ou tipo (música, rádio, youtube, site)', perm: 'bots', bots: 'qualquer um' },
  { usage: '!desligar <bot>', desc: 'Desliga um bot', perm: 'bots', bots: 'qualquer um' },
  { usage: '!bots', desc: 'Mostra os bots do painel e quais estão ligados', perm: 'info', bots: 'qualquer um' },
  { usage: '!play <link ou busca>', aliases: '!p, !add', desc: 'Toca agora ou coloca na fila (YouTube, links diretos ou o nome da música/vídeo)', perm: 'play', bots: 'música e vídeo' },
  { usage: '!radio <nome ou link>', desc: 'Troca a rádio (no bot de rádio também valem !pause, !resume, !stop, !vol e !np)', perm: 'play', bots: 'só rádio' },
  { usage: '!radio aviso', desc: 'Liga/desliga o aviso no chat a cada música nova', perm: 'control', bots: 'só rádio' },
  { usage: '!radio tela', desc: 'Liga/desliga o compartilhamento da tela da rádio', perm: 'control', bots: 'só rádio' },
  { usage: '!pause', desc: 'Pausa', perm: 'control', bots: 'música e vídeo' },
  { usage: '!resume', aliases: '!unpause', desc: 'Continua de onde parou', perm: 'control', bots: 'música e vídeo' },
  { usage: '!skip', aliases: '!next', desc: 'Pula para o próximo da fila', perm: 'control', bots: 'música e vídeo' },
  { usage: '!stop', desc: 'Para e limpa a fila', perm: 'control', bots: 'música e vídeo' },
  { usage: '!vol <0-100>', aliases: '!volume', desc: 'Muda o volume', perm: 'volume', bots: 'música e vídeo' },
  { usage: '!np', desc: 'Mostra o que está tocando (e o tempo, no vídeo)', perm: 'info', bots: 'música e vídeo' },
  { usage: '!queue', aliases: '!q', desc: 'Mostra a fila', perm: 'info', bots: 'música e vídeo' },
  { usage: '!lyrics', aliases: '!letra', desc: 'Mostra no chat o trecho da letra que está sendo cantado agora', perm: 'info', bots: 'só música' },
  { usage: '!lyrics screen', desc: 'Liga/desliga a letra sincronizada no compartilhamento de tela', perm: 'control', bots: 'só música' },
  { usage: '!lyrics +0.5 | -0.5', desc: 'Ajusta a sincronia da letra (+ adianta, − atrasa; máximo 3 s)', perm: 'control', bots: 'só música' },
  { usage: '!lyrics <artista - música>', desc: 'Troca a letra da música atual por outra encontrada na busca', perm: 'control', bots: 'só música' },
  { usage: '!seek <tempo>', aliases: '!goto', desc: 'Vai para um ponto do vídeo: !seek 1:30, !seek 90, !seek +30 ou !seek -30', perm: 'seek', bots: 'só vídeo' },
  { usage: '!ff [segundos]', desc: 'Avança (10 s se não disser quanto)', perm: 'seek', bots: 'só vídeo' },
  { usage: '!rw [segundos]', desc: 'Volta (10 s se não disser quanto)', perm: 'seek', bots: 'só vídeo' }
]
