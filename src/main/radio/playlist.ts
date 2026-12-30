/**
 * Muitas rádios publicam um arquivo de lista (.pls, .m3u, .asx, .xspf) em vez do stream.
 * Aqui a lista vira o primeiro link de áudio dela. HLS (.m3u8) passa direto: o ffmpeg toca.
 */
const PLAYLIST_EXT = /\.(pls|m3u|asx|xspf)$/i
const PLAYLIST_TYPE = /scpls|mpegurl|ms-asf|ms-asx|ms-wax|xspf/i
const MAX_BYTES = 64 * 1024

export function parsePlaylist(text: string): string | null {
  // HLS é uma lista de pedaços, não de emissoras.
  if (/#EXT-X-/i.test(text)) return null
  const found =
    /^\s*File\d+\s*=\s*(https?:\/\/\S+)/im.exec(text)?.[1] ?? // pls
    /<ref\s+href\s*=\s*["'](https?:\/\/[^"']+)/i.exec(text)?.[1] ?? // asx
    /<location>\s*(https?:\/\/[^<\s]+)/i.exec(text)?.[1] ?? // xspf
    /^\s*(https?:\/\/\S+)/im.exec(text)?.[1] // m3u
  return found ? found.replace(/&amp;/g, '&') : null
}

/**
 * Rádios em HLS usam pedaços .adts, .aacp etc., que o ffmpeg recusa por padrão. Liberar é seguro
 * aqui porque só protocolos de rede são permitidos. A opção só existe para HLS.
 */
export const hlsArgs = (url: string): string[] => (/\.m3u8($|\?)/i.test(url) ? ['-extension_picky', '0'] : [])

/** O link que o ffmpeg deve abrir. Em qualquer dúvida ou erro, devolve o próprio link. */
export async function streamUrl(url: string, sniff = false, depth = 0): Promise<string> {
  if (depth > 2) return url
  // Sem extensão de lista só vale consultar quando tocar direto já falhou: a consulta atrasa o início.
  const byExt = PLAYLIST_EXT.test(URL.parse(url)?.pathname ?? '')
  if (!byExt && !sniff) return url
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 8000)
  try {
    // Sem extensão de lista, só o cabeçalho decide; um stream comum é abandonado sem baixar.
    const res = await fetch(url, { headers: { 'User-Agent': 'ts6-bots-dashboard' }, signal: abort.signal })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !res.body || (!byExt && !PLAYLIST_TYPE.test(type))) return url
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of res.body) {
      chunks.push(chunk)
      size += chunk.length
      if (size > MAX_BYTES) return url
    }
    const next = parsePlaylist(Buffer.concat(chunks).toString('utf8'))
    return next && next !== url ? streamUrl(next, sniff, depth + 1) : url
  } catch {
    return url
  } finally {
    clearTimeout(timer)
    abort.abort()
  }
}
