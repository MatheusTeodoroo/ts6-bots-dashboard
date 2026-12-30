import { randomUUID } from 'node:crypto'
import { BrowserWindow } from 'electron'
import { Streams, StreamSource, type IceCandidate, type PublishedStream, type ViewerPeer } from '@honeybbq/teamspeak/stream'
import type { ConnectedUser, TrackInfo } from '@shared/types'
import { can, permForCommand } from '@shared/perms'
import { QUALITY, type Quality } from '@shared/quality'
import type { BotDriver, DriverContext } from './driver'
import { resolveSource } from './resolve'
import { Ts6Session, type ChatMessage } from './ts6Session'

interface VideoTrack extends TrackInfo { url: string; mux: boolean }

/** Uma conexão com o servidor (um canal). O bot tem a principal e, opcionalmente, uma por canal extra. */
interface Link {
  /** -1 = principal; 0.. = canal extra (cada um com identidade e apelido próprios). */
  slot: number
  channel: string
  session: Ts6Session
  streams?: Streams
  published?: PublishedStream
}

/**
 * Bot que compartilha tela no TS6: 'video' toca vídeos/arquivos/links; 'site' abre uma
 * página web numa janela invisível e transmite o que ela mostra.
 */
export class ScreenDriver implements BotDriver {
  private primary: Link
  private extras: Link[] = []
  private extraOp: Promise<void> = Promise.resolve()
  private closing = false
  private queue: VideoTrack[] = []
  private current?: TrackInfo
  private paused = false
  private win?: BrowserWindow
  private viewers = new Map<string, ViewerPeer>()
  /** Candidatos nossos à espera de o espectador ter aplicado a nossa oferta (senão o cliente os descarta). */
  private pendingOut = new Map<string, IceCandidate[]>()
  private ready = new Set<string>()
  private connected = new Set<string>()
  private retryTimers = new Map<string, NodeJS.Timeout>()
  private position = 0
  private off: Array<() => void> = []

  /** `shared`: usa a conexão que já existe (bot de música) em vez de abrir uma nova. */
  constructor(private ctx: DriverContext, private mode: 'video' | 'site', private shared?: Ts6Session) {
    this.primary = this.makeLink(-1, '')
  }

  /** Só o bot de vídeo aceita comandos no chat; o de site é controlado apenas pelo painel. */
  private makeLink(slot: number, channel: string): Link {
    const onChat = (m: ChatMessage) => { if (this.mode === 'video') void this.onChat(m) }
    const session = slot < 0
      ? (this.shared ?? new Ts6Session(this.ctx, onChat))
      : new Ts6Session(this.ctx, onChat, { key: `${this.ctx.config.id}-x${slot}`, nick: `${this.ctx.config.name} ${slot + 2}`, channel })
    return { slot, channel, session }
  }

  private async connectLink(link: Link): Promise<void> {
    if (!(link.slot < 0 && this.shared)) await link.session.connect()
    const tag = link.slot < 0 ? '' : `[${link.channel}] `
    link.streams = new Streams(link.session.client)
    if (!link.streams.supported) this.ctx.log('warn', `${tag}Este servidor não anuncia compartilhamento de tela (STREAM_P2P).`)
    link.streams.on('warning', (w) => this.ctx.log('warn', `${tag}stream: ${w.message}`))
    link.streams.on('error', (e) => this.ctx.log('warn', `${tag}stream: ${e.message}`))
  }

  private async disposeLink(link: Link): Promise<void> {
    await link.published?.stop().catch(() => undefined)
    link.published = undefined
    link.streams?.dispose(); link.streams = undefined
    if (!(link.slot < 0 && this.shared)) await link.session.disconnect()
  }

  /** As telas de letra/rádio dentro de um bot de áudio ficam em 'normal' para não disputar com o som. */
  private get quality() { return QUALITY[this.shared ? 'normal' : this.ctx.config.quality ?? 'high'] }

  onConfig(patch: { quality?: Quality }): void {
    if (patch.quality === undefined) return
    void this.host.call('setQuality', this.id, this.quality).then(async () => {
      if (this.mode !== 'site' || !this.win) return // vídeo: a resolução vale a partir do próximo
      this.sizeWindow(this.win)
      await this.host.call('setSite', this.id)
      this.win.webContents.invalidate()
    }).catch((e: Error) => this.ctx.log('warn', `Qualidade: ${e.message}`))
  }

