import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ADMIN_BOT_PERMS, PERM_CATALOG, REGULAR_BOT_PERMS, REGULAR_BOT_PRESET_NAME,
  type AdminChannel, type AdminChannelInfo, type AdminGroup, type AuditLine, type ChannelTemplate, type GroupKind,
  type PermDef, type PermItem, type Person
} from '@shared/admin'
import type { BotState } from '@shared/types'
import { cn } from 'cn'
import { ChevronRight, Clock, Copy, Lock, Plus, Power } from 'lucide-react'
import { Confirm, Err, errText, Field, Hint, NativeSelect } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Page } from './pages'

const admin = window.api.admin

// ---------- peças da aba ----------
const Pane = ({ className, ...p }: React.ComponentProps<'div'>) => <div className={cn('flex min-h-0 flex-col gap-3 overflow-auto rounded-xl bg-card p-4 shadow-surface', className)} {...p} />
const SPLIT = 'grid min-h-0 flex-1 grid-cols-[minmax(240px,340px)_1fr] gap-4'
const SectionTitle = ({ children }: { children: React.ReactNode }) => <p className="mt-2 text-xs font-medium text-muted-foreground">{children}</p>
const Row = ({ className, ...p }: React.ComponentProps<'div'>) => <div className={cn('flex items-center gap-2', className)} {...p} />
/** Item clicável de uma lista (canal, cargo, pessoa). */
const Item = ({ on, className, ...p }: React.ComponentProps<'button'> & { on?: boolean }) =>
  <button type="button" aria-pressed={on} className={cn('flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-accent/60', on && 'bg-primary/15 hover:bg-primary/20', className)} {...p} />

// ---------- árvore ----------
interface TNode { ch: AdminChannel; kids: TNode[] }

/** Irmãos em ordem: cada canal guarda o id do que vem antes dele (0 = primeiro). */
function buildTree(channels: AdminChannel[]): TNode[] {
  const byParent = new Map<number, AdminChannel[]>()
  for (const c of channels) byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c])
  const build = (parent: number): TNode[] => {
    const list = byParent.get(parent) ?? []
    const out: AdminChannel[] = []
    let prev = 0
    while (out.length < list.length) {
      const next = list.find((c) => c.order === prev && !out.includes(c))
      if (!next) break
      out.push(next); prev = next.id
    }
    for (const c of list) if (!out.includes(c)) out.push(c)
    return out.map((ch) => ({ ch, kids: build(ch.id) }))
  }
  return build(0)
}

function flatten(nodes: TNode[], depth = 0): Array<{ ch: AdminChannel; depth: number }> {
  return nodes.flatMap((n) => [{ ch: n.ch, depth }, ...flatten(n.kids, depth + 1)])
}
const isInside = (nodes: TNode[], ancestor: number, id: number): boolean => {
  const find = (ns: TNode[]): TNode | undefined => { for (const n of ns) { if (n.ch.id === ancestor) return n; const f = find(n.kids); if (f) return f } }
  const root = find(nodes)
  return !!root && flatten(root.kids).some((x) => x.ch.id === id)
}

