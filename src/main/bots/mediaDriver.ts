import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { Codec } from '@honeybbq/teamspeak'
import OpusScript from 'opusscript'
import type { LyricsView, TrackInfo } from '@shared/types'
import { currentLine } from '@shared/lyrics'
import { findLyrics, searchLyrics, type Lyrics } from '../lyrics/lrclib'
import { LYRICS_PAGE } from '../lyrics/screenPage'
import { ScreenDriver } from './screenDriver'
import type { BotDriver, DriverContext } from './driver'
import { resolveSource } from './resolve'
import { can, lyricsPerm, permForCommand } from '@shared/perms'
import { Ts6Session, type ChatMessage } from './ts6Session'

const RATE = 48000, CHANNELS = 2, FRAME_SAMPLES = 960 // 20 ms
const FRAME_BYTES = FRAME_SAMPLES * CHANNELS * 2

interface Track extends TrackInfo { source: string; pageUrl?: string }

/** Bot de música para YouTube (via yt-dlp) e arquivos/URLs locais (via ffmpeg). */
export class MediaDriver implements BotDriver {
  private session: Ts6Session
  private queue: Track[] = []
  private current?: Track
  private ff?: ChildProcessWithoutNullStreams
  private yt?: ChildProcess
  private pending: Buffer[] = []
  private pendingBytes = 0
  private ffDone = false
  private paused = false
  private timer?: NodeJS.Timeout
  private nextTick = 0
  private volume: number
  // letras
  private sentFrames = 0
  private lyricsData?: Lyrics
  private lyrics?: LyricsView
  private screen?: ScreenDriver
  private screenOp: Promise<void> = Promise.resolve()
  private posTimer?: NodeJS.Timeout
  private lastPub = -1
  private encoder = new OpusScript(RATE, CHANNELS, OpusScript.Application.AUDIO)

  constructor(private ctx: DriverContext) {
    this.session = new Ts6Session(ctx, (m) => void this.onChat(m))
    this.volume = ctx.config.volume
    this.encoder.setBitrate(96000)
  }

  async start(): Promise<void> {
    await this.session.connect()
    this.ctx.setOnline()
  }

  async stop(): Promise<void> {
    this.queue = []
    this.endPlayback()
    await this.screenOp
    await this.closeScreen()
    await this.session.disconnect()
  }

  moveToChannel(channel: string): Promise<void> { return this.session.moveToChannel(channel) }
  async setVolume(volume: number): Promise<void> { this.volume = volume }
  pause(): void { this.paused = true; this.publish() }
  resume(): void { this.paused = false; this.nextTick = performance.now(); this.publish() }
  skip(): void { this.endPlayback(); void this.playNext() }
  removeFromQueue(index: number): void { this.queue.splice(index, 1); this.publish() }
  clearQueue(): void { this.queue = []; this.endPlayback() }

  /** Resolve a fonte, põe na fila e começa a tocar se estiver parado. */
  async enqueue(input: string, opts: { allowFiles?: boolean } = {}): Promise<string> {
    const track = await this.resolve(input, opts.allowFiles === true)
    this.queue.push(track)
    const startNow = !this.current
    this.publish()
    if (startNow) await this.playNext()
    return track.title
  }

  listUsers() { return { users: this.session.listUsers(), selfUids: [this.session.uid] } }