  /** Janela maior com zoom igual: a página mantém o desenho de 720p, só que mais nítida. */
  private sizeWindow(win: BrowserWindow): void {
    const q = this.quality
    win.setContentSize(q.width, q.height)
    win.webContents.setZoomFactor(q.width / 1280)
    win.webContents.setFrameRate(q.siteFps)
  }

  private get host() { return this.ctx.media }
  private get id() { return this.ctx.config.id }

  async start(): Promise<void> {
    this.closing = false
    await this.connectLink(this.primary)
    const onEvent = <T>(name: string, fn: (p: T) => void) => {
      const h = (p: T & { botId: string }) => { if (p.botId === this.id) fn(p) }
      this.host.on(name, h)
      this.off.push(() => this.host.off(name, h))
    }
    onEvent<{ viewerId: string; candidate: RTCIceCandidateInit }>('candidate', ({ viewerId, candidate }) => this.sendCandidate(viewerId, candidate))
    onEvent<{ viewerId: string; state: string }>('viewerState', ({ viewerId, state }) => {
      this.ctx.log(state.includes('failed') ? 'warn' : 'info', `Espectador ${viewerId.slice(0, 4)}: conexão ${state}`)
      if (state === 'connected') { this.connected.add(viewerId); this.clearRetry(viewerId) }
    })
    onEvent<{ viewerId: string; text: string }>('iceReport', ({ viewerId, text }) => this.ctx.log('warn', `ICE ${viewerId.slice(0, 4)} — ${text}`))
    onEvent<{ positionMs: number }>('progress', ({ positionMs }) => { this.position = positionMs; this.ctx.setState({ positionMs }) })
    onEvent<unknown>('ended', () => void this.playNext())
    onEvent<{ message: string }>('error', ({ message }) => { this.ctx.log('error', message); void this.playNext() })
    if (!this.shared) this.ctx.setOnline()
    void this.setExtraChannels(this.ctx.config.extraChannels ?? [])
  }

  async stop(): Promise<void> {
    this.closing = true
    await this.stopSharing()
    this.off.forEach((f) => f()); this.off = []
    await Promise.all([this.primary, ...this.extras].map((l) => this.disposeLink(l)))
    this.extras = []
  }

  moveToChannel(channel: string): Promise<void> { return this.primary.session.moveToChannel(channel) }

  listUsers() {
    const users = new Map<string, ConnectedUser>()
    const selfUids: string[] = []
    for (const l of [this.primary, ...this.extras]) {
      if (!l.streams) continue // ainda não conectou
      selfUids.push(l.session.uid)
      for (const u of l.session.listUsers()) users.set(u.uid, u)
    }
    return { users: [...users.values()], selfUids }
  }

  // ---------- canais extras: a mesma transmissão em várias calls ----------
  setExtraChannels(channels: string[]): Promise<void> {
    this.extraOp = this.extraOp.then(() => this.reconcileExtras(channels)).catch((e: Error) => this.ctx.log('warn', `Canais extras: ${e.message}`))
    return this.extraOp
  }

  private async reconcileExtras(channels: string[]): Promise<void> {
    const main = this.ctx.config.channel.trim().toLowerCase()
    const want: string[] = []
    for (const c of channels.map((x) => x.trim()).filter(Boolean)) {
      if (c.toLowerCase() !== main && !want.some((w) => w.toLowerCase() === c.toLowerCase())) want.push(c)
    }
    for (const l of [...this.extras]) {
      if (want.some((w) => w.toLowerCase() === l.channel.toLowerCase())) continue
      this.extras = this.extras.filter((x) => x !== l)
      await this.disposeLink(l)
      this.ctx.log('info', `Saiu do canal extra "${l.channel}"`)
    }
    for (const w of want) {
      if (this.closing) return
      if (this.extras.some((l) => l.channel.toLowerCase() === w.toLowerCase())) continue
      let slot = 0
      while (this.extras.some((l) => l.slot === slot)) slot++
      const link = this.makeLink(slot, w)
      this.extras.push(link)
      try {
        await this.connectLink(link)
        if (this.closing) { await this.disposeLink(link); return }
        this.ctx.log('info', `Entrou no canal extra "${w}"`)
        if (this.primary.published && !this.primary.published.ended) await this.publishLink(link)
      } catch (e) {
        this.ctx.log('warn', `Não consegui entrar no canal extra "${w}": ${(e as Error).message}`)
        this.extras = this.extras.filter((x) => x !== link)
        await this.disposeLink(link).catch(() => undefined)
      }
    }
  }
  async setVolume(volume: number): Promise<void> { if (this.mode === 'video') await this.host.call('volume', this.id, volume).catch(() => undefined) }