// ---------- editor de permissões (lista resumida + todas) ----------
function PermEditor({ load, set, resetKey }: { load: () => Promise<PermItem[]>; set: (name: string, value: number | null) => Promise<void>; resetKey: string }) {
  const [values, setValues] = useState<Map<string, number>>(new Map())
  const [defs, setDefs] = useState<PermDef[]>([])
  const [all, setAll] = useState(false)
  const [search, setSearch] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    setLoading(true); setErr('')
    try {
      const [items, d] = await Promise.all([load(), admin('permDefs')])
      setValues(new Map(items.map((i) => [i.name, i.value])))
      setDefs(d)
    } catch (e) { setErr(errText(e)) } finally { setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])
  useEffect(() => { void reload() }, [reload])

  const apply = async (name: string, value: number | null) => {
    setErr('')
    try {
      await set(name, value)
      setValues((m) => { const n = new Map(m); if (value === null) n.delete(name); else n.set(name, value); return n })
    } catch (e) { setErr(errText(e)); void reload() }
  }

  const available = useMemo(() => new Set(defs.map((d) => d.name)), [defs])
  const control = (name: string) => {
    const v = values.get(name)
    if (name.startsWith('b_')) return <Switch aria-label={name} checked={(v ?? 0) > 0} onCheckedChange={(on) => void apply(name, on ? 1 : null)} />
    return <NumberCell value={v} onCommit={(n) => void apply(name, n)} />
  }

  if (loading) return <Hint>Carregando permissões…</Hint>
  const groups = [...new Set(PERM_CATALOG.map((p) => p.group))]
  const q = search.trim().toLowerCase()
  const found = all ? defs.filter((d) => !q || d.name.toLowerCase().includes(q) || d.description.toLowerCase().includes(q)).slice(0, 80) : []
  const PermRow = 'flex min-h-10 items-center justify-between gap-3 border-b py-1 last:border-0'
  return (
    <div className="flex flex-col gap-2">
      <Row className="justify-between">
        <strong>Permissões</strong>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">Avançado: mostrar todas<Switch checked={all} onCheckedChange={setAll} /></label>
      </Row>
      {err && <Err>{err}</Err>}
      {!all && groups.map((g) => {
        const rows = PERM_CATALOG.filter((p) => p.group === g && available.has(p.name))
        if (!rows.length) return null
        return (
          <div key={g}>
            <SectionTitle>{g}</SectionTitle>
            {rows.map((p) => <div key={p.name} className={PermRow}><span title={p.name}>{p.label}</span>{control(p.name)}</div>)}
          </div>
        )
      })}
      {all && (
        <>
          <Input aria-label="Buscar permissão" placeholder="Buscar (ex.: channel_create, ban, talk)" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div>{found.map((d) => <div key={d.name} className={PermRow}><span className="min-w-0" title={d.description}><code className="text-xs">{d.name}</code><span className="block truncate text-xs text-muted-foreground">{d.description}</span></span>{control(d.name)}</div>)}</div>
          {!found.length && <Hint>Nada encontrado.</Hint>}
        </>
      )}
      <Hint>Chaves são liga/desliga; números são níveis (“poder”). Vazio = não definido.</Hint>
    </div>
  )
}

function NumberCell({ value, onCommit }: { value: number | undefined; onCommit: (n: number | null) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value))
  useEffect(() => setText(value === undefined ? '' : String(value)), [value])
  const commit = () => {
    const n = text.trim() === '' ? null : Number(text)
    if (n !== null && !Number.isFinite(n)) { setText(value === undefined ? '' : String(value)); return }
    if (n !== (value ?? null)) onCommit(n)
  }
  return <Input className="h-8 w-20 text-right tabular-nums" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
}