  // ---------- comandos do chat ----------
  private async onChat(m: ChatMessage): Promise<void> {
    const t = m.text.trim()
    if (!t.startsWith('!')) return
    const [cmd, ...rest] = t.slice(1).split(/\s+/)
    const arg = rest.join(' ').trim()
    const isLyrics = ['lyrics', 'letra'].includes(cmd.toLowerCase())
    const perm = isLyrics ? lyricsPerm(arg) : permForCommand(cmd)
    if (!perm) return
    if (!can(this.ctx.settings, m.uid, perm)) {
      this.ctx.log('info', `${m.name} tentou !${cmd.toLowerCase()} sem permissão`)
      await m.reply(`Você não tem permissão para usar !${cmd.toLowerCase()}`).catch(() => undefined)
      return
    }
    try {
      switch (cmd.toLowerCase()) {
        case 'play': case 'p': case 'add': {
          if (!arg) { await m.reply('Uso: !play <link, arquivo ou busca>'); return }
          const wasIdle = !this.current
          const title = await this.enqueue(arg)
          await m.reply(wasIdle ? `Tocando: ${title}` : `Na fila: ${title}`)
          break
        }
        case 'lyrics': case 'letra': await this.lyricsCommand(arg, m); break
        case 'pause': this.pause(); break
        case 'resume': case 'unpause': this.resume(); break
        case 'skip': case 'next': this.skip(); break
        case 'stop': this.clearQueue(); break
        case 'vol': case 'volume': {
          const v = Number(arg)
          if (!Number.isFinite(v) || v < 0 || v > 100) { await m.reply('Uso: !vol 0-100'); return }
          this.volume = v; await m.reply(`Volume: ${v}`); break
        }
        case 'np': await m.reply(this.current ? `Tocando: ${this.current.title}` : 'Nada tocando'); break
        case 'queue': case 'q':
          await m.reply(this.queue.length ? this.queue.map((q, i) => `${i + 1}. ${q.title}`).join('\n') : 'Fila vazia'); break
      }
    } catch (e) {
      this.ctx.log('error', `Comando "!${cmd}": ${(e as Error).message}`)
      await m.reply(`Erro: ${(e as Error).message}`).catch(() => undefined)
    }
  }

  // ---------- letras ----------
  private get offset(): number { return this.ctx.config.lyricsOffsetMs ?? 0 }
  private get position(): number { return this.sentFrames * 20 }

  onConfig(patch: { lyricsScreen?: boolean; lyricsOffsetMs?: number }): void {
    if (patch.lyricsScreen !== undefined) this.syncScreen()
    if (patch.lyricsOffsetMs !== undefined) this.pushPosition()
  }

  /** Troca a letra da faixa atual pelo resultado de uma busca manual ("artista - música"). */
  async lyricsSearch(query: string): Promise<string> {
    const track = this.current
    if (!track) throw new Error('Nada tocando agora.')
    const found = await searchLyrics(query, track.durationMs ?? 0)
    if (!found) throw new Error(`Nenhuma letra encontrada para "${query}".`)
    if (this.current !== track) throw new Error('A música mudou durante a busca.')
    this.applyLyrics(found, true)
    return `${found.artist} - ${found.title}`
  }

  private async lyricsCommand(arg: string, m: ChatMessage): Promise<void> {
    if (!arg) { await m.reply(this.excerpt()); return }
    if (arg.toLowerCase() === 'screen') {
      const on = !this.ctx.config.lyricsScreen
      this.ctx.updateConfig({ lyricsScreen: on })
      await m.reply(on ? 'Letras na tela: ligadas (abre o compartilhamento enquanto toca)' : 'Letras na tela: desligadas')
      return
    }
    if (/^[+-]\d+(?:[.,]\d+)?$/.test(arg)) {
      const next = Math.max(-3000, Math.min(3000, Math.round((this.offset + Number(arg.replace(',', '.')) * 1000) / 100) * 100))
      this.ctx.updateConfig({ lyricsOffsetMs: next })
      await m.reply(`Sincronia da letra: ${next > 0 ? '+' : ''}${(next / 1000).toFixed(1)} s`)
      return
    }
    await m.reply(`Letra trocada: ${await this.lyricsSearch(arg)}`)
  }

  /** Trecho da letra em volta do ponto atual, curto o bastante para uma mensagem só. */
  private excerpt(): string {
    const v = this.lyrics
    if (!this.current) return 'Nada tocando'
    if (!v || v.status === 'loading') return 'Buscando a letra… tente de novo em instantes'
    if (v.status === 'none') return `Não achei a letra de "${this.current.title}". Use !lyrics artista - música`
    if (v.status === 'instrumental') return 'Esta música é instrumental'
    const lines = v.lines ?? []
    const i = Math.max(0, currentLine(lines, this.position + this.offset))
    const out = lines.slice(Math.max(0, i - 1), i + 7).map((l, k) => (k + Math.max(0, i - 1) === i ? '▶ ' : '') + (l.text || '♪'))
    const text = `${v.artist} - ${v.title}\n${out.join('\n')}\n(letra completa no painel do app${v.synced ? '' : '; sem sincronia, aproximada'})`
    return text.length > 900 ? text.slice(0, 897) + '…' : text
  }

