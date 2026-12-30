import { useState } from 'react'
import { cn } from 'cn'
import { ChevronDown, Globe, MonitorPlay, Music, Power, Radio, ShieldCheck, Trash2, Volume2 } from 'lucide-react'
import { QUALITY_LABEL, type Quality } from '@shared/quality'
import type { Station } from '@shared/radio'
import { KIND_LABEL, type BotKind, type BotState } from '@shared/types'
import { Confirm, Err, Field, Hint, IconButton, Toggle } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { LyricsBox, NickInterval, Player, RadioPanel, SitePanel } from './panels'

export const KIND_ICON: Record<BotKind, typeof Music> = { media: Music, screen: MonitorPlay, site: Globe, radio: Radio, admin: ShieldCheck }

const STATUS = {
  stopped: { label: 'Parado', cls: 'text-muted-foreground bg-muted' },
  connecting: { label: 'Conectando…', cls: 'text-warn bg-warn/12' },
  online: { label: 'Online', cls: 'text-ok bg-ok/12' },
  error: { label: 'Erro', cls: 'text-destructive bg-destructive/12' }
} as const

export function BotCard({ bot, stations, onStations }: { bot: BotState; stations: Station[]; onStations: (s: Station[]) => void }) {
  const running = bot.status === 'online' || bot.status === 'connecting'
  const [channel, setChannel] = useState(bot.channel)
  const [extra, setExtra] = useState((bot.extraChannels ?? []).join(', '))
  const Icon = KIND_ICON[bot.kind]
  const status = STATUS[bot.status]
  const screen = bot.kind === 'screen' || bot.kind === 'site'
  const update = (patch: Parameters<typeof window.api.updateBot>[1]) => void window.api.updateBot(bot.id, patch)

  return (
    <article className="flex flex-col gap-2 rounded-2xl bg-card p-2 shadow-surface">
      <header className="flex items-center gap-3 p-2">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', running ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold">{bot.name}</h2>
          <p className="truncate text-xs text-muted-foreground">{KIND_LABEL[bot.kind]}{bot.channel ? ` · ${bot.channel}` : ''}</p>
        </div>
        <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', status.cls)}>
          <span className="size-1.5 rounded-full bg-current" />{status.label}
        </span>
      </header>

      {bot.error && <Err className="rounded-lg bg-destructive/10 p-3">{bot.error}</Err>}

      {bot.kind === 'admin'
        ? <Hint className="rounded-lg bg-background/60 p-3">Use a página <strong className="text-foreground">Servidor</strong> para administrar canais, cargos e pessoas.</Hint>
        : bot.kind === 'radio'
        ? <RadioPanel bot={bot} running={running} stations={stations} onStations={onStations} />
        : bot.kind === 'site'
        ? <SitePanel bot={bot} running={running} />
        : <Player bot={bot} running={running} placeholder={bot.kind === 'screen' ? 'Link de vídeo/YouTube ou nome' : 'Link do YouTube ou nome da música'} />}

      {bot.kind === 'media' && <LyricsBox bot={bot} />}

      {(bot.kind === 'media' || bot.kind === 'screen' || bot.kind === 'radio') && (
        <div className="flex h-10 items-center gap-3 px-3">
          <Volume2 className="size-4 shrink-0 text-muted-foreground" />
          <Slider aria-label="Volume" min={0} max={100} value={[bot.volume]} onValueChange={([volume]) => update({ volume })} />
          <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{bot.volume}</span>
        </div>
      )}

      <Collapsible defaultOpen={!bot.channel && bot.kind !== 'admin'}>
        <CollapsibleTrigger className="group flex h-10 w-full items-center justify-between rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground">
          Ajustes
          <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-3 px-3 pt-2 pb-1">
          <Field label="Canal">
            <Input value={channel} placeholder={bot.kind === 'admin' ? 'Canal padrão do servidor' : 'Ex.: Música'} onChange={(e) => setChannel(e.target.value)}
              onBlur={() => channel !== bot.channel && update({ channel })} />
          </Field>
          {screen && (
            <>
              <Field label="Também transmitir em" hint="Separe os canais por vírgula.">
                <Input value={extra} placeholder="Sala 2, Sala 3" onChange={(e) => setExtra(e.target.value)}
                  onBlur={() => {
                    const list = extra.split(',').map((x) => x.trim()).filter(Boolean)
                    if (list.join('\n') !== (bot.extraChannels ?? []).join('\n')) update({ extraChannels: list })
                  }} />
              </Field>
              <Field label="Qualidade da transmissão">
                <Select value={bot.quality ?? 'high'} onValueChange={(v) => update({ quality: v as Quality })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper">
                    {(Object.keys(QUALITY_LABEL) as Quality[]).filter((q) => q !== 'original' || bot.kind === 'screen').map((q) => <SelectItem key={q} value={q}>{QUALITY_LABEL[q]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </>
          )}
          {bot.kind === 'radio' && (
            <div className="flex flex-col">
              <Toggle label="Alternar o nome do bot com a música" checked={bot.radioNickSong !== false} onChange={(radioNickSong) => update({ radioNickSong })} />
              {bot.radioNickSong !== false && <NickInterval bot={bot} />}
              <Toggle label="Avisar a música no chat do canal" checked={!!bot.radioAnnounce} onChange={(radioAnnounce) => update({ radioAnnounce })} />
              <Toggle label="Compartilhar a tela da rádio" checked={!!bot.radioScreen} onChange={(radioScreen) => update({ radioScreen })} />
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>

      <footer className="mt-auto flex items-center justify-between gap-2 border-t pt-2">
        <Confirm title={`Remover "${bot.name}"?`} text="O bot sai do painel e as configurações dele são apagadas." action="Remover" onConfirm={() => void window.api.removeBot(bot.id)}>
          <IconButton label="Remover bot" className="text-muted-foreground hover:text-destructive"><Trash2 /></IconButton>
        </Confirm>
        {running
          ? <Button variant="secondary" onClick={() => void window.api.stopBot(bot.id)}><Power />Desligar</Button>
          : <Button onClick={() => void window.api.startBot(bot.id)}><Power />Ligar</Button>}
      </footer>
    </article>
  )
}
