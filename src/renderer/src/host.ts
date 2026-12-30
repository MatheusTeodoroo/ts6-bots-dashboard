/**
 * Roda na janela escondida. Mantém, por bot, a fonte de mídia (um <video> ou um canvas
 * alimentado com quadros do site) e uma RTCPeerConnection para cada espectador.
 */
interface HostBridge {
  onCall(cb: (id: number, method: string, args: unknown[]) => void): void
  onFrame(cb: (botId: string, jpeg: Uint8Array) => void): void
  reply(id: number, ok: boolean, value: unknown): void
  emit(name: string, payload: unknown): void
}
declare global { interface Window { host: HostBridge } }

import type { QualityProfile } from '@shared/quality'

interface Viewer { pc: RTCPeerConnection; video: RTCRtpSender; audio: RTCRtpSender; pending: RTCIceCandidateInit[]; awaitingAnswer?: boolean }
interface VideoOpts { mux?: boolean; durationMs?: number; volume?: number }
interface Session {
  video?: HTMLVideoElement
  canvas?: HTMLCanvasElement
  last?: ImageBitmap
  timer?: number
  progress?: number
  vTrack?: MediaStreamTrack
  aTrack?: MediaStreamTrack
  /** Áudio passa por um volume (WebAudio): o som sai só para o TeamSpeak, nunca pelo PC. */
  ac?: AudioContext
  gain?: GainNode
  dest?: MediaStreamAudioDestinationNode
  /** Vídeos "juntados" pelo ffmpeg não permitem pular: para avançar, pede-se o stream de novo a partir do ponto. */
  baseUrl?: string
  mux?: boolean
  offsetMs: number
  q?: QualityProfile
  /** 'detail' (sites: texto nítido) ou 'motion' (vídeo: fluidez). */
  hint?: 'detail' | 'motion'
  durationMs?: number
  viewers: Map<string, Viewer>
}

const ICE: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
const sessions = new Map<string, Session>()
const host = window.host
const gainFor = (volume: number) => (Math.max(0, Math.min(100, volume)) / 100) ** 2

function session(botId: string): Session {
  let s = sessions.get(botId)
  if (!s) { s = { viewers: new Map(), offsetMs: 0 }; sessions.set(botId, s) }
  return s
}

/** Teto de bits e o que sacrificar quando a rede aperta: sem isto o WebRTC fica no padrão baixo. */
async function tune(s: Session, sender: RTCRtpSender): Promise<void> {
  if (!s.q) return
  const p = sender.getParameters()
  if (!p.encodings?.length) return
  p.encodings[0].maxBitrate = s.q.bitrate
  p.encodings[0].maxFramerate = s.hint === 'detail' ? s.q.siteFps : s.q.fps
  p.degradationPreference = s.hint === 'detail' ? 'maintain-resolution' : 'balanced'
  await sender.setParameters(p).catch((e: Error) => host.emit('log', { message: `qualidade: ${e.message}` }))
}