  private async loadLyrics(track: Track): Promise<void> {
    this.lyricsData = undefined
    this.lyrics = { status: 'loading', title: track.title, artist: track.artist }
    this.publish(); this.pushLyrics()
    try {
      const l = await findLyrics(track.title, track.artist, track.durationMs ?? 0)
      if (this.current === track) this.applyLyrics(l, false)
    } catch (e) {
      this.ctx.log('warn', `Letra: ${(e as Error).message}`)
      if (this.current === track) this.applyLyrics(null, false)
    }
  }

  private applyLyrics(l: Lyrics | null, manual: boolean): void {
    this.lyricsData = l ?? undefined
    this.lyrics = !l
      ? { status: 'none', title: this.current?.title, artist: this.current?.artist }
      : l.instrumental
        ? { status: 'instrumental', title: l.title, artist: l.artist, manual }
        : { status: 'ready', title: l.title, artist: l.artist, synced: l.synced, lines: l.lines, manual }
    this.publish(); this.pushLyrics()
  }

  // ---------- letras na tela compartilhada ----------
  private syncScreen(): void {
    this.screenOp = this.screenOp.then(async () => {
      const want = !!this.ctx.config.lyricsScreen && !!this.current
      if (want && !this.screen) await this.openScreen()
      else if (!want && this.screen) await this.closeScreen()
      else if (want) this.pushLyrics()
    }).catch((e: Error) => this.ctx.log('warn', `Letras na tela: ${e.message}`))
  }

  private async openScreen(): Promise<void> {
    // O visualizador reaproveita a conexão do bot; sem estado próprio no painel.
    const ctx = { ...this.ctx, setState: () => undefined, setOnline: () => undefined, setError: (m: string) => this.ctx.log('warn', m), log: (lv: 'info' | 'warn' | 'error', m: string) => this.ctx.log(lv, `[tela] ${m}`) }
    const sd = new ScreenDriver(ctx, 'site', this.session)
    try {
      await sd.start()
      await sd.showPage(LYRICS_PAGE)
    } catch (e) {
      await sd.stop().catch(() => undefined)
      throw e
    }
    this.screen = sd
    this.ctx.log('info', 'Letras na tela: transmitindo')
    this.pushLyrics()
  }

  private async closeScreen(): Promise<void> {
    const sd = this.screen
    this.screen = undefined
    if (sd) { await sd.stop().catch(() => undefined); this.ctx.log('info', 'Letras na tela: encerrado') }
  }

  private pushLyrics(): void {
    if (!this.screen) return
    const v = this.lyrics ?? { status: 'none' as const }
    const payload = { ...v, durationMs: this.current?.durationMs ?? 0, title: v.title ?? this.current?.title ?? '', artist: v.artist ?? this.current?.artist ?? '' }
    this.screen.runInPage(`window.setLyrics(${JSON.stringify(payload)})`)
    this.pushPosition()
  }

  private pushPosition(): void {
    this.screen?.runInPage(`window.setState(${JSON.stringify({ pos: this.position + this.offset, playing: !this.paused, durationMs: this.current?.durationMs ?? 0 })})`)
  }

  private startPositionTimer(): void {
    clearInterval(this.posTimer)
    let n = 0
    this.posTimer = setInterval(() => {
      // O painel recebe a posição 2 vezes por segundo; a tela, 4 (ela interpola entre uma e outra).
      if (++n % 2 === 0 && !this.paused && this.position !== this.lastPub) { this.lastPub = this.position; this.ctx.setState({ positionMs: this.position }) }
      this.pushPosition()
    }, 250)
  }

  // ---------- resolução de fontes ----------
  private async resolve(input: string, allowFiles: boolean): Promise<Track> {
    const r = await resolveSource(input, { mode: 'audio', allowFiles })
    return { title: r.title, artist: r.artist, durationMs: r.durationMs, source: r.source, pageUrl: r.pageUrl }
  }

