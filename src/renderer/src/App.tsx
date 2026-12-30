import { useEffect, useState } from 'react'
import { ServerTab } from './Admin'
import { DEFAULT_STATIONS, NICK_SECONDS, nickSeconds, type Station } from '@shared/radio'
import { QUALITY_LABEL, type Quality } from '@shared/quality'
import { COMMANDS } from '@shared/commands'
import { currentLine } from '@shared/lyrics'
import { ALL_PERMS, KIND_LABEL, PERM_LABEL, type AppSettings, type BotKind, type BotState, type ConnectedUser, type LogLine, type Perm } from '@shared/types'

const STATUS_LABEL = { stopped: 'Parado', connecting: 'Conectando…', online: 'Online', error: 'Erro' } as const

export function App() {
  const [bots, setBots] = useState<BotState[]>([])
  const [logs, setLogs] = useState<LogLine[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [view, setView] = useState<'bots' | 'server'>('bots')
  const [dialog, setDialog] = useState<'new' | 'settings' | 'users' | 'help' | null>(null)

  useEffect(() => {
    void window.api.listBots().then(setBots)
    void window.api.getLogs().then(setLogs)
    void window.api.getSettings().then(setSettings)
    const off1 = window.api.onBots(setBots)
    const off2 = window.api.onLog((l) => setLogs((p) => [...p.slice(-299), l]))
    return () => { off1(); off2() }
  }, [])

  const online = bots.filter((b) => b.status === 'online').length
  const noServer = settings !== null && !settings.serverHost

  return (
    <div className="app">
      <header>
        <div>
          <h1>TS6 Bots</h1>
          <div className="tabs">
            <button className={view === 'bots' ? 'on' : ''} onClick={() => setView('bots')}>Bots</button>
            <button className={view === 'server' ? 'on' : ''} onClick={() => setView('server')}>Servidor</button>
          </div>
          <span className="sub">{online} de {bots.length} online · {settings?.serverHost ? `${settings.serverHost}:${settings.serverPort}` : 'servidor não configurado'}</span>
        </div>
        <div className="row">
          <button onClick={() => setDialog('help')}>Comandos</button>
          <button onClick={() => setDialog('users')}>Usuários</button>
          <button onClick={() => setDialog('settings')}>Servidor</button>
          <button className="primary" onClick={() => setDialog('new')}>+ Novo bot</button>
        </div>
      </header>

      {noServer && <div className="notice">Configure o endereço do seu servidor TS6 em “Servidor” para poder ligar os bots.</div>}

      <main>
        {view === 'server' ? <ServerTab bots={bots} /> : <>
        {bots.length === 0 && <p className="empty">Nenhum bot ainda. Crie o primeiro em “+ Novo bot”.</p>}
        <div className="grid">{bots.map((b) => <BotCard key={b.id} bot={b} stations={settings?.stations ?? DEFAULT_STATIONS}
          onStations={(stations) => { if (!settings) return; const s = { ...settings, stations }; setSettings(s); void window.api.saveSettings(s) }} />)}</div>
        </>}
      </main>

      <Logs logs={logs} bots={bots} />
      {dialog === 'new' && <NewBot hasAdmin={bots.some((b) => b.kind === 'admin')} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <Commands onClose={() => setDialog(null)} />}
      {dialog === 'users' && settings && (
        <Users settings={settings} onClose={() => setDialog(null)} onSave={(s) => { setSettings(s); void window.api.saveSettings(s) }} />
      )}
      {dialog === 'settings' && settings && (
        <Settings value={settings} onClose={() => setDialog(null)} onSave={(s) => { setSettings(s); void window.api.saveSettings(s) }} />
      )}
    </div>
  )
}

function BotCard({ bot, stations, onStations }: { bot: BotState; stations: Station[]; onStations: (s: Station[]) => void }) {
  const running = bot.status === 'online' || bot.status === 'connecting'
  const [channel, setChannel] = useState(bot.channel)
  const [extra, setExtra] = useState((bot.extraChannels ?? []).join(', '))
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <strong>{bot.name}</strong>
          <div className="sub">{KIND_LABEL[bot.kind]}</div>
        </div>
        <span className={`pill ${bot.status}`}>{STATUS_LABEL[bot.status]}</span>
      </div>
      {bot.error && <p className="err">{bot.error}</p>}
      <label>Canal
        <input value={channel} onChange={(e) => setChannel(e.target.value)}
          onBlur={() => channel !== bot.channel && void window.api.updateBot(bot.id, { channel })} />
      </label>
      {(bot.kind === 'screen' || bot.kind === 'site') && (
        <label>Também transmitir em (outros canais, separados por vírgula)
          <input value={extra} placeholder="ex.: Sala 2, Sala 3" onChange={(e) => setExtra(e.target.value)}
            onBlur={() => {
              const list = extra.split(',').map((x) => x.trim()).filter(Boolean)
              if (list.join('\n') !== (bot.extraChannels ?? []).join('\n')) void window.api.updateBot(bot.id, { extraChannels: list })
            }} />
        </label>
      )}
      {(bot.kind === 'screen' || bot.kind === 'site') && (
        <label>Qualidade da transmissão
          <select value={bot.quality ?? 'high'} onChange={(e) => void window.api.updateBot(bot.id, { quality: e.target.value as Quality })}>
            {(Object.keys(QUALITY_LABEL) as Quality[]).filter((q) => q !== 'original' || bot.kind === 'screen').map((q) => <option key={q} value={q}>{QUALITY_LABEL[q]}</option>)}
          </select>
        </label>
      )}
      {(bot.kind === 'media' || bot.kind === 'screen' || bot.kind === 'radio') && (
        <label>Volume · {bot.volume}
          <input type="range" min={0} max={100} value={bot.volume}
            onChange={(e) => void window.api.updateBot(bot.id, { volume: Number(e.target.value) })} />
        </label>
      )}
      {bot.kind === 'media' && <LyricsBox bot={bot} />}
      {bot.kind === 'admin'
        ? <p className="sub">Use a aba <strong>Servidor</strong> para administrar canais, cargos e pessoas.</p>
        : bot.kind === 'radio'
        ? <RadioPanel bot={bot} running={running} stations={stations} onStations={onStations} />
        : bot.kind === 'site'
        ? <SitePanel bot={bot} running={running} />
        : <Player bot={bot} running={running} placeholder={bot.kind === 'screen' ? 'Link de vídeo/YouTube ou nome' : 'Link do YouTube ou nome da música'} />}
      <div className="row end">
        <button className="danger" onClick={() => confirm(`Remover "${bot.name}"?`) && void window.api.removeBot(bot.id)}>Remover</button>
        {running
          ? <button onClick={() => void window.api.stopBot(bot.id)}>Desligar</button>
          : <button className="primary" onClick={() => void window.api.startBot(bot.id)}>Ligar</button>}
      </div>
    </section>
  )
}