/** Faz o codificador do Chromium já começar alto, em vez de subir devagar a partir de ~300 kbps. */
function boost(sdp: string, q?: QualityProfile): string {
  if (!q) return sdp
  const extra = `x-google-start-bitrate=${Math.round(q.startBitrate / 1000)};x-google-max-bitrate=${Math.round(q.bitrate / 1000)}`
  const ids = [...sdp.matchAll(/^a=rtpmap:(\d+) (?:VP8|H264)\//gm)].map((m) => m[1])
  let out = sdp
  for (const id of ids) {
    const fmtp = new RegExp(`^(a=fmtp:${id} [^\r\n]*)`, 'm')
    out = fmtp.test(out) ? out.replace(fmtp, `$1;${extra}`) : out.replace(new RegExp(`^(a=rtpmap:${id} [^\r\n]*)`, 'm'), `$1\r\na=fmtp:${id} ${extra}`)
  }
  return out
}

async function setQuality(botId: string, q: QualityProfile): Promise<void> {
  const s = session(botId)
  s.q = q
  for (const v of s.viewers.values()) await tune(s, v.video)
}

function stopElement(s: Session): void {
  if (s.video) { s.video.onended = null; s.video.onerror = null; s.video.pause(); s.video.removeAttribute('src'); s.video.load(); s.video = undefined }
}

function releaseSource(s: Session): void {
  stopElement(s)
  if (s.timer) { clearInterval(s.timer); s.timer = undefined }
  if (s.progress) { clearInterval(s.progress); s.progress = undefined }
  s.last?.close(); s.last = undefined
  s.canvas = undefined
  s.vTrack = undefined
}

/** Troca a imagem/som enviados a quem já está assistindo, sem renegociar a conexão. */
async function swapTracks(s: Session): Promise<void> {
  for (const v of s.viewers.values()) {
    await v.video.replaceTrack(s.vTrack ?? null)
    await v.audio.replaceTrack(s.aTrack ?? null)
  }
}

/** Abre `url` num <video> novo e liga imagem e (via WebAudio) som ao stream. */
async function openVideo(botId: string, s: Session, url: string): Promise<void> {
  stopElement(s)
  const el = document.createElement('video')
  el.crossOrigin = 'anonymous'
  el.playsInline = true
  el.src = url
  el.onended = () => host.emit('ended', { botId })
  el.onerror = () => host.emit('error', { botId, message: `O player não conseguiu abrir o vídeo (${el.error?.message || 'formato não suportado'})` })
  await new Promise<void>((ok, fail) => {
    el.onloadedmetadata = () => ok()
    el.addEventListener('error', () => fail(new Error(el.error?.message || 'formato de vídeo não suportado')), { once: true })
  })
  if (!s.ac) {
    s.ac = new AudioContext()
    s.gain = s.ac.createGain()
    s.dest = s.ac.createMediaStreamDestination()
    s.gain.connect(s.dest)
    s.aTrack = s.dest.stream.getAudioTracks()[0]
  }
  s.ac.createMediaElementSource(el).connect(s.gain!)
  await el.play()
  s.video = el
  s.vTrack = (el as HTMLVideoElement & { captureStream(): MediaStream }).captureStream().getVideoTracks()[0]
  s.hint = 'motion'
  s.vTrack.contentHint = 'motion'
  await swapTracks(s)
}

async function setVideo(botId: string, url: string, opts: VideoOpts = {}): Promise<{ durationMs?: number }> {
  const s = session(botId)
  releaseSource(s)
  s.baseUrl = url; s.mux = !!opts.mux; s.offsetMs = 0; s.durationMs = opts.durationMs
  await s.ac?.resume()
  await openVideo(botId, s, url)
  if (!s.gain) throw new Error('áudio não iniciou')
  s.gain.gain.value = gainFor(opts.volume ?? 50)
  const el = s.video!
  if (!s.durationMs && Number.isFinite(el.duration)) s.durationMs = el.duration * 1000
  s.progress = window.setInterval(() => {
    const v = s.video
    if (v) host.emit('progress', { botId, positionMs: Math.round(s.offsetMs + v.currentTime * 1000), durationMs: s.durationMs, paused: v.paused })
  }, 1000)
  return { durationMs: s.durationMs }
}

async function seek(botId: string, ms: number): Promise<void> {
  const s = sessions.get(botId)
  if (!s?.video || !s.baseUrl) return
  const max = s.durationMs ? Math.max(0, s.durationMs - 1000) : Infinity
  const target = Math.max(0, Math.min(ms, max))
  if (s.mux) {
    s.offsetMs = target
    await openVideo(botId, s, `${s.baseUrl}?t=${(target / 1000).toFixed(1)}`)
  } else {
    s.video.currentTime = target / 1000
  }
}

function setSite(botId: string): void {
  const s = session(botId)
  releaseSource(s)
  const canvas = document.createElement('canvas')
  canvas.width = s.q?.width ?? 1280; canvas.height = s.q?.height ?? 720
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  s.canvas = canvas
  s.vTrack = canvas.captureStream(s.q?.siteFps ?? 15).getVideoTracks()[0]
  s.hint = 'detail'
  s.vTrack.contentHint = 'detail'
  // Página parada não gera quadros novos; redesenhar mantém o vídeo fluindo.
  s.timer = window.setInterval(() => { if (s.last) ctx.drawImage(s.last, 0, 0, canvas.width, canvas.height) }, 120)
  void swapTracks(s).then(async () => { for (const v of s.viewers.values()) await tune(s, v.video) })
}

host.onFrame(async (botId, jpeg) => {
  const s = sessions.get(botId)
  if (!s?.canvas) return
  const bmp = await createImageBitmap(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }))
  s.last?.close()
  s.last = bmp
  s.canvas.getContext('2d')!.drawImage(bmp, 0, 0, s.canvas.width, s.canvas.height)
})

const only = (codecs: RTCRtpCodec[], re: RegExp) => codecs.filter((c) => re.test(c.mimeType))

async function createOffer(botId: string, viewerId: string): Promise<string> {
  const s = session(botId)
  const pc = new RTCPeerConnection(ICE)
  // O cliente do TS6 só responde a ofertas que tenham áudio, mesmo sem som para enviar.
  const aT = pc.addTransceiver(s.aTrack ?? 'audio', { direction: 'sendonly' })
  const vT = pc.addTransceiver(s.vTrack ?? 'video', { direction: 'sendonly' })
  // Menos codecs = oferta menor (o servidor limita a linha de comando a ~9 KB).
  const vCaps = RTCRtpSender.getCapabilities('video')?.codecs
  const aCaps = RTCRtpSender.getCapabilities('audio')?.codecs
  if (vCaps) vT.setCodecPreferences(only(vCaps, /^video\/(VP8|H264)$/))
  if (aCaps) aT.setCodecPreferences(only(aCaps, /^audio\/opus$/))
  pc.onicecandidate = (e) => { if (e.candidate) host.emit('candidate', { botId, viewerId, candidate: e.candidate.toJSON() }) }
  pc.onconnectionstatechange = () => host.emit('viewerState', { botId, viewerId, state: pc.connectionState })
  pc.oniceconnectionstatechange = () => {
    host.emit('viewerState', { botId, viewerId, state: `ICE ${pc.iceConnectionState}` })
    if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') void iceReport(botId, viewerId, pc, `ICE ${pc.iceConnectionState}`)
  }
  setTimeout(() => { if (pc.connectionState !== 'connected' && pc.connectionState !== 'closed') void iceReport(botId, viewerId, pc, 'após 6 s ainda sem conexão') }, 6000)
  s.viewers.set(viewerId, { pc, video: vT.sender, audio: aT.sender, pending: [] })
  await pc.setLocalDescription(await pc.createOffer())
  await tune(s, vT.sender)
  return pc.localDescription!.sdp
}

