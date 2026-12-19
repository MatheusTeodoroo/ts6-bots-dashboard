import type { Perm } from './types'

export interface CommandHelp {
  usage: string
  aliases?: string
  desc: string
  perm: Perm
  /** Em quais bots existe. */
  bots: 'música e vídeo' | 'só vídeo'
}

/** Lista dos comandos de chat, usada na tela "Comandos" do app e no README. */
export const COMMANDS: CommandHelp[] = [
  { usage: '!play <link ou busca>', aliases: '!p, !add', desc: 'Toca agora ou coloca na fila (YouTube, links diretos ou o nome da música/vídeo)', perm: 'play', bots: 'música e vídeo' },
  { usage: '!pause', desc: 'Pausa', perm: 'control', bots: 'música e vídeo' },
  { usage: '!resume', aliases: '!unpause', desc: 'Continua de onde parou', perm: 'control', bots: 'música e vídeo' },
  { usage: '!skip', aliases: '!next', desc: 'Pula para o próximo da fila', perm: 'control', bots: 'música e vídeo' },
  { usage: '!stop', desc: 'Para e limpa a fila', perm: 'control', bots: 'música e vídeo' },
  { usage: '!vol <0-100>', aliases: '!volume', desc: 'Muda o volume', perm: 'volume', bots: 'música e vídeo' },
  { usage: '!np', desc: 'Mostra o que está tocando (e o tempo, no vídeo)', perm: 'info', bots: 'música e vídeo' },
  { usage: '!queue', aliases: '!q', desc: 'Mostra a fila', perm: 'info', bots: 'música e vídeo' },
  { usage: '!seek <tempo>', aliases: '!goto', desc: 'Vai para um ponto do vídeo: !seek 1:30, !seek 90, !seek +30 ou !seek -30', perm: 'seek', bots: 'só vídeo' },
  { usage: '!ff [segundos]', desc: 'Avança (10 s se não disser quanto)', perm: 'seek', bots: 'só vídeo' },
  { usage: '!rw [segundos]', desc: 'Volta (10 s se não disser quanto)', perm: 'seek', bots: 'só vídeo' }
]
