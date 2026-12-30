import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { Codec, sendChannelMessage } from '@honeybbq/teamspeak'
import OpusScript from 'opusscript'
import { DEFAULT_STATIONS, nickSeconds, radioNick, songNick, type SongInfo, type Station } from '@shared/radio'
import { hlsArgs, streamUrl } from '../radio/playlist'
import { currentSong } from '../radio/nowPlaying'
import { RADIO_PAGE } from '../radio/screenPage'
import { ScreenDriver } from './screenDriver'
import { can, permForCommand } from '@shared/perms'
import type { BotDriver, DriverContext } from './driver'
import { findStation } from './stations'
import { Ts6Session, type ChatMessage } from './ts6Session'

const RATE = 48000, CHANNELS = 2, FRAME_SAMPLES = 960 // 20 ms
const FRAME_BYTES = FRAME_SAMPLES * CHANNELS * 2

/**
 * Bot de rádio: toca um stream ao vivo (Icecast/Shoutcast/HLS) direto pelo ffmpeg e reconecta
 * sozinho se o stream cair. Ao ligar, toca a última rádio escolhida (padrão: Antena 1).
 */
export class RadioDriver implements BotDriver {
  private session: Ts6Session
  private station?: Station
  private ff?: ChildProcessWithoutNullStreams
  private pending: Buffer[] = []
  private pendingBytes = 0
  private paused = false
  private timer?: NodeJS.Timeout
  private retry?: NodeJS.Timeout
  private failures = 0
  private nextTick = 0
  private talking = false
  private volume: number
  private encoder = new OpusScript(RATE, CHANNELS, OpusScript.Application.AUDIO)

  private nick: string
  private song?: SongInfo
  private recent: SongInfo[] = []
  private songTimer?: NodeJS.Timeout
  private nickTimer?: NodeJS.Timeout
  private showingSong = false
  private screen?: ScreenDriver
  private screenOp: Promise<void> = Promise.resolve()

  constructor(private ctx: DriverContext) {
    this.nick = radioNick(ctx.config.name, this.initialStation())
    this.session = new Ts6Session(ctx, (m) => void this.onChat(m), { nick: this.nick })
    this.volume = ctx.config.volume
    this.encoder.setBitrate(96000)
  }

  async start(): Promise<void> {
    await this.session.connect()
    this.ctx.setOnline()
    // Ao reconectar, a biblioteca volta com o apelido do início: reaplica o atual.
    this.session.client.on('connected', ({ reconnected }) => { if (reconnected) this.rename(this.nick, true) })
    this.play(this.initialStation() ?? DEFAULT_STATIONS[0])
  }

  /** A última rádio tocada, com o nome que ela tem hoje na lista salva. */
  private initialStation(): Station | undefined {
    const last = this.ctx.config.station
    const saved = this.ctx.settings.stations
    return last ? saved.find((s) => s.url === last.url) ?? last : saved[0] ?? DEFAULT_STATIONS[0]
  }

  private rename(nick: string, force = false): void {
    if (!force && nick === this.nick) return
    this.nick = nick
    void this.session.setNickname(nick).catch((e: Error) => this.ctx.log('warn', `Não consegui mudar o nome para "${nick}": ${e.message}`))
  }

  /** O apelido alterna no intervalo escolhido entre "{nome} - {rádio}" e a música atual. */
  private refreshNick(showSong = this.showingSong): void {
    clearTimeout(this.nickTimer)
    const song = this.ctx.config.radioNickSong !== false && !this.paused ? this.song : undefined
    this.showingSong = !!song && showSong
    this.rename(this.showingSong ? songNick(this.ctx.config.name, song!) : radioNick(this.ctx.config.name, this.station))
    if (song) this.nickTimer = setTimeout(() => this.refreshNick(!this.showingSong), nickSeconds(this.ctx.config.radioNickSeconds) * 1000)
  }

  onConfig(patch: { name?: string; radioScreen?: boolean; radioAnnounce?: boolean; radioNickSong?: boolean; radioNickSeconds?: number }): void {
    if (patch.radioNickSong !== undefined) this.refreshNick(patch.radioNickSong)
    if (patch.radioNickSeconds !== undefined) this.refreshNick()
    if (patch.radioScreen !== undefined) this.syncScreen()
    if (patch.radioAnnounce) this.announce()
    if (patch.name !== undefined) this.refreshNick()
  }

  async stop(): Promise<void> {
    this.halt()
    this.station = undefined
    this.syncScreen()
    await this.screenOp
    await this.session.disconnect()
  }

  moveToChannel(channel: string): Promise<void> { return this.session.moveToChannel(channel) }
  async setVolume(volume: number): Promise<void> { this.volume = volume }
  listUsers() { return { users: this.session.listUsers(), selfUids: [this.session.uid] } }

  /** Numa transmissão ao vivo, pausar desliga o stream; continuar reconecta no ponto atual. */
  pause(): void { if (this.station && !this.paused) { this.paused = true; this.kill(); this.refreshNick(); this.publish() } }
  resume(): void { if (this.station && this.paused) this.play(this.station) }
  clearQueue(): void { this.halt(); this.station = undefined; this.song = undefined; this.rename(radioNick(this.ctx.config.name)); this.publish(); this.syncScreen() }