// ---------- canais ----------
function ChannelsView({ channels, tree }: { channels: AdminChannel[]; tree: TNode[] }) {
  const [sel, setSel] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const [newName, setNewName] = useState('')
  const selected = channels.find((c) => c.id === sel)

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setMsg('')
    try { await fn(); if (ok) setMsg(ok) } catch (e) { setMsg(errText(e)) }
  }
  const drop = (parentId: number) => {
    if (drag === null || drag === parentId) return
    if (parentId && isInside(tree, drag, parentId)) { setMsg('Não dá para mover um canal para dentro dele mesmo.'); return }
    void run(() => admin('moveChannel', drag, parentId))
    setDrag(null)
  }
  const renderNode = (n: TNode): React.ReactNode => (
    <div key={n.ch.id}>
      <Item on={sel === n.ch.id} draggable
        onDragStart={() => setDrag(n.ch.id)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.stopPropagation(); drop(n.ch.id) }}
        onClick={() => setSel(n.ch.id)}>
        <span className="flex min-w-0 items-center gap-1.5">
          <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground', n.kids.length ? 'rotate-90' : 'opacity-0')} />
          <span className="truncate">{n.ch.name}</span>
          {n.ch.hasPassword && <Lock aria-label="Com senha" className="size-3 shrink-0 text-muted-foreground" />}
          {!n.ch.permanent && !n.ch.semiPermanent && <Clock aria-label="Temporário" className="size-3 shrink-0 text-muted-foreground" />}
        </span>
        {n.ch.clients > 0 && <span className="text-xs text-muted-foreground tabular-nums">{n.ch.clients}</span>}
      </Item>
      {n.kids.length > 0 && <div className="ml-4 border-l pl-1.5">{n.kids.map(renderNode)}</div>}
    </div>
  )

  return (
    <div className={SPLIT}>
      <Pane>
        <Row>
          <Input aria-label="Nome do novo canal" placeholder="Nome do novo canal" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button variant="secondary" disabled={!newName.trim()} onClick={() => void run(async () => { await admin('createChannel', selected ? selected.id : 0, newName.trim()); setNewName('') }, selected ? `Criado dentro de “${selected.name}”.` : 'Criado na raiz.')}>
            <Plus />{selected ? 'Subcanal' : 'Canal'}
          </Button>
        </Row>
        <Hint>{selected ? `Será criado dentro de “${selected.name}”. ` : 'Sem seleção: cria na raiz. '}Arraste um canal sobre outro para movê-lo.</Hint>
        <div onDragOver={(e) => e.preventDefault()} onDrop={() => drop(0)}>
          {tree.map(renderNode)}
          <button type="button" className="mt-2 w-full rounded-md border border-dashed px-3 py-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent/60" onClick={() => setSel(null)}>Solte aqui para mover para a raiz · clique para limpar a seleção</button>
        </div>
      </Pane>
      <Pane>
        {msg && (msg.startsWith('Criado') || msg === 'Salvo.' || msg.startsWith('Modelo') ? <p role="status" className="text-xs text-ok">{msg}</p> : <Err>{msg}</Err>)}
        {selected ? <ChannelEditor key={selected.id} channel={selected} onGone={() => setSel(null)} run={run} /> : <Hint>Selecione um canal para editar.</Hint>}
      </Pane>
    </div>
  )
}

function ChannelEditor({ channel, onGone, run }: { channel: AdminChannel; onGone: () => void; run: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const [info, setInfo] = useState<AdminChannelInfo | null>(null)
  const [name, setName] = useState(channel.name)
  const [topic, setTopic] = useState('')
  const [desc, setDesc] = useState('')
  const [max, setMax] = useState('')
  const [pw, setPw] = useState('')
  const [rmPw, setRmPw] = useState(false)
  const [kind, setKind] = useState<'permanent' | 'semi' | 'temporary'>('permanent')
  const [tplName, setTplName] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    void admin('channelInfo', channel.id).then((i) => {
      setInfo(i); setName(i.name); setTopic(i.topic); setDesc(i.description)
      setMax(i.maxClients === null ? '' : String(i.maxClients)); setKind(i.permanent ? 'permanent' : i.semiPermanent ? 'semi' : 'temporary')
    }).catch((e) => setErr(errText(e)))
  }, [channel.id])

  const save = () => run(() => admin('editChannel', channel.id, {
    name: name.trim(), topic, description: desc, kind,
    maxClients: max.trim() === '' ? null : Number(max),
    ...(rmPw ? { password: '' } : pw ? { password: pw } : {})
  }).then(() => { setPw(''); setRmPw(false) }), 'Salvo.')

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">{channel.name}</h3>
      {err && <Err>{err}</Err>}
      {!info && !err && <Hint>Carregando…</Hint>}
      {info && (
        <>
          <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Tópico"><Input value={topic} onChange={(e) => setTopic(e.target.value)} /></Field>
          <Field label="Descrição"><Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Limite de pessoas (vazio = sem limite)"><Input className="tabular-nums" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Duração">
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="permanent">Permanente</option><option value="semi">Semipermanente</option><option value="temporary">Temporário</option>
              </NativeSelect>
            </Field>
          </div>
          <Field label={info.hasPassword ? 'Nova senha (deixe vazio para manter a atual)' : 'Senha (opcional)'}><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          {info.hasPassword && <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={rmPw} onCheckedChange={(v) => setRmPw(v === true)} />Remover a senha</label>}
          <Row className="justify-between">
            <Confirm title={`Apagar o canal “${channel.name}”?`} text="Tudo dentro dele é apagado junto. Isso não pode ser desfeito." action="Apagar canal" onConfirm={() => void run(() => admin('deleteChannel', channel.id).then(onGone))}>
              <Button variant="ghost" className="text-destructive hover:text-destructive">Apagar</Button>
            </Confirm>
            <Button onClick={() => void save()}>Salvar</Button>
          </Row>
          <Row className="border-t pt-3">
            <Input aria-label="Nome do modelo" placeholder="Nome do modelo" value={tplName} onChange={(e) => setTplName(e.target.value)} />
            <Button variant="outline" disabled={!tplName.trim()} onClick={() => void run(() => admin('saveTemplate', channel.id, tplName.trim()).then(() => setTplName('')), 'Modelo salvo (aba Modelos).')}>Salvar como modelo</Button>
          </Row>
          <Hint>As permissões abaixo valem para o canal em si. Para dar poderes a uma pessoa dentro do canal, use um cargo de canal (aba Pessoas).</Hint>
          <PermEditor resetKey={`ch${channel.id}`} load={() => admin('channelPerms', channel.id)} set={(n, v) => admin('setChannelPerm', channel.id, n, v)} />
        </>
      )}
    </div>
  )
}

