/** O que cada tipo de bot mostra no cartão: rádio, letra, player e site. */
import { useEffect, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import {
  ArrowDown, ArrowLeft, ArrowUp, FastForward, FolderOpen, Globe, MonitorPlay, Music, Pause, Pencil, Play, Plus,
  Rewind, RotateCw, SkipForward, Square, Star, Trash2, X
} from 'lucide-react'
import { currentLine } from '@shared/lyrics'
import { NICK_SECONDS, nickSeconds, type Station } from '@shared/radio'
import type { BotState } from '@shared/types'
import { Confirm, Err, errText, Field, Hint, IconButton, Toggle } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'

const Panel = ({ className, children }: { className?: string; children: ReactNode }) =>
  <section className={cn('flex flex-col gap-3 rounded-lg bg-background/60 p-3', className)}>{children}</section>

/** Capa (ou um ícone), título e linha de apoio do que está tocando. */
function NowPlaying({ title, sub, cover, icon, children }: { title: string; sub?: string; cover?: string; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {cover
        ? <img src={cover} alt="" className="size-14 shrink-0 rounded-md object-cover outline-1 -outline-offset-1 outline-white/10" />
        : <span className="grid size-14 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">{icon ?? <Music className="size-5" />}</span>}
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-semibold">{title}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
      {children}
    </div>
  )
}

/** Tempo da troca de nome; só grava ao sair do campo, para não aplicar um número pela metade. */
export function NickInterval({ bot }: { bot: BotState }) {
  const [text, setText] = useState(String(nickSeconds(bot.radioNickSeconds)))
  const save = () => {
    const v = nickSeconds(Number(text))
    setText(String(v))
    if (v !== nickSeconds(bot.radioNickSeconds)) void window.api.updateBot(bot.id, { radioNickSeconds: v })
  }
  return (
    <Field className="mb-1" label={`Trocar o nome a cada (segundos, ${NICK_SECONDS.min} a ${NICK_SECONDS.max})`}>
      <Input type="number" className="w-28 tabular-nums" min={NICK_SECONDS.min} max={NICK_SECONDS.max} value={text}
        onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
    </Field>
  )
}

function StationDialog({ initial, onClose, onSave }: { initial: Station; onClose: () => void; onSave: (s: Station) => void }) {
  const [draft, setDraft] = useState(initial)
  const [msg, setMsg] = useState('')
  const save = () => {
    const station = { name: draft.name.trim(), url: draft.url.trim() }
    if (!station.name || !/^https?:\/\/\S+$/i.test(station.url)) { setMsg('Preencha o nome e um link começando com http:// ou https://'); return }
    onSave(station)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial.name ? 'Editar rádio' : 'Adicionar rádio'}</DialogTitle>
          <DialogDescription>Aceita stream direto (MP3, AAC), HLS (.m3u8) e listas (.pls, .m3u, .asx, .xspf).</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save() }}>
          <Field label="Nome"><Input autoFocus value={draft.name} placeholder="Kboing FM" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
          <Field label="Link do stream"><Input value={draft.url} placeholder="https://exemplo.com/radio/playlist.m3u8" onChange={(e) => setDraft({ ...draft, url: e.target.value })} /></Field>
          {msg && <Err>{msg}</Err>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Rádio ao vivo: lista editável de rádios salvas, busca por nome ou link do stream. */
export function RadioPanel({ bot, running, stations, onStations }: { bot: BotState; running: boolean; stations: Station[]; onStations: (s: Station[]) => void }) {
  const [input, setInput] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  /** Índice em edição; stations.length = adicionando uma nova; null = nada. */
  const [editing, setEditing] = useState<{ index: number; value: Station } | null>(null)
  const online = bot.status === 'online'
  const play = async (value: string) => {
    if (!value.trim()) return
    setBusy(true); setMsg('')
    try { await window.api.playBot(bot.id, value); setInput('') }
    catch (e) { setMsg(errText(e)) }
    finally { setBusy(false) }
  }
  const last = bot.station
  const unsaved = !!last && !stations.some((s) => s.url === last.url)
  const current = bot.nowPlaying?.title ?? last?.name ?? stations[0]?.name ?? 'Antena 1'
  const live = !!bot.nowPlaying

  return (
    <Panel>
      <NowPlaying
        cover={live ? bot.song?.cover : undefined}
        title={!live ? current : bot.song?.title ?? current}
        sub={!live ? (running ? 'Parada' : 'Toca ao ligar o bot') : bot.song ? `${bot.song.artist}${bot.song.year ? ` · ${bot.song.year}` : ''}` : 'A rádio ainda não informou a música'}>
        {live && (
          <div className="flex shrink-0">
            {bot.paused
              ? <IconButton label="Continuar" onClick={() => void window.api.resumeBot(bot.id)}><Play /></IconButton>
              : <IconButton label="Pausar" onClick={() => void window.api.pauseBot(bot.id)}><Pause /></IconButton>}
            <IconButton label="Parar" onClick={() => void window.api.clearQueue(bot.id)}><Square /></IconButton>
          </div>
        )}
      </NowPlaying>
      {live && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className={cn('size-1.5 rounded-full', bot.paused ? 'bg-warn' : 'bg-ok')} />{bot.paused ? 'Pausada' : 'No ar'} · {current}</p>}

      <ul className="flex max-h-48 flex-col gap-0.5 overflow-auto">
        {stations.map((s, i) => {
          const on = live && last?.url === s.url
          return (
            <li key={`${s.url}-${i}`} className={cn('group flex items-center rounded-md transition-colors hover:bg-accent/60', on && 'bg-primary/12')}>
              <button type="button" className="flex h-10 min-w-0 flex-1 items-center gap-2.5 px-2.5 text-left disabled:opacity-50" disabled={!online || busy} title={s.url} onClick={() => void play(s.url)}>
                <Play className={cn('size-3.5 shrink-0', on ? 'fill-primary text-primary' : 'text-muted-foreground')} />
                <span className="truncate">{s.name}</span>
              </button>
              <div className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <IconButton label="Editar" onClick={() => setEditing({ index: i, value: s })}><Pencil /></IconButton>
                <Confirm title={`Excluir "${s.name}" da lista?`} action="Excluir" onConfirm={() => onStations(stations.filter((_, k) => k !== i))}>
                  <IconButton label="Excluir" className="hover:text-destructive"><Trash2 /></IconButton>
                </Confirm>
              </div>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setEditing({ index: stations.length, value: { name: '', url: '' } })}><Plus />Adicionar rádio</Button>
        {unsaved && <Button variant="ghost" size="sm" onClick={() => setEditing({ index: stations.length, value: last })}><Star />Salvar a atual</Button>}
      </div>

      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void play(input) }}>
        <Input value={input} aria-label="Buscar rádio" placeholder="Buscar por nome ou colar link" onChange={(e) => setInput(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!online || busy || !input.trim()}>{busy ? '…' : 'Tocar'}</Button>
      </form>
      {msg && <Err>{msg}</Err>}
      {editing && (
        <StationDialog initial={editing.value} onClose={() => setEditing(null)} onSave={(station) => {
          onStations(editing.index < stations.length ? stations.map((s, i) => (i === editing.index ? station : s)) : [...stations, station])
          setEditing(null)
        }} />
      )}
    </Panel>
  )
}

/** Letra da faixa atual: 3 linhas ao vivo, janela com o texto todo, busca manual, tela e sincronia. */
export function LyricsBox({ bot }: { bot: BotState }) {
  const [full, setFull] = useState(false)
  const [query, setQuery] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const v = bot.lyrics
  const off = bot.lyricsOffsetMs ?? 0
  const lines = v?.lines ?? []
  const i = currentLine(lines, (bot.positionMs ?? 0) + off)
  const shownOff = drag ?? off
  const text = (k: number) => (k >= 0 && k < lines.length ? lines[k].text || '♪' : '')
  const search = async () => {
    if (!query.trim()) return
    setBusy(true); setMsg('')
    try { setMsg(`Letra: ${await window.api.lyricsSearch(bot.id, query)}`); setQuery('') }
    catch (e) { setMsg(errText(e)) }
    finally { setBusy(false) }
  }
  return (
    <Panel>
      <Toggle label={<span className="font-semibold">Letra na tela</span>} checked={!!bot.lyricsScreen} onChange={(lyricsScreen) => void window.api.updateBot(bot.id, { lyricsScreen })} />
      {bot.nowPlaying && v?.status === 'loading' && <Hint>Buscando a letra…</Hint>}
      {bot.nowPlaying && v?.status === 'none' && <Hint>Letra não encontrada. Busque abaixo (artista - música).</Hint>}
      {bot.nowPlaying && v?.status === 'instrumental' && <Hint>♪ Instrumental ♪</Hint>}
      {v?.status === 'ready' && (
        <>
          <div className="flex flex-col gap-1 text-center text-xs text-muted-foreground">
            <p className="min-h-4">{text(i - 1)}</p>
            <p className="text-base font-semibold text-ok">{i >= 0 ? text(i) : '…'}</p>
            <p className="min-h-4">{text(i + 1)}</p>
          </div>
          <div className="flex items-center justify-between gap-2">
            <Hint className="min-w-0 truncate">{v.artist} - {v.title}{v.synced ? '' : ' · sem sincronia (aproximada)'}</Hint>
            <Button variant="ghost" size="sm" onClick={() => setFull(true)}>Ver tudo</Button>
          </div>
        </>
      )}
      {bot.nowPlaying && <>
      <Field label={<>Sincronia <span className="tabular-nums">{shownOff > 0 ? '+' : ''}{(shownOff / 1000).toFixed(1)} s</span></>} hint="+ adianta a letra, − atrasa">
        <Slider className="py-2" aria-label="Sincronia da letra" min={-3000} max={3000} step={100} value={[shownOff]}
          onValueChange={([n]) => setDrag(n)} onValueCommit={([n]) => { void window.api.updateBot(bot.id, { lyricsOffsetMs: n }); setDrag(null) }} />
      </Field>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search() }}>
        <Input value={query} aria-label="Buscar outra letra" placeholder="Outra letra: artista - música" onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={busy || !bot.nowPlaying}>Buscar</Button>
      </form>
      </>}
      {msg && <Hint>{msg}</Hint>}
      {full && <LyricsFull bot={bot} onClose={() => setFull(false)} />}
    </Panel>
  )
}

function LyricsFull({ bot, onClose }: { bot: BotState; onClose: () => void }) {
  const lines = bot.lyrics?.lines ?? []
  const i = currentLine(lines, (bot.positionMs ?? 0) + (bot.lyricsOffsetMs ?? 0))
  useEffect(() => { document.getElementById('lyr-cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [i])
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{bot.lyrics?.artist} - {bot.lyrics?.title}</DialogTitle>
          <DialogDescription className="sr-only">Letra completa</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-auto py-2 text-center">
          {lines.map((l, k) => <p key={k} id={k === i ? 'lyr-cur' : undefined} className={cn('py-1.5 text-base', k === i ? 'text-xl font-semibold text-ok' : 'text-muted-foreground')}>{l.text || '♪'}</p>)}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const fmt = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

function Progress({ bot }: { bot: BotState }) {
  const dur = bot.nowPlaying?.durationMs
  const pos = bot.positionMs ?? 0
  const [drag, setDrag] = useState<number | null>(null)
  if (!dur) return bot.positionMs !== undefined ? <Hint className="tabular-nums">{fmt(pos)}</Hint> : null
  const shown = drag ?? pos
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
      <span>{fmt(shown)}</span>
      <Slider className="py-2" aria-label="Posição do vídeo" min={0} max={Math.floor(dur / 1000)} value={[Math.floor(shown / 1000)]}
        onValueChange={([n]) => setDrag(n * 1000)} onValueCommit={([n]) => { void window.api.seekBot(bot.id, n * 1000); setDrag(null) }} />
      <span>{fmt(dur)}</span>
    </div>
  )
}

export function Player({ bot, running, placeholder }: { bot: BotState; running: boolean; placeholder: string }) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = async (value: string) => {
    if (!value.trim()) return
    setBusy(true); setError('')
    try { await window.api.playBot(bot.id, value); setInput('') }
    catch (e) { setError(errText(e)) }
    finally { setBusy(false) }
  }
  const pick = async () => { for (const f of await window.api.pickAudio()) await add(f) }
  const video = bot.kind === 'screen'
  return (
    <Panel>
      <NowPlaying
        icon={video ? <MonitorPlay className="size-5" /> : undefined}
        title={bot.nowPlaying?.title ?? 'Nada tocando'}
        sub={bot.nowPlaying ? [bot.paused ? 'Pausado' : '', bot.nowPlaying.artist].filter(Boolean).join(' · ') : running ? 'Peça algo abaixo' : 'Ligue o bot para tocar'} />
      {video && bot.nowPlaying && <Progress bot={bot} />}
      <div className="flex items-center justify-center gap-1">
        {video && <IconButton label="Voltar 10 s" disabled={!bot.nowPlaying} onClick={() => void window.api.seekBot(bot.id, (bot.positionMs ?? 0) - 10000)}><Rewind /></IconButton>}
        <IconButton label={bot.paused ? 'Continuar' : 'Pausar'} variant="secondary" className="size-10 rounded-full" disabled={!bot.nowPlaying}
          onClick={() => void (bot.paused ? window.api.resumeBot(bot.id) : window.api.pauseBot(bot.id))}>{bot.paused ? <Play className="ml-0.5" /> : <Pause />}</IconButton>
        {video && <IconButton label="Avançar 10 s" disabled={!bot.nowPlaying} onClick={() => void window.api.seekBot(bot.id, (bot.positionMs ?? 0) + 10000)}><FastForward /></IconButton>}
        <IconButton label="Pular para o próximo" disabled={!bot.nowPlaying} onClick={() => void window.api.skipBot(bot.id)}><SkipForward /></IconButton>
        <IconButton label="Parar e limpar a fila" disabled={!bot.nowPlaying && bot.queue.length === 0} onClick={() => void window.api.clearQueue(bot.id)}><Square /></IconButton>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(input) }}>
        <Input value={input} aria-label="O que tocar" disabled={!running || busy} onChange={(e) => setInput(e.target.value)} placeholder={placeholder} />
        <Button type="submit" variant="secondary" disabled={!running || busy || !input.trim()}>{busy ? '…' : 'Tocar'}</Button>
        <IconButton label="Escolher arquivo" variant="outline" disabled={!running || busy} onClick={() => void pick()}><FolderOpen /></IconButton>
      </form>
      {error && <Err>{error}</Err>}
      {bot.queue.length > 0 && (
        <div>
          <Hint className="mb-1 tabular-nums">{bot.queue.length} na fila</Hint>
          <ol className="flex max-h-32 flex-col overflow-auto text-xs">
            {bot.queue.map((t, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-4 text-muted-foreground tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <IconButton label="Remover da fila" className="size-8" onClick={() => void window.api.removeFromQueue(bot.id, i)}><X /></IconButton>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Panel>
  )
}

export function SitePanel({ bot, running }: { bot: BotState; running: boolean }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const open = async () => {
    setBusy(true); setError('')
    try { await window.api.playBot(bot.id, url) }
    catch (e) { setError(errText(e)) }
    finally { setBusy(false) }
  }
  const act = (a: 'reload' | 'back' | 'up' | 'down') => void window.api.siteControl(bot.id, a)
  const live = !!bot.nowPlaying
  return (
    <Panel>
      <NowPlaying icon={<Globe className="size-5" />} title={live ? bot.nowPlaying!.title : 'Nenhum site aberto'} sub={live ? bot.nowPlaying!.artist : running ? 'Digite um endereço abaixo' : 'Ligue o bot para abrir um site'} />
      <div className="flex items-center justify-center gap-1">
        <IconButton label="Voltar" disabled={!live} onClick={() => act('back')}><ArrowLeft /></IconButton>
        <IconButton label="Recarregar" disabled={!live} onClick={() => act('reload')}><RotateCw /></IconButton>
        <IconButton label="Rolar para cima" disabled={!live} onClick={() => act('up')}><ArrowUp /></IconButton>
        <IconButton label="Rolar para baixo" disabled={!live} onClick={() => act('down')}><ArrowDown /></IconButton>
        <IconButton label="Parar transmissão" disabled={!live} onClick={() => void window.api.clearQueue(bot.id)}><Square /></IconButton>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void open() }}>
        <Input value={url} aria-label="Endereço do site" disabled={!running || busy} onChange={(e) => setUrl(e.target.value)} placeholder="Endereço (ex.: youtube.com)" />
        <Button type="submit" variant="secondary" disabled={!running || busy || !url.trim()}>{busy ? '…' : 'Abrir'}</Button>
      </form>
      {error && <Err>{error}</Err>}
    </Panel>
  )
}
