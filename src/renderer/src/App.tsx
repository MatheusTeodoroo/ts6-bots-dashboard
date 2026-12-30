import { useEffect, useState } from 'react'
import { cn } from 'cn'
import { Bot, ChevronUp, Plus, Server, Settings as SettingsIcon, SquareTerminal, Users as UsersIcon } from 'lucide-react'
import { DEFAULT_STATIONS } from '@shared/radio'
import type { AppSettings, BotState, LogLine } from '@shared/types'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ServerTab } from './Admin'
import { BotCard } from './BotCard'
import { Commands, NewBot, Page, Settings, Users } from './pages'

const NAV = [
  { id: 'bots', label: 'Bots', icon: Bot },
  { id: 'server', label: 'Servidor', icon: Server },
  { id: 'users', label: 'Usuários', icon: UsersIcon },
  { id: 'commands', label: 'Comandos', icon: SquareTerminal },
  { id: 'settings', label: 'Configurações', icon: SettingsIcon }
] as const
type View = (typeof NAV)[number]['id']

export function App() {
  const [bots, setBots] = useState<BotState[]>([])
  const [logs, setLogs] = useState<LogLine[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [view, setView] = useState<View>('bots')
  const [creating, setCreating] = useState(false)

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
  const save = (s: AppSettings) => { setSettings(s); void window.api.saveSettings(s) }

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-screen">
        <nav className="flex w-16 shrink-0 flex-col gap-1 border-r bg-card/50 p-2 lg:w-56 lg:p-3">
          <p className="mb-3 hidden px-2 pt-1 text-base font-semibold tracking-tight lg:block">TS6 Bots</p>
          {NAV.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" title={label} aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}
              className={cn('flex h-10 items-center justify-center gap-3 rounded-lg px-3 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground lg:justify-start', view === id && 'bg-accent text-foreground')}>
              <Icon className={cn('size-4 shrink-0', view === id && 'text-primary')} />
              <span className="hidden lg:inline">{label}</span>
            </button>
          ))}
          <div className="mt-auto hidden rounded-lg bg-background/60 p-3 text-xs lg:block">
            <p className="flex items-center gap-2 font-medium tabular-nums">
              <span className={cn('size-2 rounded-full', online ? 'bg-ok' : 'bg-muted-foreground/40')} />{online} de {bots.length} online
            </p>
            <p className="mt-1 truncate text-muted-foreground" title={settings?.serverHost}>{settings?.serverHost ? `${settings.serverHost}:${settings.serverPort}` : 'Servidor não configurado'}</p>
          </div>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          {noServer && view !== 'settings' && (
            <div className="mx-6 mt-4 flex shrink-0 items-center justify-between gap-3 rounded-lg bg-warn/12 py-2 pr-2 pl-4 text-warn">
              <span>Configure o endereço do seu servidor TS6 para ligar os bots.</span>
              <Button size="sm" variant="secondary" onClick={() => setView('settings')}>Configurar</Button>
            </div>
          )}
          <main className="min-h-0 flex-1">
            {view === 'bots' && (
              <Page title="Bots" description="Ligue, controle e configure os seus bots." actions={<Button onClick={() => setCreating(true)}><Plus />Novo bot</Button>}>
                {bots.length === 0 ? (
                  <div className="mx-auto mt-16 flex max-w-xs flex-col items-center gap-3 text-center">
                    <span className="grid size-14 place-items-center rounded-2xl bg-muted"><Bot className="size-6 text-muted-foreground" /></span>
                    <p className="text-muted-foreground">Nenhum bot ainda. Crie o primeiro para tocar música, rádio ou transmitir a tela.</p>
                    <Button onClick={() => setCreating(true)}><Plus />Novo bot</Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] items-start gap-4">
                    {bots.map((b) => <BotCard key={b.id} bot={b} stations={settings?.stations ?? DEFAULT_STATIONS}
                      onStations={(stations) => settings && save({ ...settings, stations })} />)}
                  </div>
                )}
              </Page>
            )}
            {view === 'server' && <ServerTab bots={bots} />}
            {view === 'users' && settings && <Users settings={settings} onSave={save} />}
            {view === 'commands' && <Commands />}
            {view === 'settings' && settings && <Settings value={settings} onSave={save} />}
          </main>
          <Logs logs={logs} bots={bots} />
        </div>
      </div>
      {creating && <NewBot hasAdmin={bots.some((b) => b.kind === 'admin')} onClose={() => setCreating(false)} />}
    </TooltipProvider>
  )
}

/** Faixa de logs que abre e fecha; fechada, mostra a última linha. */
function Logs({ logs, bots }: { logs: LogLine[]; bots: BotState[] }) {
  const [open, setOpen] = useState(false)
  const name = (id: string | null) => bots.find((b) => b.id === id)?.name ?? 'app'
  const last = logs[logs.length - 1]
  const color = { info: '', warn: 'text-warn', error: 'text-destructive' }
  return (
    <section className="shrink-0 border-t bg-card/50">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-10 w-full items-center gap-3 px-6 text-left text-xs transition-colors hover:bg-accent/40">
        <span className="font-medium">Logs</span>
        {!open && last && <span className={cn('min-w-0 flex-1 truncate text-muted-foreground', color[last.level])}>{name(last.botId)}: {last.message}</span>}
        <ChevronUp className={cn('ml-auto size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="h-48 overflow-auto px-6 pb-3 font-mono text-xs select-text">
          {[...logs].reverse().map((l, i) => (
            <p key={i} className={cn('py-0.5', color[l.level])}>
              <time className="text-muted-foreground tabular-nums">{new Date(l.ts).toLocaleTimeString()}</time> <b>{name(l.botId)}</b> {l.message}
            </p>
          ))}
        </div>
      )}
    </section>
  )
}
