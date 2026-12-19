import { randomUUID } from 'node:crypto'
import { createReadStream, statSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import type { Resolved } from '../bots/resolve'

const TYPES: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/mp4',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac'
}

interface Part { url: string; headers?: Record<string, string> }
interface Entry { file?: string; url?: string; headers?: Record<string, string>; mux?: Part[] }

/**
 * Servidor local (só 127.0.0.1) que entrega vídeos e arquivos ao player escondido com
 * cabeçalhos CORS. Sem isso o Chromium bloqueia a captura do vídeo ("tainted").
 */
export class MediaProxy {
  private server?: Server
  private port = 0
  private entries = new Map<string, Entry>()
  /** Recebe mensagens de diagnóstico (erros do ffmpeg, pedidos do player). */
  onLog: (message: string) => void = () => undefined

  async start(): Promise<void> {
    if (this.server) return
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((ok) => this.server!.listen(0, '127.0.0.1', ok))
    this.port = (this.server.address() as { port: number }).port
  }

  async register(r: Resolved): Promise<string> {
    await this.start()
    const id = randomUUID()
    this.entries.set(id, r.isFile ? { file: r.source } : r.parts ? { mux: r.parts } : { url: r.source, headers: r.headers })
    return `http://127.0.0.1:${this.port}/s/${id}`
  }

  async dispose(): Promise<void> {
    this.entries.clear()
    await new Promise<void>((ok) => (this.server ? this.server.close(() => ok()) : ok()))
    this.server = undefined
  }

  private async handle(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges')
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Headers': 'Range' }).end(); return }
    if (req.headers.host !== `127.0.0.1:${this.port}`) { res.writeHead(403).end(); return }
    const m = /^\/s\/([0-9a-f-]{36})(?:\?t=(\d+(?:\.\d+)?))?$/.exec(req.url ?? '')
    const id = m?.[1]
    const startSec = m?.[2] ? Number(m[2]) : 0
    const entry = id ? this.entries.get(id) : undefined
    if (!entry) { res.writeHead(404).end(); return }
    try {
      this.onLog(`player pediu ${id!.slice(0, 4)} (${entry.mux ? 'ffmpeg' : entry.file ? 'arquivo' : 'link'}) range=${req.headers.range ?? '-'}`)
      if (entry.mux) this.serveMux(entry.mux, res, startSec)
      else if (entry.file) this.serveFile(entry.file, req.headers.range, res)
      else await this.serveUrl(entry, req.headers.range, req, res)
    } catch {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    }
  }

  /** Junta imagem e som (arquivos separados) com o ffmpeg, sem recodificar, e entrega como MP4 fragmentado. */
  private serveMux(parts: Part[], res: import('node:http').ServerResponse, startSec = 0): void {
    const args = ['-hide_banner', '-loglevel', 'error']
    for (const p of parts) {
      args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '4')
      if (startSec > 0) args.push('-ss', String(startSec))
      const h = Object.entries(p.headers ?? {}).map(([k, v]) => `${k}: ${v}\r\n`).join('')
      if (h) args.push('-headers', h)
      args.push('-i', p.url)
    }
    args.push('-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1')
    const ff = spawn('ffmpeg', args)
    res.writeHead(200, { 'Content-Type': 'video/mp4' })
    ff.stdout.pipe(res)
    let sent = 0
    ff.stdout.on('data', (b: Buffer) => { sent += b.length })
    ff.stderr.on('data', (b: Buffer) => this.onLog(`ffmpeg (junção): ${b.toString().trim()}`))
    ff.on('error', (e) => { this.onLog(`ffmpeg não iniciou: ${e.message}`); res.destroy() })
    ff.on('close', (code) => this.onLog(`ffmpeg (junção) terminou: código ${code}, ${sent} bytes enviados`))
    res.on('close', () => { this.onLog(`player fechou a conexão após ${sent} bytes`); ff.kill() })
  }

  private serveFile(file: string, range: string | undefined, res: import('node:http').ServerResponse): void {
    const size = statSync(file).size
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null
    if (!m) {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' })
      createReadStream(file).pipe(res)
      return
    }
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return }
    res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' })
    createReadStream(file, { start, end }).pipe(res)
  }

  private async serveUrl(entry: Entry, range: string | undefined, req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    const ac = new AbortController()
    res.on('close', () => ac.abort())
    const upstream = await fetch(entry.url!, { headers: { ...entry.headers, ...(range ? { Range: range } : {}) }, signal: ac.signal })
    const headers: Record<string, string> = { 'Accept-Ranges': 'bytes' }
    for (const h of ['content-type', 'content-length', 'content-range']) {
      const v = upstream.headers.get(h)
      if (v) headers[h] = v
    }
    res.writeHead(upstream.status, headers)
    if (!upstream.body || req.method === 'HEAD') { res.end(); return }
    Readable.fromWeb(upstream.body as never).on('error', () => res.destroy()).pipe(res)
  }
}
