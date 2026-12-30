import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'

const run = promisify(execFile)

export interface Resolved {
  title: string
  artist?: string
  durationMs?: number
  /** URL direta de mídia ou caminho de arquivo. */
  source: string
  /** Cabeçalhos que o servidor de mídia exige (YouTube etc.). */
  headers?: Record<string, string>
  /** Quando imagem e som vêm em arquivos separados (YouTube acima de 360p): precisam ser juntados. */
  parts?: Array<{ url: string; headers?: Record<string, string> }>
  isFile: boolean
  /** Página original (YouTube etc.): permite deixar o yt-dlp baixar, que sabe lidar com as travas do site. */
  pageUrl?: string
}

export interface ResolveOptions {
  /** 'audio' escolhe só o áudio; 'video' escolhe um formato com imagem e som juntos (até 720p). */
  mode: 'audio' | 'video'
  /** Arquivos locais só podem ser pedidos pelo painel, nunca pelo chat do TeamSpeak. */
  allowFiles: boolean
  /** Altura máxima do vídeo (padrão 720). */
  maxHeight?: number
  /** Pega a melhor versão do vídeo, mesmo fora do H.264 (acima de 1080p o YouTube só tem VP9/AV1). */
  original?: boolean
}

/** Transforma o que o usuário digitou (link, busca ou arquivo) em algo que dá para tocar. */
export async function resolveSource(rawInput: string, { mode, allowFiles, maxHeight = 720, original = false }: ResolveOptions): Promise<Resolved> {
  const input = rawInput.trim()
  if (!input) throw new Error('Informe um link, uma busca ou um arquivo')

  if (existsSync(input)) {
    if (!allowFiles) throw new Error('Arquivos do PC só podem ser tocados pelo painel')
    return { title: input.split(/[\\/]/).pop() ?? input, source: input, isFile: true }
  }
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(input)
  if (isUrl && !/^https?:\/\//i.test(input)) throw new Error('Só links http(s) são aceitos')

  // H.264 + AAC separados (720p) e, se não houver, o melhor formato que já venha junto.
  // No modo original, VP9 vem antes do AV1 por ser mais leve de decodificar.
  const video = original
    ? `bv*[height<=${maxHeight}][vcodec^=vp]+ba[ext=m4a]/bv*[height<=${maxHeight}]+ba[ext=m4a]`
    : `bv*[height<=${maxHeight}][vcodec^=avc1]+ba[ext=m4a]`
  const format = mode === 'audio' ? 'bestaudio/best' : `${video}/best[height<=${maxHeight}]/best`
  try {
    const { stdout } = await run('yt-dlp', ['--js-runtimes', 'node', '-J', '--no-playlist', '-f', format, isUrl ? input : `ytsearch1:${input}`],
      { maxBuffer: 64 * 1024 * 1024, timeout: 45_000 })
    const info = JSON.parse(stdout)
    const item = info.entries ? info.entries[0] : info
    const reqs = (item?.requested_formats ?? []) as Array<{ url: string; http_headers?: Record<string, string> }>
    if (!item?.url && reqs.length < 2) throw new Error('Nenhuma mídia encontrada')
    return {
      parts: reqs.length >= 2 ? reqs.map((f) => ({ url: f.url, headers: f.http_headers })) : undefined,
      title: item.title ?? input, artist: item.uploader,
      durationMs: item.duration ? item.duration * 1000 : undefined,
      source: item.url ?? reqs[0].url, headers: item.http_headers, isFile: false,
      pageUrl: item.webpage_url ?? (isUrl ? input : undefined)
    }
  } catch (e) {
    // Link direto para um arquivo de mídia: o yt-dlp pode não entender, mas o player entende.
    if (isUrl) return { title: input, source: input, isFile: false }
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('yt-dlp não está instalado ou não está no PATH')
    throw new Error((e as Error).message.startsWith('Nenhuma') ? (e as Error).message : 'Não consegui resolver essa busca')
  }
}