  // ---------- reprodução ----------
  private async playNext(): Promise<void> {
    const track = this.queue.shift()
    if (!track) { this.current = undefined; this.publish(); return }
    this.current = track
    this.ffDone = false; this.pending = []; this.pendingBytes = 0; this.paused = false
    this.sentFrames = 0; this.lastPub = -1
    this.ctx.log('info', `Tocando: ${track.title}`)
    this.startPositionTimer()
    void this.loadLyrics(track)
    this.syncScreen()
    // Links do YouTube: o yt-dlp baixa (o ffmpeg sozinho leva "403 Forbidden") e entrega ao ffmpeg.
    const viaYtDlp = !!track.pageUrl
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', viaYtDlp ? 'pipe:0' : track.source, '-f', 's16le', '-ar', String(RATE), '-ac', String(CHANNELS), 'pipe:1'])
    this.ff = ff
    if (viaYtDlp) {
      const yt = spawn('yt-dlp', ['--js-runtimes', 'node', '--no-playlist', '-q', '-f', 'bestaudio/best', '-o', '-', track.pageUrl!])
      this.yt = yt
      yt.stdout.pipe(ff.stdin)
      ff.stdin.on('error', () => undefined)
      yt.stderr.on('data', (b: Buffer) => this.ctx.log('warn', `yt-dlp: ${b.toString().trim()}`))
      yt.on('error', (e) => this.ctx.log('error', `yt-dlp: ${e.message}`))
    }
    ff.stdout.on('data', (b: Buffer) => { this.pending.push(b); this.pendingBytes += b.length; this.throttle() })
    ff.stderr.on('data', (b: Buffer) => this.ctx.log('warn', `ffmpeg: ${b.toString().trim()}`))
    ff.on('error', (e) => { this.ctx.log('error', `ffmpeg: ${e.message}`); this.endPlayback(); void this.playNext() })
    ff.on('close', () => { if (this.ff === ff) this.ffDone = true })
    this.publish()
    this.nextTick = performance.now()
    this.tick()
  }

  /** Não deixa o ffmpeg encher a memória: pausa o pipe quando há ~2 s de áudio guardado. */
  private throttle(): void {
    if (!this.ff) return
    if (this.pendingBytes > FRAME_BYTES * 100) this.ff.stdout.pause()
  }

  private tick = (): void => {
    if (!this.current) return
    const now = performance.now()
    if (!this.paused) {
      while (this.nextTick <= now) {
        const frame = this.take(FRAME_BYTES)
        if (!frame) {
          if (this.ffDone) { this.finishTrack(); return }
          this.nextTick = now // sem dados (buffer vazio): recomeça o relógio
          break
        }
        this.sendFrame(frame)
        this.nextTick += 20
      }
    } else this.nextTick = now
    this.timer = setTimeout(this.tick, Math.max(1, this.nextTick - performance.now()))
  }

  private take(n: number): Buffer | null {
    if (this.pendingBytes < n) return null
    const all = Buffer.concat(this.pending)
    this.pending = [all.subarray(n)]
    this.pendingBytes = all.length - n
    if (this.pendingBytes < FRAME_BYTES * 50) this.ff?.stdout.resume()
    return all.subarray(0, n)
  }

  private sendFrame(pcm: Buffer): void {
    this.sentFrames++
    const gain = (this.volume / 100) ** 2
    const s = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2)
    const out = Buffer.alloc(pcm.length)
    const o = new Int16Array(out.buffer, out.byteOffset, out.length / 2)
    for (let i = 0; i < s.length; i++) o[i] = Math.max(-32768, Math.min(32767, s[i] * gain))
    try {
      const packet = this.encoder.encode(out, FRAME_SAMPLES)
      this.session.client.sendVoice(new Uint8Array(packet), Codec.OpusMusic)
    } catch (e) { this.ctx.log('warn', `Falha ao enviar áudio: ${(e as Error).message}`) }
  }

  private finishTrack(): void {
    try { this.session.client.sendVoice(new Uint8Array(0), Codec.OpusMusic) } catch { /* desconectado */ }
    this.endPlayback()
    void this.playNext()
  }

  private endPlayback(): void {
    clearTimeout(this.timer)
    clearInterval(this.posTimer)
    this.lyrics = undefined; this.lyricsData = undefined
    this.syncScreen()
    this.ff?.kill()
    this.yt?.kill()
    this.ff = undefined; this.yt = undefined
    this.current = undefined
    this.pending = []; this.pendingBytes = 0
    this.publish()
  }

  private publish(): void {
    this.ctx.setState({ nowPlaying: this.current, paused: this.paused, lyrics: this.lyrics, positionMs: this.current ? this.position : undefined, queue: this.queue.map(({ title, artist, durationMs }) => ({ title, artist, durationMs })) })
  }
}