/** Tempo da troca de nome; só grava ao sair do campo, para não aplicar um número pela metade. */
function NickInterval({ bot }: { bot: BotState }) {
  const [text, setText] = useState(String(nickSeconds(bot.radioNickSeconds)))
  const save = () => {
    const v = nickSeconds(Number(text))
    setText(String(v))
    if (v !== nickSeconds(bot.radioNickSeconds)) void window.api.updateBot(bot.id, { radioNickSeconds: v })
  }
  return (
    <label>Trocar o nome a cada (segundos, {NICK_SECONDS.min} a {NICK_SECONDS.max})
      <input type="number" min={NICK_SECONDS.min} max={NICK_SECONDS.max} value={text} onChange={(e) => setText(e.target.value)}
        onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
    </label>
  )
}

/** Rádio ao vivo: lista editável de rádios salvas, busca por nome ou link do stream. */
function RadioPanel({ bot, running, stations, onStations }: { bot: BotState; running: boolean; stations: Station[]; onStations: (s: Station[]) => void }) {
  const [input, setInput] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  /** Índice em edição; stations.length = adicionando uma nova; null = nada. */
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState<Station>({ name: '', url: '' })
  const online = bot.status === 'online'
  const play = async (value: string) => {
    if (!value.trim()) return
    setBusy(true); setMsg('')
    try { await window.api.playBot(bot.id, value); setInput('') }
    catch (e) { setMsg((e as Error).message.replace(/^Error invoking remote method '.*?': Error: /, '')) }
    finally { setBusy(false) }
  }
  const open = (index: number, value: Station) => { setEditing(index); setDraft(value); setMsg('') }
  const save = () => {
    const station = { name: draft.name.trim(), url: draft.url.trim() }
    if (editing === null) return
    if (!station.name || !/^https?:\/\//i.test(station.url)) { setMsg('Preencha o nome e um link começando com http:// ou https://'); return }
    onStations(editing < stations.length ? stations.map((s, i) => (i === editing ? station : s)) : [...stations, station])
    setEditing(null); setMsg('')
  }
  const last = bot.station
  const unsaved = !!last && !stations.some((s) => s.url === last.url)
  const current = bot.nowPlaying?.title ?? last?.name ?? stations[0]?.name ?? 'Antena 1'
  const form = (
    <div className="row">
      <input autoFocus style={{ width: 110 }} value={draft.name} placeholder="Nome" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      <input style={{ flex: 1, minWidth: 0 }} value={draft.url} placeholder="https://link-do-stream" onChange={(e) => setDraft({ ...draft, url: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && save()} />
      <button className="primary" onClick={save}>OK</button>
      <button onClick={() => setEditing(null)}>✕</button>
    </div>
  )
  return (
    <div className="lyrics">
      <div>
        <strong>{bot.nowPlaying ? (bot.paused ? 'Pausada' : 'No ar') : 'Ao ligar, toca'}</strong>
        <div className="sub">{running && !bot.nowPlaying ? 'Parada' : current}</div>
      </div>
      {bot.nowPlaying && (
        <div className="song">
          {bot.song?.cover && <img src={bot.song.cover} alt="" />}
          {bot.song
            ? <div><strong>{bot.song.title}</strong><div className="sub">{bot.song.artist}{bot.song.year ? ` · ${bot.song.year}` : ''}</div></div>
            : <div className="sub">♪ A rádio ainda não informou a música</div>}
        </div>
      )}
      <label className="check"><input type="checkbox" checked={bot.radioNickSong !== false} onChange={(e) => void window.api.updateBot(bot.id, { radioNickSong: e.target.checked })} />Alternar o nome do bot com a música</label>
      {bot.radioNickSong !== false && <NickInterval bot={bot} />}
      <label className="check"><input type="checkbox" checked={!!bot.radioAnnounce} onChange={(e) => void window.api.updateBot(bot.id, { radioAnnounce: e.target.checked })} />Avisar a música no chat do canal</label>
      <label className="check"><input type="checkbox" checked={!!bot.radioScreen} onChange={(e) => void window.api.updateBot(bot.id, { radioScreen: e.target.checked })} />Compartilhar a tela da rádio</label>
      {bot.nowPlaying && (
        <div className="row">
          {bot.paused
            ? <button onClick={() => void window.api.resumeBot(bot.id)}>Continuar</button>
            : <button onClick={() => void window.api.pauseBot(bot.id)}>Pausar</button>}
          <button onClick={() => void window.api.clearQueue(bot.id)}>Parar</button>
        </div>
      )}
      <div className="stations">
        {stations.map((s, i) => editing === i ? <div key={i}>{form}</div> : (
          <div key={i} className="station">
            <button className={`play${last?.url === s.url && bot.nowPlaying ? ' on' : ''}`} disabled={!online || busy} title={s.url} onClick={() => void play(s.url)}>▶ {s.name}</button>
            <button title="Editar" onClick={() => open(i, s)}>✎</button>
            <button title="Excluir" onClick={() => confirm(`Excluir "${s.name}" da lista?`) && onStations(stations.filter((_, k) => k !== i))}>🗑</button>
          </div>
        ))}
        {editing === stations.length ? form : (
          <div className="row">
            <button onClick={() => open(stations.length, { name: '', url: '' })}>+ Adicionar rádio</button>
            {unsaved && <button onClick={() => open(stations.length, last)}>★ Salvar a atual</button>}
          </div>
        )}
      </div>
      <div className="row">
        <input style={{ flex: 1 }} value={input} placeholder="Buscar outra: nome ou link" onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void play(input)} />
        <button disabled={!online || busy || !input.trim()} onClick={() => void play(input)}>Tocar</button>
      </div>
      {msg && <p className="err">{msg}</p>}
    </div>
  )
}

/** Letra da faixa atual: 3 linhas ao vivo, janela com o texto todo, busca manual, tela e sincronia. */
function LyricsBox({ bot }: { bot: BotState }) {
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
  const commit = () => { if (drag !== null) void window.api.updateBot(bot.id, { lyricsOffsetMs: drag }); setDrag(null) }
  const search = async () => {
    if (!query.trim()) return
    setBusy(true); setMsg('')
    try { setMsg(`Letra: ${await window.api.lyricsSearch(bot.id, query)}`); setQuery('') }
    catch (e) { setMsg((e as Error).message.replace(/^Error invoking remote method '.*?': Error: /, '')) }
    finally { setBusy(false) }
  }
  return (
    <div className="lyrics">
      <div className="row between">
        <strong>Letra</strong>
        <label className="check"><input type="checkbox" checked={!!bot.lyricsScreen} onChange={(e) => void window.api.updateBot(bot.id, { lyricsScreen: e.target.checked })} />Mostrar na tela</label>
      </div>
      {bot.nowPlaying && v?.status === 'loading' && <div className="sub">Buscando a letra…</div>}
      {bot.nowPlaying && v?.status === 'none' && <div className="sub">Letra não encontrada. Busque abaixo (artista - música).</div>}
      {bot.nowPlaying && v?.status === 'instrumental' && <div className="sub">♪ Instrumental ♪</div>}
      {v?.status === 'ready' && (
        <>
          <div className="lyr-live">
            <div className="lyr-line">{text(i - 1)}</div>
            <div className="lyr-line cur">{i >= 0 ? text(i) : '…'}</div>
            <div className="lyr-line">{text(i + 1)}</div>
          </div>
          <div className="row between">
            <span className="sub">{v.artist} - {v.title}{v.synced ? '' : ' · sem sincronia (aproximada)'}</span>
            <button onClick={() => setFull(true)}>Letra completa</button>
          </div>
        </>
      )}
      <label>Sincronia: {shownOff > 0 ? '+' : ''}{(shownOff / 1000).toFixed(1)} s <span className="sub">(+ adianta a letra, − atrasa)</span>
        <input type="range" min={-3000} max={3000} step={100} value={shownOff}
          onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} />
      </label>
      <div className="row">
        <input style={{ flex: 1 }} value={query} placeholder="Buscar outra letra: artista - música" onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void search()} />
        <button disabled={busy || !bot.nowPlaying} onClick={() => void search()}>Buscar</button>
      </div>
      {msg && <div className="sub">{msg}</div>}
      {full && <LyricsFull bot={bot} onClose={() => setFull(false)} />}
    </div>
  )
}