// ---------- cargos ----------
function GroupsView() {
  const [groups, setGroups] = useState<AdminGroup[]>([])
  const [sel, setSel] = useState<{ kind: GroupKind; id: number } | null>(null)
  const [msg, setMsg] = useState('')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<GroupKind>('server')
  const [rename, setRename] = useState('')
  const [copyName, setCopyName] = useState('')
  const [presetName, setPresetName] = useState(REGULAR_BOT_PRESET_NAME)
  const [info, setInfo] = useState('')
  const refresh = useCallback(() => admin('groups').then(setGroups).catch((e) => setMsg(errText(e))), [])
  useEffect(() => { void refresh() }, [refresh])
  const g = groups.find((x) => sel && x.kind === sel.kind && x.id === sel.id)
  useEffect(() => setRename(g?.name ?? ''), [g?.name, g?.id])
  const run = async (fn: () => Promise<unknown>) => { setMsg(''); try { await fn(); await refresh() } catch (e) { setMsg(errText(e)) } }
  const list = (k: GroupKind) => groups.filter((x) => x.kind === k)

  return (
    <div className={SPLIT}>
      <Pane>
        <NativeSelect aria-label="Tipo de cargo" value={kind} onChange={(e) => setKind(e.target.value as GroupKind)}><option value="server">Cargo de servidor</option><option value="channel">Cargo de canal</option></NativeSelect>
        <Row>
          <Input aria-label="Nome do novo cargo" placeholder="Nome do novo cargo" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="secondary" disabled={!name.trim()} onClick={() => void run(async () => { const id = await admin('createGroup', kind, name.trim()); setName(''); setSel({ kind, id }) })}><Plus />Criar</Button>
        </Row>
        <details className="rounded-lg bg-background/60 px-3 py-2">
          <summary className="cursor-pointer py-1 text-xs font-medium">Preset: cargo para os outros bots</summary>
          <div className="flex flex-col gap-2 py-2">
            <Hint>Cria um cargo de servidor sem poder de administração, só com o necessário para música, vídeo e site entrarem, falarem e escreverem no chat ({REGULAR_BOT_PERMS.length} permissões). Depois é só colocar os bots nele.</Hint>
            <Row>
              <Input aria-label="Nome do cargo do preset" value={presetName} onChange={(e) => setPresetName(e.target.value)} />
              <Button disabled={!presetName.trim()} onClick={() => void run(async () => {
                setInfo('')
                const r = await admin('createGroupWithPerms', 'server', presetName.trim(), REGULAR_BOT_PERMS)
                setSel({ kind: 'server', id: r.id })
                setInfo(`Cargo criado com ${r.applied} permissões.${r.skipped.length ? ` Não aplicadas (não existem no servidor ou o bot não pode dar): ${r.skipped.join(', ')}.` : ''}`)
              })}>Criar cargo</Button>
            </Row>
            {info && <Hint>{info}</Hint>}
          </div>
        </details>
        {(['server', 'channel'] as GroupKind[]).map((k) => (
          <div key={k}>
            <SectionTitle>{k === 'server' ? 'Cargos de servidor' : 'Cargos de canal'}</SectionTitle>
            {list(k).map((x) => (
              <Item key={`${k}${x.id}`} on={sel?.kind === k && sel.id === x.id} onClick={() => setSel({ kind: k, id: x.id })}>
                <span className="truncate">{x.name}</span>{x.type === 0 && <span className="text-xs text-muted-foreground">modelo</span>}
              </Item>
            ))}
            {!list(k).length && <Hint>Nenhum.</Hint>}
          </div>
        ))}
      </Pane>
      <Pane>
        {msg && <Err>{msg}</Err>}
        {g ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold">{g.name} <span className="text-xs font-normal text-muted-foreground">{g.kind === 'server' ? 'cargo de servidor' : 'cargo de canal'}</span></h3>
            <Row>
              <Input aria-label="Novo nome do cargo" value={rename} onChange={(e) => setRename(e.target.value)} />
              <Button variant="outline" disabled={!rename.trim() || rename === g.name} onClick={() => void run(() => admin('renameGroup', g.kind, g.id, rename.trim()))}>Renomear</Button>
            </Row>
            <Row>
              <Input aria-label="Nome da cópia" placeholder="Nome da cópia" value={copyName} onChange={(e) => setCopyName(e.target.value)} />
              <Button variant="outline" disabled={!copyName.trim()} onClick={() => void run(async () => { const id = await admin('createGroup', g.kind, copyName.trim(), g.id); setCopyName(''); setSel({ kind: g.kind, id }) })}>Copiar com as permissões</Button>
            </Row>
            <Row className="justify-end">
              <Confirm title={`Apagar o cargo “${g.name}”?`} text="Quem tem esse cargo o perde." action="Apagar cargo" onConfirm={() => void run(async () => { await admin('deleteGroup', g.kind, g.id); setSel(null) })}>
                <Button variant="ghost" className="text-destructive hover:text-destructive">Apagar cargo</Button>
              </Confirm>
            </Row>
            <PermEditor resetKey={`${g.kind}${g.id}`} load={() => admin('groupPerms', g.kind, g.id)} set={(n, v) => admin('setGroupPerm', g.kind, g.id, n, v)} />
          </div>
        ) : <Hint>Selecione um cargo para editar as permissões.</Hint>}
      </Pane>
    </div>
  )
}

