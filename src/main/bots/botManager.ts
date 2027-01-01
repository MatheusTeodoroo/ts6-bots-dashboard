import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { appendFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEFAULT_SETTINGS,
  type AppSettings, type BotConfig, type BotState, type ConnectedUser, type LogLine
} from '@shared/types'
import { handleBotCommand, type BotControl } from './botCommands'
import type { BotDriver, DriverContext } from './driver'
import { PlaceholderDriver } from './placeholderDriver'
import { MediaDriver } from './mediaDriver'
import { ScreenDriver } from './screenDriver'
import { RadioDriver } from './radioDriver'
import { AdminDriver } from '../admin/adminDriver'
import { ADMIN_METHODS, type AdminMethodName } from '@shared/admin'
import type { MediaHost } from '../media/host'

interface Persisted { settings: AppSettings; bots: BotConfig[] }

/** Guarda a configuração em disco e mantém o estado em memória de cada bot. */
export class BotManager extends EventEmitter {
  private settings: AppSettings = { ...DEFAULT_SETTINGS }
  private bots = new Map<string, BotState>()
  private drivers = new Map<string, BotDriver>()
  private logs: LogLine[] = []
  /** Canal de visita de um bot chamado pelo chat: vale enquanto estiver ligado e não é gravado. */
  private visits = new Map<string, string>()

  constructor(private file: string, private dataDir: string, private media: MediaHost) {
    super()
    this.load()
    media.on('log', (m: string) => this.log(null, 'info', `mídia: ${m}`))
  }