  /** Troca de rádio. Aceita o link de um stream ou o nome de uma emissora. */
  async enqueue(input: string): Promise<string> {
    const station = await findStation(input, this.ctx.settings.stations)
    this.play(station)
    this.ctx.updateConfig({ station })
    return station.name
  }

  private async onChat(m: ChatMessage): Promise<void> {
    const t = m.text.trim()
    if (!t.startsWith('!')) return
    const [cmd, ...rest] = t.slice(1).split(/\s+/)
    const name = cmd.toLowerCase()
    const arg = rest.join(' ').trim()
    if (!['radio', 'pause', 'resume', 'unpause', 'stop', 'vol', 'volume', 'np'].includes(name)) return
    const perm = permForCommand(name)
    if (!perm) return
    if (!can(this.ctx.settings, m.uid, perm)) {
      await m.reply(`Você não tem permissão para usar !${name}`).catch(() => undefined)
      return
    }
    try {
      if (name === 'radio' && ['aviso', 'tela'].includes(arg.toLowerCase())) {
        // Liga/desliga muda o que todos veem: pede a permissão de controle.
        if (!can(this.ctx.settings, m.uid, 'control')) { await m.reply('Você não tem permissão para isso'); return }
        const screen = arg.toLowerCase() === 'tela'
        const on = !(screen ? this.ctx.config.radioScreen : this.ctx.config.radioAnnounce)
        this.ctx.updateConfig(screen ? { radioScreen: on } : { radioAnnounce: on })
        await m.reply(`${screen ? 'Tela da rádio' : 'Aviso de música no chat'}: ${on ? 'ligado' : 'desligado'}`)
      } else if (name === 'radio') {
        if (arg) await m.reply(`Tocando: ${await this.enqueue(arg)}`)
        else if (this.station && this.paused) this.resume()
        else await m.reply('Uso: !radio <nome da rádio ou link do stream>')
      } else if (name === 'pause') this.pause()
      else if (name === 'resume' || name === 'unpause') this.resume()
      else if (name === 'stop') this.clearQueue()
      else if (name === 'np') await m.reply(this.station ? `${this.song ? `♪ ${this.songText(this.song)}\n` : ''}Rádio: ${this.station.name}${this.paused ? ' (pausada)' : ''}` : 'Nada tocando')
      else {
        const v = Number(arg)
        if (!arg || !Number.isFinite(v) || v < 0 || v > 100) { await m.reply('Uso: !vol 0-100'); return }
        this.ctx.updateConfig({ volume: v })
        await m.reply(`Volume: ${v}`)
      }
    } catch (e) {
      this.ctx.log('error', `Comando "!${name}": ${(e as Error).message}`)
      await m.reply(`Erro: ${(e as Error).message}`).catch(() => undefined)
    }
  }

  // ---------- reprodução ----------
  private play(station: Station): void {
    this.halt()
    if (this.station?.url !== station.url) { this.song = undefined; this.recent = [] }
    this.station = station
    this.paused = false
    this.failures = 0
    this.ctx.log('info', `Rádio: ${station.name}`)
    this.showingSong = false
    this.rename(radioNick(this.ctx.config.name, station))
    void this.open()
    this.nextTick = performance.now()
    this.tick()
    this.publish()
    this.syncScreen()
    void this.pollSong(station)
  }

  // ---------- música atual ----------
  /** Consulta a rádio a cada 10 s enquanto ela toca. */
  private async pollSong(station: Station): Promise<void> {
    const found = await currentSong(station).catch(() => null)
    if (this.station !== station || this.paused) return // trocou de rádio, pausou ou parou
    const key = (s?: SongInfo) => (s ? `${s.artist}|${s.title}` : '')
    if (key(found ?? undefined) !== key(this.song)) {
      if (this.song) this.recent = [this.song, ...this.recent.filter((r) => key(r) !== key(this.song))].slice(0, 4)
      this.song = found ?? undefined
      this.publish()
      this.announce()
      this.pushScreen()
      this.refreshNick(true)
    }
    clearTimeout(this.songTimer)
    this.songTimer = setTimeout(() => void this.pollSong(station), 10_000)
  }

  private songText(s: SongInfo): string { return s.artist ? `${s.artist} - ${s.title}` : s.title }

  private announce(): void {
    if (!this.ctx.config.radioAnnounce || !this.song || !this.station) return
    void sendChannelMessage(this.session.client, `♪ Tocando agora: ${this.songText(this.song)} (${this.station.name})`)
      .catch((e: Error) => this.ctx.log('warn', `Aviso no chat: ${e.message}`))
  }

  // ---------- tela da rádio no compartilhamento ----------
  private syncScreen(): void {
    this.screenOp = this.screenOp.then(async () => {
      const want = !!this.ctx.config.radioScreen && !!this.station
      if (want && !this.screen) await this.openScreen()
      else if (!want && this.screen) {
        const sd = this.screen
        this.screen = undefined
        await sd.stop()
        this.ctx.log('info', 'Tela da rádio: encerrada')
      }
      this.pushScreen()
    }).catch((e: Error) => this.ctx.log('warn', `Tela da rádio: ${e.message}`))
  }

