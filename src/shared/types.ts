import type { AdminMethodName, AdminMethods } from './admin'
import type { Quality } from './quality'
import { DEFAULT_STATIONS, type SongInfo, type Station } from './radio'

export type BotKind = 'media' | 'radio' | 'screen' | 'site' | 'admin'
export type BotStatus = 'stopped' | 'connecting' | 'online' | 'error'

export interface BotConfig {
  id: string
  name: string
  kind: BotKind
  /** Canal (nome ou id) em que o bot deve ficar. */
  channel: string
  /** 0-100 */
  volume: number
  /** Só bots de tela: outros canais em que o bot também entra e transmite a mesma tela. */
  extraChannels?: string[]
  /** Só bot de música: transmite a letra sincronizada no compartilhamento de tela. */
  lyricsScreen?: boolean
  /** Só bot de música: ajuste de sincronia da letra, em ms (positivo = letra adiantada). */
  lyricsOffsetMs?: number
  /** Bot de rádio: última emissora escolhida. */
  station?: Station
  /** Bot de rádio: avisar no chat quando a música muda / transmitir a tela da rádio. */
  radioAnnounce?: boolean
  radioScreen?: boolean
  /** Nome do bot alterna com a música (ligado se não definido). */
  radioNickSong?: boolean
  /** Intervalo dessa troca, em segundos (padrão 30). */
  radioNickSeconds?: number
  /** Bots de tela: qualidade da transmissão (padrão 'high'). */
  quality?: Quality
}

export interface TrackInfo {
  title: string
  artist?: string
  durationMs?: number
}

export interface LyricLine { t: number; text: string }

/** A letra da faixa atual, como o painel e a tela a enxergam. */
export interface LyricsView {
  status: 'loading' | 'none' | 'instrumental' | 'ready'
  title?: string
  artist?: string
  /** false = a LRCLIB só tem texto simples; os tempos são estimados pela duração. */
  synced?: boolean
  lines?: LyricLine[]
  manual?: boolean
}

export interface BotState extends BotConfig {
  /** Bot de rádio: música informada pela emissora. */
  song?: SongInfo
  status: BotStatus
  error?: string
  nowPlaying?: TrackInfo
  paused?: boolean
  /** Posição atual da transmissão de vídeo, em ms. */
  positionMs?: number
  lyrics?: LyricsView
  queue: TrackInfo[]
}

export interface LogLine {
  ts: number
  botId: string | null
  level: 'info' | 'warn' | 'error'
  message: string
}

/** O que um usuário pode fazer pelo chat. O painel do app sempre pode tudo. */
export type Perm = 'play' | 'control' | 'volume' | 'seek' | 'info' | 'bots'
export const PERM_LABEL: Record<Perm, string> = {
  play: 'Tocar', control: 'Pausar/pular/parar', volume: 'Volume', seek: 'Avançar/voltar', info: 'Ver fila/tocando', bots: 'Ligar bots'
}
export const ALL_PERMS = Object.keys(PERM_LABEL) as Perm[]

export interface UserRule { uid: string; name: string; perms: Perm[] }

/** Alguém conectado ao servidor agora (visto pelos bots). */
export interface ConnectedUser { uid: string; name: string; channel: string }

export interface AppSettings {
  serverHost: string
  serverPort: number
  serverPassword: string
  /** Permissões de quem não tem regra própria. */
  defaultPerms: Perm[]
  users: UserRule[]
  /** Lista de rádios salvas. */
  stations: Station[]
}

export const DEFAULT_SETTINGS: AppSettings = {
  serverHost: '',
  serverPort: 9987,
  serverPassword: '',
  defaultPerms: ['play', 'control', 'volume', 'seek', 'info'],
  users: [],
  stations: DEFAULT_STATIONS
}

export const KIND_LABEL: Record<BotKind, string> = {
  media: 'Música · YouTube/arquivos',
  screen: 'Tela · vídeo/arquivo/link',
  site: 'Tela · site',
  admin: 'Administração · canais e cargos',
  radio: 'Rádio ao vivo'
}

export interface Api {
  /** Ações do bot Admin (aba Servidor). Só funciona com o bot Admin ligado. */
  admin<M extends AdminMethodName>(method: M, ...args: Parameters<AdminMethods[M]>): ReturnType<AdminMethods[M]>
  listBots(): Promise<BotState[]>
  createBot(input: Pick<BotConfig, 'name' | 'kind' | 'channel'>): Promise<BotState>
  updateBot(id: string, patch: Partial<Pick<BotConfig, 'name' | 'channel' | 'volume' | 'extraChannels' | 'lyricsScreen' | 'lyricsOffsetMs' | 'station' | 'radioAnnounce' | 'radioScreen' | 'quality' | 'radioNickSong' | 'radioNickSeconds'>>): Promise<void>
  removeBot(id: string): Promise<void>
  startBot(id: string): Promise<void>
  stopBot(id: string): Promise<void>
  pauseBot(id: string): Promise<void>
  resumeBot(id: string): Promise<void>
  skipBot(id: string): Promise<void>
  seekBot(id: string, positionMs: number): Promise<void>
  /** Busca outra letra ("artista - música") para a faixa atual. Devolve o título encontrado. */
  lyricsSearch(id: string, query: string): Promise<string>
  siteControl(id: string, action: 'reload' | 'back' | 'up' | 'down'): Promise<void>
  playBot(id: string, input: string): Promise<void>
  removeFromQueue(id: string, index: number): Promise<void>
  clearQueue(id: string): Promise<void>
  pickAudio(): Promise<string[]>
  getSettings(): Promise<AppSettings>
  saveSettings(s: AppSettings): Promise<void>
  listUsers(): Promise<ConnectedUser[]>
  getLogs(): Promise<LogLine[]>
  onBots(cb: (bots: BotState[]) => void): () => void
  onLog(cb: (line: LogLine) => void): () => void
}