  // ---------- controles vindos do painel ----------
  async enqueue(input: string, opts: { allowFiles?: boolean } = {}): Promise<string> {
    if (this.mode === 'site') return this.openSite(input)
    const r = await resolveSource(input, { mode: 'video', allowFiles: opts.allowFiles === true, maxHeight: this.quality.height, original: this.ctx.config.quality === 'original' })
    const url = await this.host.proxy.register(r)
    this.queue.push({ title: r.title, artist: r.artist, durationMs: r.durationMs, url, mux: !!r.parts })
    const idle = !this.current
    this.publish()
    if (idle) await this.playNext()
    return r.title
  }
  removeFromQueue(i: number): void { this.queue.splice(i, 1); this.publish() }
  clearQueue(): void { this.queue = []; void this.stopSharing() }
  skip(): void { void this.playNext() }
  pause(): void { this.paused = true; void this.host.call('pause', this.id); this.publish() }
  resume(): void { this.paused = false; void this.host.call('resume', this.id); this.publish() }
  seek(positionMs: number): void { void this.host.call('seek', this.id, positionMs).catch((e: Error) => this.ctx.log('warn', `seek: ${e.message}`)) }
  reload(): void { this.win?.webContents.reload() }
  back(): void { if (this.win?.webContents.navigationHistory.canGoBack()) this.win.webContents.navigationHistory.goBack() }
  scroll(dy: number): void {
    this.win?.webContents.sendInputEvent({ type: 'mouseWheel', x: 640, y: 360, deltaX: 0, deltaY: dy })
  }

  // ---------- comandos do chat (só vídeo) ----------
  private async onChat(m: ChatMessage): Promise<void> {
    const t = m.text.trim()
    if (!t.startsWith('!')) return
    const [cmd, ...rest] = t.slice(1).split(/\s+/)
    const arg = rest.join(' ').trim()
    const perm = permForCommand(cmd)
    if (!perm) return
    if (!can(this.ctx.settings, m.uid, perm)) {
      this.ctx.log('info', `${m.name} tentou !${cmd.toLowerCase()} sem permissão`)
      await m.reply(`Você não tem permissão para usar !${cmd.toLowerCase()}`).catch(() => undefined)
      return
    }
    try {
      switch (cmd.toLowerCase()) {
        case 'play': case 'p': case 'add': {
          if (!arg) { await m.reply('Uso: !play <link ou busca>'); return }
          const idle = !this.current
          const title = await this.enqueue(arg) // arquivos do PC só pelo painel
          await m.reply(idle ? `Transmitindo: ${title}` : `Na fila: ${title}`)
          break
        }
        case 'pause': this.pause(); break
        case 'resume': case 'unpause': this.resume(); break
        case 'skip': case 'next': this.skip(); break
        case 'stop': this.clearQueue(); break
        case 'vol': case 'volume': {
          const v = Number(arg)
          if (!Number.isFinite(v) || v < 0 || v > 100) { await m.reply('Uso: !vol 0-100'); return }
          this.ctx.config.volume = v; await this.setVolume(v); await m.reply(`Volume: ${v}`); break
        }
        case 'seek': case 'goto': {
          const ms = this.parseTime(arg)
          if (ms === null) { await m.reply('Uso: !seek 1:30 | !seek +30 | !seek -30'); return }
          this.seek(arg.startsWith('+') || arg.startsWith('-') ? this.position + ms : ms); break
        }
        case 'ff': this.seek(this.position + (Number(arg) || 10) * 1000); break
        case 'rw': this.seek(this.position - (Number(arg) || 10) * 1000); break
        case 'np': await m.reply(this.current ? `Transmitindo: ${this.current.title} (${this.fmt(this.position)}${this.current.durationMs ? ' / ' + this.fmt(this.current.durationMs) : ''})` : 'Nada sendo transmitido'); break
        case 'queue': case 'q':
          await m.reply(this.queue.length ? this.queue.map((q, i) => `${i + 1}. ${q.title}`).join('\n') : 'Fila vazia'); break
      }
    } catch (e) {
      this.ctx.log('error', `Comando "!${cmd}": ${(e as Error).message}`)
      await m.reply(`Erro: ${(e as Error).message}`).catch(() => undefined)
    }
  }