function LyricsFull({ bot, onClose }: { bot: BotState; onClose: () => void }) {
  const lines = bot.lyrics?.lines ?? []
  const i = currentLine(lines, (bot.positionMs ?? 0) + (bot.lyricsOffsetMs ?? 0))
  useEffect(() => { document.getElementById('lyr-cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [i])
  return (
    <Modal title={`${bot.lyrics?.artist ?? ''} - ${bot.lyrics?.title ?? ''}`} onClose={onClose} wide>
      <div className="lyr-full">
        {lines.map((l, k) => <div key={k} id={k === i ? 'lyr-cur' : undefined} className={k === i ? 'lyr-line cur' : 'lyr-line'}>{l.text || '♪'}</div>)}
      </div>
      <div className="row end"><button onClick={onClose}>Fechar</button></div>
    </Modal>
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
  if (!dur) return bot.positionMs !== undefined ? <div className="sub">{fmt(pos)}</div> : null
  const shown = drag ?? pos
  return (
    <div className="progress">
      <span className="sub">{fmt(shown)}</span>
      <input type="range" min={0} max={Math.floor(dur / 1000)} value={Math.floor(shown / 1000)}
        onChange={(e) => setDrag(Number(e.target.value) * 1000)}
        onPointerUp={() => { if (drag !== null) void window.api.seekBot(bot.id, drag); setDrag(null) }}
        onKeyUp={() => { if (drag !== null) void window.api.seekBot(bot.id, drag); setDrag(null) }} />
      <span className="sub">{fmt(dur)}</span>
    </div>
  )
}

function Player({ bot, running, placeholder }: { bot: BotState; running: boolean; placeholder: string }) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = async (value: string) => {
    if (!value.trim()) return
    setBusy(true); setError('')
    try { await window.api.playBot(bot.id, value) ; setInput('') }
    catch (e) { setError((e as Error).message.replace(/^Error invoking remote method '.*?': Error: /, '')) }
    finally { setBusy(false) }
  }
  const pick = async () => { for (const f of await window.api.pickAudio()) await add(f) }
  return (
    <div className="player">
      <div className="now">{bot.nowPlaying ? `${bot.paused ? '⏸ ' : '▶ '}${bot.nowPlaying.title}${bot.nowPlaying.artist ? ' — ' + bot.nowPlaying.artist : ''}` : 'Nada tocando'}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void add(input) }}>
        <input className="grow" value={input} disabled={!running || busy} onChange={(e) => setInput(e.target.value)}
          placeholder={running ? placeholder : 'Ligue o bot para tocar'} />
        <button type="submit" className="primary" disabled={!running || busy || !input.trim()}>{busy ? '…' : 'Tocar'}</button>
        <button type="button" disabled={!running || busy} title="Escolher arquivo" onClick={() => void pick()}>📁</button>
      </form>
      {error && <p className="err">{error}</p>}
      {bot.kind === 'screen' && bot.nowPlaying && <Progress bot={bot} />}
      <div className="row">
        {bot.kind === 'screen' && <button disabled={!bot.nowPlaying} title="Voltar 10 s" onClick={() => void window.api.seekBot(bot.id, (bot.positionMs ?? 0) - 10000)}>⏪</button>}
        <button disabled={!bot.nowPlaying} title={bot.paused ? 'Continuar' : 'Pausar'}
          onClick={() => void (bot.paused ? window.api.resumeBot(bot.id) : window.api.pauseBot(bot.id))}>{bot.paused ? '▶' : '⏸'}</button>
        {bot.kind === 'screen' && <button disabled={!bot.nowPlaying} title="Avançar 10 s" onClick={() => void window.api.seekBot(bot.id, (bot.positionMs ?? 0) + 10000)}>⏩</button>}
        <button disabled={!bot.nowPlaying} title="Pular para o próximo" onClick={() => void window.api.skipBot(bot.id)}>⏭</button>
        <button disabled={!bot.nowPlaying && bot.queue.length === 0} title="Parar e limpar a fila" onClick={() => void window.api.clearQueue(bot.id)}>⏹</button>
        <span className="sub">{bot.queue.length} na fila</span>
      </div>
      {bot.queue.length > 0 && (
        <ol className="queue">
          {bot.queue.map((t, i) => (
            <li key={i}><span>{t.title}</span><button title="Remover da fila" onClick={() => void window.api.removeFromQueue(bot.id, i)}>✕</button></li>
          ))}
        </ol>
      )}
    </div>
  )
}

function SitePanel({ bot, running }: { bot: BotState; running: boolean }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const open = async () => {
    setBusy(true); setError('')
    try { await window.api.playBot(bot.id, url) }
    catch (e) { setError((e as Error).message.replace(/^Error invoking remote method '.*?': Error: /, '')) }
    finally { setBusy(false) }
  }
  const act = (a: 'reload' | 'back' | 'up' | 'down') => void window.api.siteControl(bot.id, a)
  const live = !!bot.nowPlaying
  return (
    <div className="player">
      <div className="now">{live ? `🌐 ${bot.nowPlaying!.title}` : 'Nenhum site aberto'}</div>
      {live && bot.nowPlaying!.artist && <div className="sub">{bot.nowPlaying!.artist}</div>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); void open() }}>
        <input className="grow" value={url} disabled={!running || busy} onChange={(e) => setUrl(e.target.value)}
          placeholder={running ? 'Endereço do site (ex.: youtube.com)' : 'Ligue o bot para abrir um site'} />
        <button type="submit" className="primary" disabled={!running || busy || !url.trim()}>{busy ? '…' : 'Abrir'}</button>
      </form>
      {error && <p className="err">{error}</p>}
      <div className="row">
        <button disabled={!live} title="Voltar" onClick={() => act('back')}>◀</button>
        <button disabled={!live} title="Recarregar" onClick={() => act('reload')}>⟳</button>
        <button disabled={!live} title="Rolar para cima" onClick={() => act('up')}>▲</button>
        <button disabled={!live} title="Rolar para baixo" onClick={() => act('down')}>▼</button>
        <button disabled={!live} title="Parar transmissão" onClick={() => void window.api.clearQueue(bot.id)}>⏹</button>
      </div>
    </div>
  )
}