  // ---- persistência (os bots sempre começam parados) ----
  private load(): void {
    if (!existsSync(this.file)) return
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8')) as Persisted
      this.settings = { ...DEFAULT_SETTINGS, ...data.settings }
      for (const c of data.bots ?? []) this.bots.set(c.id, { ...c, status: 'stopped', queue: [] })
    } catch (e) {
      this.log(null, 'error', `Falha ao ler ${this.file}: ${(e as Error).message}`)
    }
  }
  private save(): void {
    const data: Persisted = {
      settings: this.settings,
      bots: [...this.bots.values()].map(({ id, name, kind, channel, volume, extraChannels, lyricsScreen, lyricsOffsetMs, station, radioAnnounce, radioScreen, quality, radioNickSong, radioNickSeconds }) => ({ id, name, kind, channel, volume, extraChannels, lyricsScreen, lyricsOffsetMs, station, radioAnnounce, radioScreen, quality, radioNickSong, radioNickSeconds }))
    }
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(data, null, 2))
  }

  // ---- logs e eventos ----
  log(botId: string | null, level: LogLine['level'], message: string): void {
    const line: LogLine = { ts: Date.now(), botId, level, message }
    this.logs.push(line)
    try { appendFileSync(join(this.dataDir, 'ts6-bots.log'), `${new Date(line.ts).toISOString()} [${line.level}] ${this.bots.get(botId ?? '')?.name ?? 'app'}: ${message}\n`) } catch { /* sem log em arquivo */ }
    if (this.logs.length > 500) this.logs.shift()
    this.emit('log', line)
  }
  getLogs(): LogLine[] { return this.logs }
  private changed(): void { this.emit('bots', this.list()) }

  // ---- API ----
  list(): BotState[] { return [...this.bots.values()] }
  getSettings(): AppSettings { return this.settings }
  /** Mantém o mesmo objeto: os drivers já ligados enxergam as permissões novas na hora. */
  saveSettings(s: AppSettings): void { Object.assign(this.settings, s); this.save() }

  /** Usuários conectados, vistos pelos bots que estão online (sem os próprios bots). */
  listUsers(): ConnectedUser[] {
    const seen = new Map<string, ConnectedUser>()
    const mine = new Set<string>()
    for (const d of this.drivers.values()) {
      const r = d.listUsers?.()
      if (!r) continue
      r.selfUids.forEach((u) => mine.add(u))
      for (const u of r.users) if (!seen.has(u.uid)) seen.set(u.uid, u)
    }
    return [...seen.values()].filter((u) => !mine.has(u.uid)).sort((a, b) => a.name.localeCompare(b.name))
  }

  create(input: Pick<BotConfig, 'name' | 'kind' | 'channel'>): BotState {
    if (input.kind === 'admin' && [...this.bots.values()].some((b) => b.kind === 'admin')) throw new Error('Já existe um bot Admin.')
    const bot: BotState = { id: randomUUID(), volume: 50, ...input, status: 'stopped', queue: [] }
    this.bots.set(bot.id, bot)
    this.save(); this.changed()
    return bot
  }

  update(id: string, patch: Partial<Pick<BotConfig, 'name' | 'channel' | 'volume' | 'extraChannels' | 'lyricsScreen' | 'lyricsOffsetMs' | 'station' | 'radioAnnounce' | 'radioScreen' | 'quality' | 'radioNickSong' | 'radioNickSeconds'>>): void {
    const bot = this.mustGet(id)
    Object.assign(bot, patch)
    if (patch.channel !== undefined) this.visits.delete(id) // mudou no painel: vale o painel
    this.save(); this.changed()
    const d = this.drivers.get(id)
    if (d && patch.channel !== undefined) void d.moveToChannel(patch.channel)
    if (d && patch.volume !== undefined) void d.setVolume(patch.volume)
    if (d && patch.extraChannels !== undefined) void d.setExtraChannels?.(patch.extraChannels)
    d?.onConfig?.(patch)
  }

  async remove(id: string): Promise<void> {
    await this.stop(id)
    this.bots.delete(id)
    this.save(); this.changed()
  }

  async start(id: string): Promise<void> {
    const bot = this.mustGet(id)
    if (this.drivers.has(id)) return
    if (!this.settings.serverHost) {
      this.fail(bot, 'Configure o endereço do servidor antes de ligar o bot.')
      return
    }
    bot.status = 'connecting'; bot.error = undefined; this.changed()
    const ctx: DriverContext = {
      config: new Proxy(bot, { get: (t, k) => (k === 'channel' && this.visits.get(id)) || Reflect.get(t, k) }),
      botCommand: (m) => handleBotCommand(m, this.control),
      server: { host: this.settings.serverHost, port: this.settings.serverPort, password: this.settings.serverPassword },
      settings: this.settings,
      dataDir: this.dataDir,
      media: this.media,
      setState: (patch) => { Object.assign(bot, patch); this.changed() },
      log: (level, message) => this.log(id, level, message),
      updateConfig: (patch) => this.update(id, patch),
      setOnline: () => { bot.status = 'online'; this.changed(); this.log(id, 'info', 'Bot online') },
      setError: (m) => this.fail(bot, m)
    }
    const driver = this.createDriver(ctx)
    this.drivers.set(id, driver)
    try { await driver.start() } catch (e) {
      this.drivers.delete(id)
      this.fail(bot, (e as Error).message)
    }
  }

  async stop(id: string): Promise<void> {
    const bot = this.mustGet(id)
    const d = this.drivers.get(id)
    this.drivers.delete(id)
    this.visits.delete(id)
    if (d) await d.stop().catch((e) => this.log(id, 'error', (e as Error).message))
    bot.status = 'stopped'; bot.error = undefined; bot.nowPlaying = undefined; bot.queue = []; bot.positionMs = undefined; bot.lyrics = undefined; bot.song = undefined
    this.changed()
  }

  /** Liga o bot no canal pedido; se já estiver ligado, só o leva até lá. */
  async summon(id: string, channel: string): Promise<void> {
    if (channel) this.visits.set(id, channel)
    if (!this.drivers.has(id)) await this.start(id)
    // O canal inicial é pedido por nome, o que não alcança subcanais: confirma depois de entrar.
    const d = this.drivers.get(id)
    if (d && channel) await d.moveToChannel(channel)
  }

  private get control(): BotControl {
    return {
      settings: this.settings,
      list: () => this.list(),
      summon: (id, channel) => this.summon(id, channel),
      stop: (id) => this.stop(id),
      log: (message) => this.log(null, 'info', message)
    }
  }

  pause(id: string): void { this.drivers.get(id)?.pause?.() }
  resume(id: string): void { this.drivers.get(id)?.resume?.() }
  skip(id: string): void { this.drivers.get(id)?.skip?.() }

  async play(id: string, input: string): Promise<void> {
    const d = this.drivers.get(id)
    if (!d?.enqueue) throw new Error('Ligue o bot antes de escolher uma música.')
    try { await d.enqueue(input, { allowFiles: true }) } catch (e) { this.log(id, 'error', (e as Error).message); throw e }
  }
  removeFromQueue(id: string, index: number): void { this.drivers.get(id)?.removeFromQueue?.(index) }
  clearQueue(id: string): void { this.drivers.get(id)?.clearQueue?.() }

  async lyricsSearch(id: string, query: string): Promise<string> {
    const d = this.drivers.get(id)
    if (!d?.lyricsSearch) throw new Error('Ligue o bot de música antes de buscar a letra.')
    return d.lyricsSearch(query)
  }
  seek(id: string, ms: number): void { this.drivers.get(id)?.seek?.(ms) }
  siteControl(id: string, action: 'reload' | 'back' | 'up' | 'down'): void {
    const d = this.drivers.get(id)
    if (action === 'reload') d?.reload?.()
    else if (action === 'back') d?.back?.()
    else d?.scroll?.(action === 'up' ? 400 : -400)
  }

  async stopAll(): Promise<void> { await Promise.all([...this.bots.keys()].map((id) => this.stop(id))) }

  /** Ações da aba Servidor: só métodos conhecidos, e só com o bot Admin ligado. */
  async admin(method: string, args: unknown[]): Promise<unknown> {
    if (!ADMIN_METHODS.includes(method as AdminMethodName)) throw new Error(`Ação desconhecida: ${method}`)
    const d = [...this.drivers.values()].find((x): x is AdminDriver => x instanceof AdminDriver)
    if (!d) throw new Error('Ligue o bot Admin para usar a aba Servidor.')
    const fn = d.api[method as AdminMethodName] as (...a: unknown[]) => Promise<unknown>
    return fn(...args)
  }

  /** Ponto de extensão: escolhe o driver certo por tipo de bot. */
  private createDriver(ctx: DriverContext): BotDriver {
    if (ctx.config.kind === 'media') return new MediaDriver(ctx)
    if (ctx.config.kind === 'radio') return new RadioDriver(ctx)
    if (ctx.config.kind === 'screen') return new ScreenDriver(ctx, 'video')
    if (ctx.config.kind === 'site') return new ScreenDriver(ctx, 'site')
    if (ctx.config.kind === 'admin') return new AdminDriver(ctx)
    return new PlaceholderDriver(ctx)
  }

  private fail(bot: BotState, message: string): void {
    bot.status = 'error'; bot.error = message
    this.log(bot.id, 'error', message); this.changed()
  }
  private mustGet(id: string): BotState {
    const b = this.bots.get(id)
    if (!b) throw new Error('Bot não encontrado')
    return b
  }
}