// ---------- pessoas ----------
function PeopleView({ tree }: { tree: TNode[] }) {
  const [online, setOnline] = useState<Person[]>([])
  const [found, setFound] = useState<Person[]>([])
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState<AdminGroup[]>([])
  const [sel, setSel] = useState<Person | null>(null)
  const [has, setHas] = useState<Set<number>>(new Set())
  const [cg, setCg] = useState('')
  const [cch, setCch] = useState('')
  const [msg, setMsg] = useState('')
  const flat = useMemo(() => flatten(tree), [tree])

  useEffect(() => {
    const load = () => void admin('onlinePeople').then(setOnline).catch(() => undefined)
    load(); const t = setInterval(load, 3000); return () => clearInterval(t)
  }, [])
  useEffect(() => { void admin('groups').then(setGroups).catch((e) => setMsg(errText(e))) }, [])
  useEffect(() => {
    if (!sel) return
    setHas(new Set())
    void admin('personServerGroups', sel.dbid).then((ids) => setHas(new Set(ids))).catch((e) => setMsg(errText(e)))
  }, [sel])

  const search = async () => {
    setMsg('')
    try { const r = await admin('findPeople', query); setFound(r); if (!r.length) setMsg('Ninguém encontrado.') } catch (e) { setMsg(errText(e)) }
  }
  const toggle = async (gid: number, on: boolean) => {
    if (!sel) return
    setMsg('')
    try {
      await admin('setServerGroupMember', gid, sel.dbid, on)
      setHas((s) => { const n = new Set(s); if (on) n.add(gid); else n.delete(gid); return n })
    } catch (e) { setMsg(errText(e)) }
  }
  const setChannelGroup = async () => {
    if (!sel || !cg || !cch) return
    setMsg('')
    try { await admin('setChannelGroupOf', Number(cg), Number(cch), sel.dbid); setMsg('Cargo de canal definido.') } catch (e) { setMsg(errText(e)) }
  }
  const row = (p: Person) => (
    <Item key={`${p.dbid}`} on={sel?.dbid === p.dbid} onClick={() => setSel(p)}>
      <span className="truncate">{p.name}</span>
      <span className={cn('text-xs', p.online ? 'text-ok' : 'text-muted-foreground')}>{p.online ? 'online' : 'offline'}</span>
    </Item>
  )
  return (
    <div className={SPLIT}>
      <Pane>
        <Row>
          <Input aria-label="Buscar pessoa" placeholder="Buscar por nome (quem já entrou)" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void search()} />
          <Button variant="secondary" disabled={query.trim().length < 2} onClick={() => void search()}>Buscar</Button>
        </Row>
        {found.length > 0 && <div><SectionTitle>Resultado da busca</SectionTitle>{found.map(row)}</div>}
        <div>
          <SectionTitle>Online agora</SectionTitle>
          {online.map(row)}
          {!online.length && <Hint>Ninguém conectado além dos bots.</Hint>}
        </div>
      </Pane>
      <Pane>
        {msg && (msg.startsWith('Cargo') ? <p role="status" className="text-xs text-ok">{msg}</p> : <Err>{msg}</Err>)}
        {sel ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold">{sel.name}</h3>
            <SectionTitle>Cargos de servidor (marque para dar, desmarque para tirar)</SectionTitle>
            <div>
              {groups.filter((x) => x.kind === 'server' && x.type === 1).map((x) => (
                <label key={x.id} className="flex min-h-9 cursor-pointer items-center gap-2.5"><Checkbox checked={has.has(x.id)} onCheckedChange={(v) => void toggle(x.id, v === true)} />{x.name}</label>
              ))}
            </div>
            <SectionTitle>Cargo de canal (vale dentro de um canal)</SectionTitle>
            <Row className="flex-wrap">
              <NativeSelect aria-label="Canal" className="flex-1" value={cch} onChange={(e) => setCch(e.target.value)}>
                <option value="">Canal…</option>
                {flat.map(({ ch, depth }) => <option key={ch.id} value={ch.id}>{'— '.repeat(depth)}{ch.name}</option>)}
              </NativeSelect>
              <NativeSelect aria-label="Cargo de canal" className="flex-1" value={cg} onChange={(e) => setCg(e.target.value)}>
                <option value="">Cargo…</option>
                {groups.filter((x) => x.kind === 'channel' && x.type === 1).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </NativeSelect>
              <Button variant="secondary" disabled={!cg || !cch} onClick={() => void setChannelGroup()}>Definir</Button>
            </Row>
          </div>
        ) : <Hint>Selecione uma pessoa.</Hint>}
      </Pane>
    </div>
  )
}

