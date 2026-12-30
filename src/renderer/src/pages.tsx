/** Páginas e janelas que não são cartões de bot. */
import { useEffect, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { COMMANDS } from '@shared/commands'
import { ALL_PERMS, KIND_LABEL, PERM_LABEL, type AppSettings, type BotKind, type ConnectedUser, type Perm } from '@shared/types'
import { Err, errText, Field, Hint } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { KIND_ICON } from './BotCard'

export function Page({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <div className="flex gap-2">{actions}</div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">{children}</div>
    </div>
  )
}

export function NewBot({ onClose, hasAdmin }: { onClose: () => void; hasAdmin: boolean }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<BotKind>('media')
  const [channel, setChannel] = useState('')
  const [error, setError] = useState('')
  const submit = async () => {
    if (!name.trim()) return
    try { await window.api.createBot({ name: name.trim(), kind, channel: channel.trim() }); onClose() }
    catch (e) { setError(errText(e)) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo bot</DialogTitle>
          <DialogDescription>Escolha o que ele faz e onde entra.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-2 gap-2">
            {(Object.keys(KIND_LABEL) as BotKind[]).map((k) => {
              const Icon = KIND_ICON[k]
              const taken = k === 'admin' && hasAdmin
              return (
                <button key={k} type="button" role="radio" aria-checked={kind === k} disabled={taken} onClick={() => setKind(k)}
                  className={cn('flex min-h-14 items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition-colors hover:bg-accent/60 disabled:pointer-events-none disabled:opacity-40', kind === k && 'border-primary bg-primary/10')}>
                  <Icon className={cn('size-4 shrink-0', kind === k ? 'text-primary' : 'text-muted-foreground')} />
                  <span>{KIND_LABEL[k]}{taken ? ' (já existe)' : ''}</span>
                </button>
              )
            })}
          </div>
          <Field label="Nome (aparece no TeamSpeak)"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Canal"><Input value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Ex.: Música" /></Field>
          {error && <Err>{error}</Err>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={!name.trim()}>Criar bot</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Lista de comandos de chat para consulta. */
export function Commands() {
  return (
    <Page title="Comandos de chat" description="Escreva no chat do canal ou em mensagem privada para o bot. O bot de site é controlado só pelo painel.">
      <div className="rounded-xl bg-card p-2 shadow-surface">
        <Table>
          <TableHeader><TableRow><TableHead>Comando</TableHead><TableHead>O que faz</TableHead><TableHead>Permissão</TableHead><TableHead>Bot</TableHead></TableRow></TableHeader>
          <TableBody>
            {COMMANDS.map((c) => (
              <TableRow key={c.usage}>
                <TableCell><code className="rounded bg-muted px-1.5 py-0.5 text-xs">{c.usage}</code>{c.aliases && <Hint className="mt-1">também: {c.aliases}</Hint>}</TableCell>
                <TableCell className="whitespace-normal">{c.desc}</TableCell>
                <TableCell className="text-muted-foreground">{PERM_LABEL[c.perm]}</TableCell>
                <TableCell className="whitespace-normal text-muted-foreground">{c.bots}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Page>
  )
}

/** Quem está conectado agora e o que cada um pode fazer pelos comandos de chat (!play, !skip…). */
export function Users({ settings, onSave }: { settings: AppSettings; onSave: (s: AppSettings) => void }) {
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
  const boxes = (who: string, perms: Perm[], onChange: (p: Perm[]) => void, dim?: boolean) => ALL_PERMS.map((p) => (
    <TableCell key={p} className="text-center">
      <Checkbox aria-label={`${PERM_LABEL[p]}: ${who}`} className={cn('size-5', dim && 'opacity-50')} checked={perms.includes(p)}
        onCheckedChange={() => onChange(perms.includes(p) ? perms.filter((x) => x !== p) : [...perms, p])} />
    </TableCell>
  ))

  return (
    <Page title="Usuários e permissões" description="Vale para os comandos digitados no chat. O painel do app sempre pode tudo.">
      <div className="rounded-xl bg-card p-2 shadow-surface">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Usuário</TableHead>{ALL_PERMS.map((p) => <TableHead key={p} className="text-center whitespace-normal">{PERM_LABEL[p]}</TableHead>)}<TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="bg-primary/8">
              <TableCell><strong>Todos os outros</strong><Hint>regra padrão</Hint></TableCell>
              {boxes('todos os outros', settings.defaultPerms, (p) => onSave({ ...settings, defaultPerms: p }))}
              <TableCell />
            </TableRow>
            {rows.map((r) => {
              const rl = rule(r.uid)
              return (
                <TableRow key={r.uid} className={cn(!r.here && 'opacity-60')}>
                  <TableCell><strong>{r.name}</strong><Hint>{r.here ? `em “${r.channel}”` : 'offline'}</Hint></TableCell>
                  {boxes(r.name, rl ? rl.perms : settings.defaultPerms, (p) => setRule(r.uid, r.name, p), !rl)}
                  <TableCell className="w-24">{rl && <Button variant="ghost" size="sm" onClick={() => setRule(r.uid, r.name, null)}>Padrão</Button>}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {rows.length === 0 && <Hint className="mt-3">{hasBot ? 'Ninguém além dos bots conectado agora.' : 'Ligue um bot para ver quem está conectado.'}</Hint>}
      <Hint className="mt-3">Marcar ou desmarcar cria uma regra para a pessoa; “Padrão” volta a usar a regra geral.</Hint>
    </Page>
  )
}

export function Settings({ value, onSave }: { value: AppSettings; onSave: (s: AppSettings) => void }) {
  const [s, setS] = useState(value)
  const [saved, setSaved] = useState(false)
  const edit = (patch: Partial<AppSettings>) => { setS({ ...s, ...patch }); setSaved(false) }
  return (
    <Page title="Configurações" description="O servidor TeamSpeak 6 em que os bots entram.">
      <form className="flex max-w-md flex-col gap-4 rounded-xl bg-card p-5 shadow-surface"
        onSubmit={(e) => { e.preventDefault(); onSave({ ...value, serverHost: s.serverHost, serverPort: s.serverPort, serverPassword: s.serverPassword }); setSaved(true) }}>
        <Field label="Endereço"><Input value={s.serverHost} onChange={(e) => edit({ serverHost: e.target.value })} placeholder="meuservidor.com" /></Field>
        <Field label="Porta de voz"><Input type="number" className="w-32 tabular-nums" value={s.serverPort} onChange={(e) => edit({ serverPort: Number(e.target.value) })} /></Field>
        <Field label="Senha do servidor (se houver)"><Input type="password" value={s.serverPassword} onChange={(e) => edit({ serverPassword: e.target.value })} /></Field>
        <div className="flex items-center gap-3">
          <Button type="submit">Salvar</Button>
          {saved && <span role="status" className="text-xs text-ok">Salvo.</span>}
        </div>
      </form>
    </Page>
  )
}
