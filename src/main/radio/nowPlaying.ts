import http from 'node:http'
import https from 'node:https'
import type { SongInfo, Station } from '@shared/radio'
import { streamUrl } from './playlist'

const AGENT = 'ts6-bots-dashboard'
/** Streams da Antena 1 (São Paulo): o stream só diz "ANTENA 1", mas o site informa a música. */
const ANTENA1_HOSTS = /^(www\.)?antena1\.com\.br$|^antena1\.newradio\.it$|^(antenaone|hd-antena1)\.crossradio\.com\.br$/i

const https_ = (u: unknown): string | undefined => (typeof u === 'string' && u.startsWith('https://') ? u : undefined)

/** A música que a rádio diz estar tocando agora, ou null se ela não informar. */
export async function currentSong(station: Station): Promise<SongInfo | null> {
  if (ANTENA1_HOSTS.test(new URL(station.url).hostname)) return antena1()
  return fromStreamTitle(await icyTitle(await streamUrl(station.url)), station.name)
}

async function antena1(): Promise<SongInfo | null> {
  const res = await fetch('https://www.antena1.com.br/api/v1/aovivo/getCurrentSongInfo/antena_1', { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(8000) })
  if (!res.ok) return null
  const d = ((await res.json()) as { data?: Record<string, unknown> }).data
  if (!d || typeof d.song !== 'string' || typeof d.artist !== 'string') return null
  if (d.metaType && d.metaType !== 'music') return null // vinheta, propaganda…
  return {
    title: d.song, artist: d.artist,
    album: typeof d.album === 'string' ? d.album : undefined,
    year: typeof d.year === 'number' && d.year > 1900 ? d.year : undefined,
    cover: https_(d.cover)
  }
}

/** "Artista - Música" → partes. Títulos que são só o nome da emissora não contam. */
export function fromStreamTitle(raw: string | null, stationName: string): SongInfo | null {
  const text = raw?.trim()
  if (!text) return null
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const i = text.indexOf(' - ')
  const artist = i > 0 ? text.slice(0, i).trim() : ''
  const title = i > 0 ? text.slice(i + 3).trim() : text
  const station = plain(stationName)
  if (!plain(title) || plain(title) === plain(artist) || plain(title) === station) return null
  return { title, artist }
}

/** Lê o primeiro bloco de metadados ICY do stream e desconecta. */
function icyTitle(url: string, hops = 0): Promise<string | null> {
  return new Promise((done) => {
    const mod = url.startsWith('https:') ? https : http
    const finish = (v: string | null) => { clearTimeout(timer); req.destroy(); done(v) }
    const req = mod.get(url, { headers: { 'Icy-MetaData': '1', 'User-Agent': AGENT }, insecureHTTPParser: true }, (res) => {
      const next = res.headers.location
      if (next && (res.statusCode ?? 0) >= 300 && hops < 4) { clearTimeout(timer); req.destroy(); done(icyTitle(new URL(next, url).href, hops + 1)); return }
      const step = Number(res.headers['icy-metaint'])
      if (!step || step > 65536) { finish(null); return }
      let buf = Buffer.alloc(0), blocks = 0
      res.on('data', (d: Buffer) => {
        buf = Buffer.concat([buf, d])
        while (buf.length > step) {
          const len = buf[step] * 16
          if (buf.length < step + 1 + len) return
          if (len) {
            const bytes = buf.subarray(step + 1, step + 1 + len)
            let meta = bytes.toString('utf8')
            if (meta.includes('\uFFFD')) meta = bytes.toString('latin1') // muitas rádios não usam UTF-8
            finish(/StreamTitle='(.*?)';/.exec(meta)?.[1] ?? null)
            return
          }
          buf = buf.subarray(step + 1 + len)
          if (++blocks > 4) { finish(null); return }
        }
      })
    })
    // Prazo total: um stream que nunca manda o título não pode ficar aberto baixando.
    const timer = setTimeout(() => finish(null), 8000)
    req.on('error', () => finish(null))
  })
}