  private async openScreen(): Promise<void> {
    // Reaproveita a conexão do bot; sem estado próprio no painel.
    const ctx: DriverContext = { ...this.ctx, setState: () => undefined, setOnline: () => undefined, setError: (m) => this.ctx.log('warn', m), log: (lv, m) => this.ctx.log(lv, `[tela] ${m}`) }
    const sd = new ScreenDriver(ctx, 'site', this.session)
    try {
      await sd.start()
      await sd.showPage(RADIO_PAGE)
    } catch (e) {
      await sd.stop().catch(() => undefined)
      throw e
    }
    this.screen = sd
    this.ctx.log('info', 'Tela da rádio: transmitindo')
  }

  private pushScreen(): void {
    this.screen?.runInPage(`window.setRadio(${JSON.stringify({ station: this.station?.name, song: this.song, recent: this.recent, paused: this.paused })})`)
  }

  /** Muda a cada abertura/encerramento: descarta a resolução de um link que já não interessa. */
  private attempt = 0

  private async open(): Promise<void> {
    if (!this.station) return
    const attempt = ++this.attempt
    const url = await streamUrl(this.station.url, this.failures > 0) // .pls, .m3u, .asx… viram o link do áudio
    if (attempt !== this.attempt || !this.station) return
    this.pending = []; this.pendingBytes = 0
    const ff = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      // só rede: uma "playlist" maliciosa não consegue mandar o ffmpeg ler arquivos do PC
      '-protocol_whitelist', 'http,https,tcp,tls,crypto,hls',
      '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
      '-rw_timeout', '15000000',
      ...hlsArgs(url),
      '-i', url, '-vn', '-f', 's16le', '-ar', String(RATE), '-ac', String(CHANNELS), 'pipe:1'
    ])
    this.ff = ff
    ff.stdout.on('data', (b: Buffer) => {
      if (this.ff !== ff) return
      this.pending.push(b); this.pendingBytes += b.length
      // No máximo ~4 s guardados; o resto espera no pipe.
      if (this.pendingBytes > FRAME_BYTES * 200) ff.stdout.pause()
    })
    ff.stderr.on('data', (b: Buffer) => this.ctx.log('warn', `ffmpeg: ${b.toString().trim()}`))
    ff.on('error', (e) => this.ctx.log('error', `ffmpeg: ${e.message}`))
    ff.on('close', () => {
      if (this.ff !== ff) return // fomos nós que encerramos
      this.ff = undefined
      const wait = Math.min(30, 2 ** Math.min(++this.failures, 5))
      this.ctx.log('warn', `O stream caiu; tentando de novo em ${wait} s`)
      this.retry = setTimeout(() => void this.open(), wait * 1000)
    })
  }

  private tick = (): void => {
    const now = performance.now()
    while (this.nextTick <= now) {
      const frame = this.paused ? null : this.take()
      if (!frame) {
        this.silence()
        this.nextTick = now + 20 // sem dados: espera o stream
        break
      }
      this.failures = 0
      this.sendFrame(frame)
      this.nextTick += 20
    }
    this.timer = setTimeout(this.tick, Math.max(1, this.nextTick - performance.now()))
  }

  private take(): Buffer | null {
    if (this.pendingBytes < FRAME_BYTES) return null
    const all = Buffer.concat(this.pending)
    this.pending = [all.subarray(FRAME_BYTES)]
    this.pendingBytes = all.length - FRAME_BYTES
    if (this.pendingBytes < FRAME_BYTES * 100) this.ff?.stdout.resume()
    return all.subarray(0, FRAME_BYTES)
  }

  private sendFrame(pcm: Buffer): void {
    const gain = (this.volume / 100) ** 2
    const out = Buffer.alloc(FRAME_BYTES)
    for (let i = 0; i < FRAME_BYTES; i += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm.readInt16LE(i) * gain))), i)
    try {
      this.session.client.sendVoice(new Uint8Array(this.encoder.encode(out, FRAME_SAMPLES)), Codec.OpusMusic)
      this.talking = true
    } catch (e) { this.ctx.log('warn', `Falha ao enviar áudio: ${(e as Error).message}`) }
  }

  /** Avisa o servidor que o bot parou de falar (uma vez por interrupção). */
  private silence(): void {
    if (!this.talking) return
    this.talking = false
    try { this.session.client.sendVoice(new Uint8Array(0), Codec.OpusMusic) } catch { /* desconectado */ }
  }

  private kill(): void {
    this.attempt++
    clearTimeout(this.retry)
    const ff = this.ff
    this.ff = undefined
    ff?.kill()
    clearTimeout(this.songTimer); clearTimeout(this.nickTimer)
    this.pending = []; this.pendingBytes = 0
    this.silence()
  }

  private halt(): void {
    clearTimeout(this.timer)
    this.kill()
  }

  private publish(): void {
    this.ctx.setState({ nowPlaying: this.station ? { title: this.station.name } : undefined, song: this.song, paused: this.paused, queue: [] })
    this.pushScreen()
  }
}