// ---------- modelos ----------
const countNodes = (n: ChannelTemplate['root']): number => 1 + (n.children ?? []).reduce((a, c) => a + countNodes(c), 0)

function TemplatesView({ tree }: { tree: TNode[] }) {
  const [list, setList] = useState<ChannelTemplate[]>([])
  const [msg, setMsg] = useState('')
  const [form, setForm] = useState<Record<string, { parent: string; name: string }>>({})
  const flat = useMemo(() => flatten(tree), [tree])
  const refresh = useCallback(() => admin('templates').then(setList).catch((e) => setMsg(errText(e))), [])
  useEffect(() => { void refresh() }, [refresh])
  const upd = (id: string, patch: Partial<{ parent: string; name: string }>) => setForm((f) => ({ ...f, [id]: { ...(f[id] ?? { parent: '', name: '' }), ...patch } }))
  const create = async (t: ChannelTemplate) => {
    const f = form[t.id] ?? { parent: '', name: '' }
    setMsg('')
    try { await admin('applyTemplate', t.id, Number(f.parent || 0), f.name.trim() || t.root.name); setMsg(`Criado a partir de “${t.name}”.`) } catch (e) { setMsg(errText(e)) }
  }
  return (
    <div className="flex max-w-3xl flex-col gap-3 overflow-auto">
      <Hint>Para criar seus modelos, selecione um canal na aba Canais e use “Salvar como modelo” (inclui os subcanais e as permissões).</Hint>
      {msg && (msg.startsWith('Criado') ? <p role="status" className="text-xs text-ok">{msg}</p> : <Err>{msg}</Err>)}
      {list.map((t) => (
        <div key={t.id} className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-surface">
          <Row className="justify-between"><strong>{t.name}</strong><span className="text-xs text-muted-foreground tabular-nums">{countNodes(t.root)} canal(is){t.builtIn ? ' · pronto' : ''}</span></Row>
          <Row className="flex-wrap">
            <NativeSelect aria-label="Onde criar" value={form[t.id]?.parent ?? ''} onChange={(e) => upd(t.id, { parent: e.target.value })}>
              <option value="">Na raiz</option>
              {flat.map(({ ch, depth }) => <option key={ch.id} value={ch.id}>{'— '.repeat(depth)}{ch.name}</option>)}
            </NativeSelect>
            <Input className="flex-1" aria-label="Nome do canal" placeholder={`Nome (padrão: ${t.root.name})`} value={form[t.id]?.name ?? ''} onChange={(e) => upd(t.id, { name: e.target.value })} />
            <Button variant="secondary" onClick={() => void create(t)}>Criar</Button>
            {!t.builtIn && (
              <Confirm title={`Apagar o modelo “${t.name}”?`} action="Apagar" onConfirm={() => void admin('deleteTemplate', t.id).then(refresh)}>
                <Button variant="ghost" className="text-destructive hover:text-destructive">Apagar</Button>
              </Confirm>
            )}
          </Row>
        </div>
      ))}
    </div>
  )
}