  /** "90", "1:30", "1:02:03", "+30", "-30" → milissegundos (com sinal se relativo). */
  private parseTime(arg: string): number | null {
    const sign = arg.startsWith('-') ? -1 : 1
    const parts = arg.replace(/^[+-]/, '').split(':')
    if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null
    return sign * parts.reduce((acc, p) => acc * 60 + Number(p), 0) * 1000
  }
  private fmt(ms: number): string {
    const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
  }

  // ---------- vídeo ----------
  private async playNext(): Promise<void> {
    const t = this.queue.shift()
    if (!t) { await this.stopSharing(); return }
    this.current = { title: t.title, artist: t.artist, durationMs: t.durationMs }
    this.paused = false; this.position = 0
    try {
      await this.host.call('setQuality', this.id, this.quality)
      await this.host.call('setVideo', this.id, t.url, { mux: t.mux, durationMs: t.durationMs, volume: this.ctx.config.volume })
      await this.ensurePublished()
      this.ctx.log('info', `Transmitindo: ${t.title}`)
      this.publish()
    } catch (e) {
      this.ctx.log('error', `Não consegui transmitir "${t.title}": ${(e as Error).message}`)
      await this.playNext()
    }
  }

  // ---------- site ----------
  private async openSite(input: string): Promise<string> {
    let url = input.trim()
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`
    if (!/^https?:\/\//i.test(url)) throw new Error('Só endereços http(s) são aceitos')
    new URL(url) // valida

    await this.ensureWindow()
    await this.win!.loadURL(url).catch((e: Error) => { throw new Error(`Não consegui abrir o site: ${e.message}`) })
    await this.ensurePublished()
    this.publishSite()
    this.ctx.log('info', `Transmitindo o site ${url}`)
    return url
  }

  /** Mostra uma página HTML própria do app (ex.: letras) no compartilhamento de tela. */
  async showPage(html: string): Promise<void> {
    await this.ensureWindow()
    await this.win!.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    await this.ensurePublished()
  }

  /** Roda um script na página transmitida (usado para atualizar a letra). */
  runInPage(js: string): void { void this.win?.webContents.executeJavaScript(js).catch(() => undefined) }

  private async ensureWindow(): Promise<void> {
    if (!this.win) {
      const win = new BrowserWindow({
        show: false, width: 1280, height: 720,
        webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, backgroundThrottling: false, partition: `site-${this.id}` }
      })
      win.webContents.setAudioMuted(true)
      this.sizeWindow(win)
      win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(this.quality.width / 1280))
      win.webContents.setWindowOpenHandler(({ url: u }) => { void win.loadURL(u); return { action: 'deny' } })
      win.webContents.on('paint', (_e, _dirty, image) => this.host.sendFrame(this.id, image.toJPEG(90)))
      win.webContents.on('page-title-updated', () => this.publishSite())
      win.webContents.on('did-navigate', () => this.publishSite())
      win.webContents.on('did-fail-load', (_e, code, desc, u) => { if (code !== -3) this.ctx.log('error', `Falha ao abrir ${u}: ${desc}`) })
      win.on('closed', () => { this.win = undefined })
      this.win = win
      await this.host.call('setQuality', this.id, this.quality)
      await this.host.call('setSite', this.id)
    }
  }

  private publishSite(): void {
    const wc = this.win?.webContents
    if (!wc) return
    this.current = { title: wc.getTitle() || wc.getURL(), artist: wc.getURL() }
    this.publish()
  }

  // ---------- publicação no TS6 ----------
  private async ensurePublished(): Promise<void> {
    await this.publishLink(this.primary)
    // Os canais extras não derrubam a transmissão principal se falharem.
    await Promise.all(this.extras.filter((l) => l.streams).map((l) => this.publishLink(l).catch((e: Error) => this.ctx.log('warn', `Canal extra "${l.channel}": ${e.message}`))))
  }

  private async publishLink(link: Link): Promise<void> {
    if (link.published && !link.published.ended) return
    if (!link.streams) throw new Error('sem conexão')
    const stream = await link.streams.publish({ name: this.ctx.config.name, source: StreamSource.Screen, audio: true, bitrate: this.quality.bitrate })
    link.published = stream
    this.ctx.log('info', `Compartilhamento de tela iniciado${link.slot < 0 ? ' no canal' : ` no canal extra "${link.channel}"`}`)
    stream.on('request', (req) => void this.admit(req))
    stream.on('ended', () => { if (link.published === stream) link.published = undefined })
  }

  private async admit(req: Parameters<Parameters<PublishedStream['on']>[1]>[0] & { accept(sdp: string): Promise<ViewerPeer>; deny(o?: { reason?: string }): unknown; viewer: { nickname?: string | undefined } }): Promise<void> {
    const viewerId = randomUUID()
    try {
      const sdp = await this.host.call<string>('createOffer', this.id, viewerId)
      const peer = await req.accept(sdp)
      this.viewers.set(viewerId, peer)
      peer.on('answer', (a) => {
        this.ctx.log('info', `Espectador ${viewerId.slice(0, 4)}: resposta recebida`)
        void this.host.call('setAnswer', this.id, viewerId, a)
          .then(() => this.release(viewerId))
          .catch((e: Error) => this.ctx.log('warn', `setAnswer: ${e.message}`))
      })
      peer.on('offer', (o) => {
        // O cliente reiniciou a conexão (ICE) com uma oferta nova: responde, e só depois manda os candidatos.
        this.ready.delete(viewerId); this.seenCands.delete(viewerId)
        this.ctx.log('info', `Espectador ${viewerId.slice(0, 4)} reiniciou a conexão: respondendo`)
        void this.host.call<string>('applyOffer', this.id, viewerId, o)
          .then((answer) => peer.sendSignal('answer', { answer }))
          .then(() => this.release(viewerId))
          .catch((e: Error) => this.ctx.log('warn', `Não consegui responder à oferta: ${e.message}`))
      })
      peer.on('signal', (sg) => {
        if (sg.cmd === 'reconnect') { void this.renegotiate(viewerId, peer); return }
        this.ctx.log('warn', `Sinal desconhecido do espectador ${viewerId.slice(0, 4)}: ${sg.cmd} ${sg.json.slice(0, 400)}`)
      })
      peer.on('candidate', (c) => {
        this.ctx.log('info', `Candidato do espectador ${viewerId.slice(0, 4)}: ${c.candidate}`)
        void this.host.call('addCandidate', this.id, viewerId, c).catch((e: Error) => this.ctx.log('warn', `addCandidate: ${e.message}`))
      })
      this.scheduleRetry(viewerId, peer, 1)
      peer.on('closed', () => { this.clearRetry(viewerId); this.connected.delete(viewerId); this.viewers.delete(viewerId); this.ready.delete(viewerId); this.pendingOut.delete(viewerId); void this.host.call('closeViewer', this.id, viewerId).catch(() => undefined) })
      this.ctx.log('info', `${req.viewer.nickname ?? 'Alguém'} começou a assistir`)
    } catch (e) {
      this.ctx.log('warn', `Não consegui admitir espectador: ${(e as Error).message}`)
      void this.host.call('closeViewer', this.id, viewerId).catch(() => undefined)
    }
  }

  /** O cliente desistiu e pediu para reconectar: conexão nova do zero, com oferta nova. */
  private lastRenegotiation = new Map<string, number>()
  private async renegotiate(viewerId: string, peer: ViewerPeer): Promise<void> {
    if (Date.now() - (this.lastRenegotiation.get(viewerId) ?? 0) < 3000 || !this.viewers.has(viewerId)) return
    this.lastRenegotiation.set(viewerId, Date.now())
    this.ctx.log('info', `Espectador ${viewerId.slice(0, 4)} pediu para reconectar: criando conexão nova`)
    this.clearRetry(viewerId)
    this.ready.delete(viewerId); this.seenCands.delete(viewerId); this.pendingOut.delete(viewerId); this.connected.delete(viewerId)
    try {
      await this.host.call('closeViewer', this.id, viewerId)
      const offer = await this.host.call<string>('createOffer', this.id, viewerId)
      await peer.sendOffer(offer)
      this.scheduleRetry(viewerId, peer, 1)
    } catch (e) { this.ctx.log('warn', `Reconexão: ${(e as Error).message}`) }
  }

  /**
   * Os candidatos só seguem depois de o espectador ter respondido à oferta: se chegam antes,
   * o cliente do TeamSpeak os descarta e a conexão só fecha depois de várias tentativas.
   */
  /**
   * Se a conexão não fecha em ~4 s, o app mesmo reinicia o ICE (oferta nova) em vez de esperar
   * o cliente desistir sozinho, o que levava ~20 s por tentativa.
   */
  private scheduleRetry(viewerId: string, peer: ViewerPeer, attempt: number): void {
    this.clearRetry(viewerId)
    this.retryTimers.set(viewerId, setTimeout(() => {
      if (this.connected.has(viewerId) || !this.viewers.has(viewerId) || attempt > 3) return
      this.ready.delete(viewerId); this.seenCands.delete(viewerId)
      this.ctx.log('info', `Espectador ${viewerId.slice(0, 4)}: sem conexão após 4 s, reiniciando (${attempt}/3)`)
      void this.host.call<string>('restartIce', this.id, viewerId)
        .then((offer) => peer.sendOffer(offer))
        .catch((e: Error) => this.ctx.log('warn', `Reinício do ICE: ${e.message}`))
      this.scheduleRetry(viewerId, peer, attempt + 1)
    }, 4000))
  }
  private clearRetry(viewerId: string): void {
    const t = this.retryTimers.get(viewerId)
    if (t) { clearTimeout(t); this.retryTimers.delete(viewerId) }
  }

  /** Só alguns candidatos úteis: cada um é um comando ao servidor, e rajadas atrasam (ou derrubam) a negociação. */
  private seenCands = new Map<string, Set<string>>()
  private sendCandidate(viewerId: string, c: RTCIceCandidateInit): void {
    const line = c.candidate ?? ''
    if (/ tcp /i.test(line)) return // TCP quase nunca conecta
    const m = / (\S+) (\d+) typ (\w+)/.exec(line)
    if (m) {
      const [, addr, , typ] = m
      const v6 = addr.includes(':')
      const seen = this.seenCands.get(viewerId) ?? new Set<string>()
      this.seenCands.set(viewerId, seen)
      const kind = `${v6 ? 'v6' : 'v4'}-${typ}`
      if (v6 && typ === 'host' && [...seen].some((k) => k.startsWith('v6-host'))) return // um IPv6 basta
      if (seen.has(kind + ':' + addr + m[2])) return
      seen.add(kind); seen.add(kind + ':' + addr + m[2])
    }
    this.ctx.log('info', `Candidato local para ${viewerId.slice(0, 4)}: ${line}`)
    const cand: IceCandidate = { candidate: c.candidate ?? '', sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null }
    const peer = this.viewers.get(viewerId)
    if (peer && this.ready.has(viewerId)) this.deliver(peer, cand)
    else this.pendingOut.set(viewerId, [...(this.pendingOut.get(viewerId) ?? []), cand])
  }

  private release(viewerId: string): void {
    this.ready.add(viewerId)
    const peer = this.viewers.get(viewerId)
    if (!peer) return
    for (const c of this.pendingOut.get(viewerId) ?? []) this.deliver(peer, c)
    this.pendingOut.delete(viewerId)
  }

  private deliver(peer: ViewerPeer, c: IceCandidate): void {
    void peer.sendCandidate(c).catch((e: Error) => this.ctx.log('warn', `Falha ao enviar candidato: ${e.message}`))
  }

  private async stopSharing(): Promise<void> {
    this.current = undefined; this.paused = false
    this.win?.destroy(); this.win = undefined
    await Promise.all([this.primary, ...this.extras].map(async (l) => { const p = l.published; l.published = undefined; await p?.stop().catch(() => undefined) }))
    this.viewers.clear(); this.pendingOut.clear(); this.ready.clear(); this.connected.clear(); this.seenCands.clear(); this.retryTimers.forEach(clearTimeout); this.retryTimers.clear(); this.position = 0
    await this.host.call('closeBot', this.id).catch(() => undefined)
    this.publish()
  }

  private publish(): void {
    this.ctx.setState({
      nowPlaying: this.current, paused: this.paused,
      queue: this.queue.map(({ title, artist, durationMs }) => ({ title, artist, durationMs }))
    })
  }
}
