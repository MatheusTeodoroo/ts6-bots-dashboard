import { app } from 'electron'
import type { LyricLine } from '@shared/types'

/** Letra pronta para uso: sempre com tempo em cada linha (estimado, quando não há sincronia). */
export interface Lyrics {
  id: number
  title: string
  artist: string
  instrumental: boolean
  synced: boolean
  lines: LyricLine[]
}

interface Rec {
  id: number
  trackName: string
  artistName: string
  duration: number
  instrumental: boolean
  plainLyrics: string | null
  syncedLyrics: string | null
}

const BASE = 'https://lrclib.net'
const cache = new Map<string, Lyrics | null>()

/** A LRCLIB pede que o cliente se identifique com nome, versão e página do projeto. */
const userAgent = () => `ts6-bots-dashboard/${app.getVersion()} (https://github.com/MatheusTeodoroo/ts6-bots-dashboard)`

async function api<T>(path: string, params: Dict): Promise<T | null> {
  const url = `${BASE}${path}?${new URLSearchParams(params)}`
  const res = await fetch(url, { headers: { 'User-Agent': userAgent() }, signal: AbortSignal.timeout(10_000) })
  if (res.status === 404) return null
  if (res.status === 429 || res.status === 503) throw new Error(`A LRCLIB pediu para esperar ${res.headers.get('retry-after') ?? 'alguns'} s`)
  if (!res.ok) throw new Error(`LRCLIB respondeu ${res.status}`)
  return (await res.json()) as T
}
type Dict = { [k: string]: string }

/** Tira o "lixo" de títulos de YouTube: (Official Video), [Lyrics], "| canal", feat., etc. */
export function cleanTitle(s: string): string {
  return s
    .replace(/\.(mp3|m4a|flac|wav|ogg|opus|webm|mp4|mkv)$/i, '')
    .replace(/[\(\[][^\)\]]*(official|video|vídeo|lyrics?|letra|legendado|tradu[çc][ãa]o|audio|áudio|clipe|visuali[sz]er|remaster|hd|4k|mv|ao vivo|live)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*[|｜].*$/, '')
    .replace(/\s+(?:ft\.?|feat\.?|featuring)\s.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const cleanArtist = (s: string) => s.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*(official|oficial)\b.*$/i, '').trim()

/** "Artista - Música" → partes; sem " - ", usa o uploader como artista. */
export function splitTrack(title: string, uploader?: string): { artist?: string; song: string } {
  const t = cleanTitle(title)
  const i = t.indexOf(' - ')
  if (i > 0) return { artist: cleanArtist(t.slice(0, i)), song: cleanTitle(t.slice(i + 3)) }
  return { artist: uploader ? cleanArtist(uploader) : undefined, song: t }
}

/** Converte o formato LRC ("[01:23.45] texto") em linhas com tempo em ms. */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = []
  for (const raw of lrc.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    if (!tags.length) continue // [ar:..], [ti:..] e linhas sem tempo
    const text = raw.replace(/\[[^\]]*\]/g, '').trim()
    for (const m of tags) out.push({ t: Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000), text })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** Letra simples: espalha as linhas pela duração da música (aproximado). */
function spread(plain: string, durationMs: number): LyricLine[] {
  const texts = plain.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const span = durationMs > 0 ? durationMs : texts.length * 4000
  return texts.map((text, i) => ({ t: Math.round((i / texts.length) * span * 0.95), text }))
}

function toLyrics(r: Rec, durationMs: number): Lyrics | null {
  if (r.instrumental) return { id: r.id, title: r.trackName, artist: r.artistName, instrumental: true, synced: false, lines: [] }
  if (r.syncedLyrics) {
    const lines = parseLrc(r.syncedLyrics)
    if (lines.length) return { id: r.id, title: r.trackName, artist: r.artistName, instrumental: false, synced: true, lines }
  }
  if (r.plainLyrics?.trim()) {
    return { id: r.id, title: r.trackName, artist: r.artistName, instrumental: false, synced: false, lines: spread(r.plainLyrics, durationMs || r.duration * 1000) }
  }
  return null
}

/** Escolhe o melhor resultado: com sincronia primeiro, depois o de duração mais parecida. */
function pick(list: Rec[], durationMs: number): Rec | undefined {
  const sec = durationMs / 1000
  const score = (r: Rec) => (r.syncedLyrics ? 0 : r.plainLyrics ? 1000 : 5000) + (sec > 0 ? Math.abs(r.duration - sec) : 0)
  return [...list].filter((r) => r.instrumental || r.syncedLyrics || r.plainLyrics).sort((a, b) => score(a) - score(b))[0]
}

/**
 * Procura a letra de uma faixa a partir do título do YouTube (ou arquivo).
 * `null` = não encontrada. Erros de rede/limite sobem como exceção.
 */
export async function findLyrics(title: string, uploader: string | undefined, durationMs: number): Promise<Lyrics | null> {
  const { artist, song } = splitTrack(title, uploader)
  const key = `a|${artist ?? ''}|${song}|${Math.round(durationMs / 1000)}`.toLowerCase()
  if (cache.has(key)) return cache.get(key) ?? null

  let rec: Rec | undefined
  if (artist && durationMs > 0) {
    const exact = await api<Rec>('/api/get', { artist_name: artist, track_name: song, duration: String(Math.round(durationMs / 1000)) }).catch(() => null)
    if (exact && (exact.instrumental || exact.syncedLyrics || exact.plainLyrics)) rec = exact
  }
  if (!rec) {
    const list = (await api<Rec[]>('/api/search', { q: artist ? `${artist} ${song}` : song })) ?? []
    rec = pick(list, durationMs)
    // Título "Música - Artista" invertido, ou uploader errado: tenta só o nome da música.
    if (!rec && artist) rec = pick((await api<Rec[]>('/api/search', { q: song })) ?? [], durationMs)
  }
  const out = rec ? toLyrics(rec, durationMs) : null
  remember(key, out)
  return out
}

/** Busca manual ("artista - música" ou só o nome). */
export async function searchLyrics(query: string, durationMs: number): Promise<Lyrics | null> {
  const q = query.replace(/\s+-\s+/, ' ').trim()
  if (!q) return null
  const key = `m|${q}|${Math.round(durationMs / 1000)}`.toLowerCase()
  if (cache.has(key)) return cache.get(key) ?? null
  const rec = pick((await api<Rec[]>('/api/search', { q })) ?? [], durationMs)
  const out = rec ? toLyrics(rec, durationMs) : null
  remember(key, out)
  return out
}

function remember(key: string, v: Lyrics | null): void {
  cache.set(key, v)
  if (cache.size > 200) cache.delete(cache.keys().next().value as string)
}