// ---------- histórico ----------
function HistoryView() {
  const [lines, setLines] = useState<AuditLine[]>([])
  useEffect(() => {
    const load = () => void admin('audit').then(setLines).catch(() => undefined)
    load(); const t = setInterval(load, 3000); return () => clearInterval(t)
  }, [])
  return (
    <Pane>
      <Hint>O que o bot Admin fez a pedido do painel (as últimas 300 ações; o arquivo completo fica em admin-audit.jsonl na pasta de dados do app).</Hint>
      <Table>
        <TableHeader><TableRow><TableHead>Quando</TableHead><TableHead>Ação</TableHead><TableHead>Alvo</TableHead><TableHead>Resultado</TableHead></TableRow></TableHeader>
        <TableBody>
          {lines.map((l, i) => (
            <TableRow key={i}><TableCell className="text-muted-foreground tabular-nums">{new Date(l.ts).toLocaleString()}</TableCell><TableCell>{l.action}</TableCell><TableCell>{l.target}</TableCell><TableCell className={cn('whitespace-normal', l.ok ? 'text-ok' : 'text-destructive')}>{l.ok ? 'ok' : l.error}</TableCell></TableRow>
          ))}
        </TableBody>
      </Table>
      {!lines.length && <Hint>Nada ainda.</Hint>}
    </Pane>
  )
}

// ---------- guia do cargo "Bot Admin" ----------
function BotGuide({ uid }: { uid?: string }) {
  const text = ADMIN_BOT_PERMS.map((p) => `${p.name} = ${p.value}`).join('\n')
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-surface">
      <strong>Como dar poder ao bot (uma vez só)</strong>
      <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
        <li>No TeamSpeak, abra <em>Permissões → Cargos de servidor</em> e crie um cargo chamado <strong className="text-foreground">Bot Admin</strong>.</li>
        <li>Marque nele as permissões da lista abaixo (os números são níveis sugeridos; ajuste se o seu servidor usa outros).</li>
        <li>Coloque o bot nesse cargo. A identidade (UID) dele é:
          {uid ? <div className="mt-1 flex flex-wrap items-center gap-2"><code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{uid}</code><Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(uid)}><Copy />Copiar</Button></div> : <Hint>(ligue o bot para ver o UID)</Hint>}
        </li>
        <li>Pronto: o bot passa a ter as permissões na hora, sem reconectar. Ele nunca consegue dar a ninguém mais poder do que o cargo dele tem.</li>
      </ol>
      <details>
        <summary className="cursor-pointer py-1 text-xs font-medium">Permissões do cargo ({ADMIN_BOT_PERMS.length})</summary>
        <pre className="my-2 max-h-56 overflow-auto rounded-md bg-background/60 p-3 text-xs select-text">{text}</pre>
        <Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(text)}><Copy />Copiar lista</Button>
      </details>
    </div>
  )
}