function Logs({ logs, bots }: { logs: LogLine[]; bots: BotState[] }) {
  const name = (id: string | null) => bots.find((b) => b.id === id)?.name ?? 'app'
  return (
    <footer>
      <div className="log-title">Logs</div>
      <div className="logs">
        {[...logs].reverse().map((l, i) => (
          <div key={i} className={`log ${l.level}`}>
            <time>{new Date(l.ts).toLocaleTimeString()}</time> <b>{name(l.botId)}</b> {l.message}
          </div>
        ))}
      </div>
    </footer>
  )
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className={wide ? 'modal wide' : 'modal'} onMouseDown={(e) => e.stopPropagation()}>
        <h2>{title}</h2>{children}
      </div>
    </div>
  )
}

function NewBot({ onClose, hasAdmin }: { onClose: () => void; hasAdmin: boolean }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<BotKind>('media')
  const [channel, setChannel] = useState('')
  const [error, setError] = useState('')
  const submit = async () => {
    try { await window.api.createBot({ name: name.trim(), kind, channel: channel.trim() }); onClose() }
    catch (e) { setError((e as Error).message.replace(/^Error invoking remote method '.*?': Error: /, '')) }
  }
  return (
    <Modal title="Novo bot" onClose={onClose}>
      <label>Nome (aparece no TeamSpeak)<input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Tipo
        <select value={kind} onChange={(e) => setKind(e.target.value as BotKind)}>
          {(Object.keys(KIND_LABEL) as BotKind[]).map((k) => (
            <option key={k} value={k} disabled={k === 'admin' && hasAdmin}>{KIND_LABEL[k]}{k === 'admin' && hasAdmin ? ' (já existe)' : ''}</option>
          ))}
        </select>
      </label>
      <label>Canal<input value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Ex.: Música" /></label>
      {error && <p className="err">{error}</p>}
      <div className="row end">
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={!name.trim()} onClick={() => void submit()}>Criar</button>
      </div>
    </Modal>
  )
}