/** Relatório dos pares de candidatos ICE, para descobrir por que uma conexão não fecha. */
async function iceReport(botId: string, viewerId: string, pc: RTCPeerConnection, why: string): Promise<void> {
  try {
    const stats = await pc.getStats()
    const cands = new Map<string, RTCStats & Record<string, unknown>>()
    stats.forEach((s) => { if (s.type === 'local-candidate' || s.type === 'remote-candidate') cands.set(s.id, s as never) })
    const d = (id: unknown) => { const c = cands.get(String(id)); return c ? `${c.candidateType} ${c.protocol} ${c.address ?? c.ip}:${c.port}` : '?' }
    const lines: string[] = []
    stats.forEach((s) => {
      if (s.type !== 'candidate-pair') return
      const p = s as unknown as Record<string, unknown>
      lines.push(`${p.state}${p.nominated ? '*' : ''} ${d(p.localCandidateId)} -> ${d(p.remoteCandidateId)} req=${p.requestsSent} resp=${p.responsesReceived} recv=${p.requestsReceived}`)
    })
    host.emit('iceReport', { botId, viewerId, text: `${why}: ${lines.length ? lines.join(' | ') : 'nenhum par de candidatos'}` })
  } catch (e) { host.emit('iceReport', { botId, viewerId, text: `${why}: falha ao ler estatísticas (${(e as Error).message})` }) }
}

function viewer(botId: string, viewerId: string): Viewer {
  const v = sessions.get(botId)?.viewers.get(viewerId)
  if (!v) throw new Error('espectador desconhecido')
  return v
}

function closeViewer(botId: string, viewerId: string): void {
  const s = sessions.get(botId)
  s?.viewers.get(viewerId)?.pc.close()
  s?.viewers.delete(viewerId)
}

function closeBot(botId: string): void {
  const s = sessions.get(botId)
  if (!s) return
  for (const v of s.viewers.values()) v.pc.close()
  s.viewers.clear()
  releaseSource(s)
  void s.ac?.close()
  sessions.delete(botId)
}

const methods: Record<string, (...a: never[]) => unknown> = {
  setVideo, setSite, setQuality, createOffer, closeViewer, closeBot, seek,
  setAnswer: async (botId: string, viewerId: string, sdp: string) => {
    const v = viewer(botId, viewerId)
    const s = session(botId)
    await v.pc.setRemoteDescription({ type: 'answer', sdp: boost(sdp, s.q) })
    v.awaitingAnswer = false
    await tune(s, v.video)
    // Candidatos que chegaram antes da resposta ficaram guardados: só agora podem ser aplicados.
    for (const c of v.pending.splice(0)) await v.pc.addIceCandidate(c)
  },
  /** O cliente reiniciou a conexão (ICE) com uma oferta nova: responde com uma resposta. */
  applyOffer: async (botId: string, viewerId: string, sdp: string) => {
    const v = viewer(botId, viewerId)
    await v.pc.setRemoteDescription({ type: 'offer', sdp: boost(sdp, session(botId).q) })
    await v.pc.setLocalDescription(await v.pc.createAnswer())
    await tune(session(botId), v.video)
    for (const c of v.pending.splice(0)) await v.pc.addIceCandidate(c)
    return v.pc.localDescription!.sdp
  },
  /** Reinicia o ICE por conta própria (novos candidatos) e devolve a oferta nova. */
  restartIce: async (botId: string, viewerId: string) => {
    const v = viewer(botId, viewerId)
    v.awaitingAnswer = true
    v.pc.restartIce()
    await v.pc.setLocalDescription(await v.pc.createOffer({ iceRestart: true }))
    return v.pc.localDescription!.sdp
  },
  addCandidate: async (botId: string, viewerId: string, c: RTCIceCandidateInit) => {
    const v = viewer(botId, viewerId)
    if (v.pc.remoteDescription && !v.awaitingAnswer) await v.pc.addIceCandidate(c)
    else v.pending.push(c)
  },
  pause: (botId: string) => sessions.get(botId)?.video?.pause(),
  resume: (botId: string) => sessions.get(botId)?.video?.play(),
  volume: (botId: string, volume: number) => { const g = sessions.get(botId)?.gain; if (g) g.gain.value = gainFor(volume) }
}

host.onCall(async (id, method, args) => {
  try {
    const fn = methods[method]
    if (!fn) throw new Error(`método desconhecido: ${method}`)
    host.reply(id, true, (await (fn as (...a: unknown[]) => unknown)(...args)) ?? null)
  } catch (e) {
    host.reply(id, false, (e as Error).message)
  }
})
export {}