// ---------- aba Servidor ----------
type Sub = 'canais' | 'cargos' | 'pessoas' | 'modelos' | 'historico'
const SUB_LABEL: Record<Sub, string> = { canais: 'Canais', cargos: 'Cargos', pessoas: 'Pessoas', modelos: 'Modelos', historico: 'Histórico' }

export function ServerTab({ bots }: { bots: BotState[] }) {
  const bot = bots.find((b) => b.kind === 'admin')
  const [sub, setSub] = useState<Sub>('canais')
  const [snap, setSnap] = useState<{ botUid: string; channels: AdminChannel[] } | null>(null)
  const [err, setErr] = useState('')
  const online = bot?.status === 'online'

  useEffect(() => {
    if (!online) { setSnap(null); return }
    let last = ''
    const load = () => void admin('tree').then((s) => { const j = JSON.stringify(s); if (j !== last) { last = j; setSnap(s) } }).catch((e) => setErr(errText(e)))
    load(); const t = setInterval(load, 1500); return () => clearInterval(t)
  }, [online])

  const tree = useMemo(() => buildTree(snap?.channels ?? []), [snap])

  const title = 'Servidor'
  if (!bot) {
    return (
      <Page title={title} description="Canais, cargos e permissões do seu servidor.">
        <div className="flex max-w-2xl flex-col items-start gap-3">
          <p>Crie e edite canais, cargos e permissões pelo painel, usando um bot Admin que entra no servidor sem voz. Ele só pode o que o cargo dele no servidor permitir.</p>
          <Button onClick={() => void window.api.createBot({ name: 'Admin', kind: 'admin', channel: '' })}><Plus />Criar o bot Admin</Button>
          <BotGuide />
        </div>
      </Page>
    )
  }
  if (!online) {
    return (
      <Page title={title} description="Canais, cargos e permissões do seu servidor.">
        <div className="flex max-w-2xl flex-col items-start gap-3">
          <p>O bot “{bot.name}” está {bot.status === 'connecting' ? 'conectando…' : 'desligado'}. O poder de administrador só fica no servidor enquanto você mantiver o bot ligado.</p>
          {bot.error && <Err>{bot.error}</Err>}
          <Button disabled={bot.status === 'connecting'} onClick={() => void window.api.startBot(bot.id)}><Power />Ligar o bot Admin</Button>
          <BotGuide />
        </div>
      </Page>
    )
  }
  return (
    <Page title={title} description="Canais, cargos e permissões do seu servidor."
      actions={<Button variant="secondary" onClick={() => void window.api.stopBot(bot.id)}><Power />Desligar o bot Admin</Button>}>
      <div className="flex h-full min-h-0 flex-col gap-3">
        <Tabs value={sub} onValueChange={(v) => setSub(v as Sub)}>
          <TabsList>{(Object.keys(SUB_LABEL) as Sub[]).map((s) => <TabsTrigger key={s} value={s}>{SUB_LABEL[s]}</TabsTrigger>)}</TabsList>
        </Tabs>
        {err && <Err>{err}</Err>}
        <details className="shrink-0">
          <summary className="cursor-pointer py-1 text-xs text-muted-foreground">Configurar o cargo do bot (UID e permissões)</summary>
          <div className="max-h-64 overflow-auto p-1"><BotGuide uid={snap?.botUid} /></div>
        </details>
        {sub === 'canais' && <ChannelsView channels={snap?.channels ?? []} tree={tree} />}
        {sub === 'cargos' && <GroupsView />}
        {sub === 'pessoas' && <PeopleView tree={tree} />}
        {sub === 'modelos' && <TemplatesView tree={tree} />}
        {sub === 'historico' && <HistoryView />}
      </div>
    </Page>
  )
}