/** Lista de comandos de chat para consulta. */
function Commands({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Comandos de chat" onClose={onClose} wide>
      <p className="sub">Escreva no chat do canal (ou em mensagem privada para o bot). O bot de site não tem comandos: é controlado só pelo painel. Em “Usuários” você define quem pode usar cada grupo.</p>
      <table className="users">
        <thead><tr><th>Comando</th><th>O que faz</th><th>Permissão</th><th>Bot</th></tr></thead>
        <tbody>
          {COMMANDS.map((c) => (
            <tr key={c.usage}>
              <td><code>{c.usage}</code>{c.aliases && <div className="sub">também: {c.aliases}</div>}</td>
              <td>{c.desc}</td>
              <td className="sub">{PERM_LABEL[c.perm]}</td>
              <td className="sub">{c.bots}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row end"><button onClick={onClose}>Fechar</button></div>
    </Modal>
  )
}

function PermBoxes({ perms, onChange, dim }: { perms: Perm[]; onChange: (p: Perm[]) => void; dim?: boolean }) {
  return (
    <>
      {ALL_PERMS.map((p) => (
        <td key={p} className="c">
          <input type="checkbox" className={dim ? 'dim' : ''} checked={perms.includes(p)}
            onChange={() => onChange(perms.includes(p) ? perms.filter((x) => x !== p) : [...perms, p])} />
        </td>
      ))}
    </>
  )
}

/** Quem está conectado agora e o que cada um pode fazer pelos comandos de chat (!play, !skip…). */
function Users({ settings, onSave, onClose }: { settings: AppSettings; onSave: (s: AppSettings) => void; onClose: () => void }) {
  const [online, setOnline] = useState<ConnectedUser[]>([])
  const [hasBot, setHasBot] = useState(true)
  useEffect(() => {
    const load = () => void window.api.listUsers().then((u) => { setOnline(u); setHasBot(true) }).catch(() => setHasBot(false))
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [])

  const rule = (uid: string) => settings.users.find((u) => u.uid === uid)
  const setRule = (uid: string, name: string, perms: Perm[] | null) => {
    const rest = settings.users.filter((u) => u.uid !== uid)
    onSave({ ...settings, users: perms ? [...rest, { uid, name, perms }] : rest })
  }
  const rows = [
    ...online.map((u) => ({ uid: u.uid, name: u.name, channel: u.channel, here: true })),
    ...settings.users.filter((r) => !online.some((u) => u.uid === r.uid)).map((r) => ({ uid: r.uid, name: r.name, channel: '', here: false }))
  ]

  return (
    <Modal title="Usuários e permissões" onClose={onClose} wide>
      <p className="sub">Vale para os comandos digitados no chat. O painel do app sempre pode tudo. Marque ou desmarque para criar uma regra para a pessoa; “Padrão” volta a usar a regra geral.</p>
      <table className="users">
        <thead>
          <tr><th>Usuário</th>{ALL_PERMS.map((p) => <th key={p} className="c">{PERM_LABEL[p]}</th>)}<th /></tr>
        </thead>
        <tbody>
          <tr className="default">
            <td><strong>Todos os outros</strong><div className="sub">regra padrão</div></td>
            <PermBoxes perms={settings.defaultPerms} onChange={(p) => onSave({ ...settings, defaultPerms: p })} />
            <td />
          </tr>
          {rows.map((r) => {
            const rl = rule(r.uid)
            return (
              <tr key={r.uid} className={r.here ? '' : 'off'}>
                <td><strong>{r.name}</strong><div className="sub">{r.here ? `em “${r.channel}”` : 'offline'}</div></td>
                <PermBoxes perms={rl ? rl.perms : settings.defaultPerms} dim={!rl} onChange={(p) => setRule(r.uid, r.name, p)} />
                <td>{rl && <button onClick={() => setRule(r.uid, r.name, null)}>Padrão</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="sub">{hasBot ? 'Ninguém além dos bots conectado agora.' : 'Ligue um bot para ver quem está conectado.'}</p>}
      <div className="row end"><button onClick={onClose}>Fechar</button></div>
    </Modal>
  )
}

function Settings({ value, onSave, onClose }: { value: AppSettings; onSave: (s: AppSettings) => void; onClose: () => void }) {
  const [s, setS] = useState(value)
  return (
    <Modal title="Servidor TeamSpeak 6" onClose={onClose}>
      <label>Endereço<input value={s.serverHost} onChange={(e) => setS({ ...s, serverHost: e.target.value })} placeholder="meuservidor.com" /></label>
      <label>Porta de voz<input type="number" value={s.serverPort} onChange={(e) => setS({ ...s, serverPort: Number(e.target.value) })} /></label>
      <label>Senha do servidor (se houver)<input type="password" value={s.serverPassword} onChange={(e) => setS({ ...s, serverPassword: e.target.value })} /></label>
      <div className="row end">
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" onClick={() => { onSave(s); onClose() }}>Salvar</button>
      </div>
    </Modal>
  )
}
