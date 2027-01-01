import type { AppSettings, BotConfig, BotState, ConnectedUser, LyricsView } from '@shared/types'
import type { MediaHost } from '../media/host'
import type { ChatMessage } from './ts6Session'

/** Contexto que cada driver recebe: conexão com o servidor + callbacks de estado. */
export interface DriverContext {
  /** Sempre reflete a configuração atual do bot (canal, volume…). */
  config: BotConfig
  server: { host: string; port: number; password: string }
  settings: AppSettings
  /** Pasta onde o driver pode guardar arquivos (identidades etc.). */
  dataDir: string
  /** Janela escondida de WebRTC + servidor local de mídia. */
  media: MediaHost
  log(level: 'info' | 'warn' | 'error', message: string): void
  /** Altera e grava a configuração do bot (ex.: letras na tela, ajuste de sincronia). */
  updateConfig(patch: Partial<BotConfig>): void
  /** Comandos que valem para o app inteiro (!ligar…). Devolve true se a mensagem foi um deles. */
  botCommand?(m: ChatMessage): boolean
  setOnline(): void
  setError(message: string): void
  /** Atualiza o que o painel mostra (tocando agora, fila, pausa). */
  setState(patch: Partial<Pick<BotState, 'nowPlaying' | 'paused' | 'queue' | 'positionMs' | 'lyrics' | 'song'>>): void
}

/**
 * Um driver sabe entrar no TS6 e executar um tipo de bot.
 */
export interface BotDriver {
  start(): Promise<void>
  stop(): Promise<void>
  moveToChannel(channel: string): Promise<void>
  setVolume(volume: number): Promise<void>
  /** Controles do player (só drivers de música). */
  pause?(): void
  resume?(): void
  skip?(): void
  seek?(positionMs: number): void
  /** Adiciona uma fonte (link, busca ou caminho de arquivo) e devolve o título. */
  enqueue?(input: string, opts?: { allowFiles?: boolean }): Promise<string>
  removeFromQueue?(index: number): void
  clearQueue?(): void
  /** Quem este bot enxerga no servidor, e as identidades (UID) das conexões do próprio bot. */
  listUsers?(): { users: ConnectedUser[]; selfUids: string[] }
  /** Bots de tela: troca a lista de canais extras. */
  setExtraChannels?(channels: string[]): Promise<void>
  /** Chamado depois que o painel muda opções do bot (ex.: letras na tela). */
  onConfig?(patch: Partial<BotConfig>): void
  /** Troca a letra da faixa atual por outra encontrada na busca; devolve o título achado. */
  lyricsSearch?(query: string): Promise<string>
  reload?(): void
  back?(): void
  scroll?(dy: number): void
}
