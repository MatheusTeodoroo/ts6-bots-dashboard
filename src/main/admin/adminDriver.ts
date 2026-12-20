import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  GroupType, addChannelGroupPermission, addChannelPermission, addClientToServerGroup, addServerGroupPermission, asChannelID,
  copyChannelGroup, copyServerGroup, createChannel, createChannelGroup, createServerGroup, deleteChannel, deleteChannelGroup,
  deleteChannelGroupPermission, deleteChannelPermission, deleteServerGroup, deleteServerGroupPermission, editChannel,
  findClientDatabase, getChannelInfo, getClientDatabaseInfo, getServerGroupsByClient, listChannelGroupPermissions, listChannelGroups,
  listChannelPermissions, listPermissions, listServerGroupPermissions, listServerGroups, moveChannel, removeClientFromServerGroup,
  renameChannelGroup, renameServerGroup, setClientChannelGroup, permissionByName
} from '@honeybbq/teamspeak'
import type { ChannelGroupID, ServerGroupID } from '@honeybbq/teamspeak'
import type {
  AdminChannel, AdminChannelInfo, AdminGroup, AdminMethods, AdminSnapshot, AuditLine, ChannelEdit, ChannelTemplate, GroupKind,
  PermDef, PermItem, Person, TemplateNode
} from '@shared/admin'
import type { BotDriver, DriverContext } from '../bots/driver'
import { Ts6Session } from '../bots/ts6Session'
import { BUILTIN_TEMPLATES } from './templates'

/** Os ids da biblioteca são bigint "marcados"; o painel usa number. */
const id = (n: number) => BigInt(n) as never
const num = (v: unknown) => Number(v)

/**
 * Bot de administração: entra no servidor sem voz e executa, a pedido do painel, ações de canais,
 * cargos e permissões. Só pode o que o cargo dele no servidor permitir. Nenhum comando de chat chega aqui.
 */
export class AdminDriver implements BotDriver {
  private session: Ts6Session
  private defs?: PermDef[]
  private idToName?: Map<number, string>
  private auditLog: AuditLine[] = []
  private custom: ChannelTemplate[] = []

  constructor(private ctx: DriverContext) {
    this.session = new Ts6Session(ctx, () => { /* sem comandos de chat */ })
    this.loadTemplates()
    this.loadAudit()
  }

  async start(): Promise<void> {
    await this.session.connect()
    this.ctx.setOnline()
  }
  async stop(): Promise<void> { await this.session.disconnect() }
  async moveToChannel(channel: string): Promise<void> { await this.session.moveToChannel(channel) }
  async setVolume(): Promise<void> { /* sem áudio */ }

  listUsers() { return { users: this.session.listUsers(), selfUids: [this.session.uid] } }

  private get c() { return this.session.client }

  // ---------- histórico (arquivo JSONL no dados do app) ----------
  private get auditFile() { return join(this.ctx.dataDir, 'admin-audit.jsonl') }
  private loadAudit(): void {
    try {
      if (existsSync(this.auditFile)) this.auditLog = readFileSync(this.auditFile, 'utf8').trim().split('\n').slice(-300).map((l) => JSON.parse(l) as AuditLine)
    } catch { /* histórico ilegível: recomeça */ }
  }
  /** Registra e executa uma ação que muda o servidor; o erro do servidor sobe com a mensagem dele. */
  private async act<T>(action: string, target: string, fn: () => Promise<T>): Promise<T> {
    const line: AuditLine = { ts: Date.now(), action, target, ok: true }
    try { return await fn() } catch (e) {
      const err = e as Error & { failedPermission?: string; failedPermissionID?: unknown }
      await this.loadDefs().catch(() => undefined)
      const perm = err.failedPermission ?? (err.failedPermissionID !== undefined ? this.idToName?.get(num(err.failedPermissionID)) : undefined)
      const msg = perm ? `${err.message} — faltou a permissão: ${perm}` : err.message
      line.ok = false; line.error = msg
      throw new Error(msg)
    } finally {
      this.auditLog.push(line)
      if (this.auditLog.length > 300) this.auditLog.shift()
      try { appendFileSync(this.auditFile, JSON.stringify(line) + '\n') } catch { /* sem arquivo de histórico */ }
      this.ctx.log(line.ok ? 'info' : 'warn', `Admin: ${action} — ${target}${line.ok ? '' : ` (falhou: ${line.error})`}`)
    }
  }

  // ---------- modelos de canais ----------
  private get tplFile() { return join(this.ctx.dataDir, 'admin-templates.json') }
  private loadTemplates(): void {
    try { if (existsSync(this.tplFile)) this.custom = JSON.parse(readFileSync(this.tplFile, 'utf8')) as ChannelTemplate[] } catch { this.custom = [] }
  }
  private saveTemplates(): void { writeFileSync(this.tplFile, JSON.stringify(this.custom, null, 2)) }

  // ---------- permissões: nomes ----------
  private async loadDefs(): Promise<PermDef[]> {
    if (!this.defs) {
      const list = await listPermissions(this.c)
      this.defs = list.map((p) => ({ name: p.name, description: p.description }))
      this.idToName = new Map(list.map((p) => [num(p.id), p.name]))
    }
    return this.defs
  }
  private async items(entries: Array<{ permission: { id?: unknown; name?: string }; value: number }>): Promise<PermItem[]> {
    await this.loadDefs()
    return entries.map((e) => ({ name: e.permission.name ?? this.idToName?.get(num(e.permission.id)) ?? `#${String(e.permission.id)}`, value: e.value }))
  }

  /** Canal -> propriedades da biblioteca. */
  private settings(e: ChannelEdit) {
    return {
      ...(e.topic !== undefined && { topic: e.topic }),
      ...(e.description !== undefined && { description: e.description }),
      ...(e.password !== undefined && { password: e.password }),
      ...(e.maxClients !== undefined && (e.maxClients === null ? { isMaxClientsUnlimited: true } : { maxClients: e.maxClients, isMaxClientsUnlimited: false })),
      ...(e.kind === 'permanent' && { isPermanent: true }),
      ...(e.kind === 'semi' && { isSemiPermanent: true }),
      ...(e.kind === 'temporary' && { isPermanent: false, isSemiPermanent: false })
    }
  }

  // ---------- API do painel ----------
  readonly api: AdminMethods = {
    tree: async (): Promise<AdminSnapshot> => {
      const view = this.c.view
      const channels: AdminChannel[] = [...view.channels.values()].map((ch) => ({
        id: num(ch.id), parentId: num(ch.parentID), order: num(ch.order), name: ch.name, hasPassword: ch.hasPassword,
        permanent: ch.isPermanent, semiPermanent: ch.isSemiPermanent, isDefault: ch.isDefault,
        clients: view.clientsIn(ch.id).filter((cl) => cl.type === 0).length
      }))
      return { botUid: this.session.uid, channels }
    },

    groups: async (): Promise<AdminGroup[]> => {
      const [s, ch] = await Promise.all([listServerGroups(this.c), listChannelGroups(this.c)])
      return [
        ...s.filter((g) => g.type !== 2).map((g): AdminGroup => ({ id: num(g.id), name: g.name, kind: 'server', type: g.type })),
        ...ch.filter((g) => g.type !== 2).map((g): AdminGroup => ({ id: num(g.id), name: g.name, kind: 'channel', type: g.type }))
      ]
    },

    permDefs: () => this.loadDefs(),

    channelInfo: async (cid): Promise<AdminChannelInfo> => {
      const ch = await getChannelInfo(this.c, asChannelID(cid))
      const x = ch as unknown as { description?: string; isMaxClientsUnlimited?: boolean }
      return {
        id: cid, name: ch.name, topic: ch.topic, description: x.description ?? '',
        maxClients: x.isMaxClientsUnlimited || ch.maxClients < 0 ? null : ch.maxClients,
        hasPassword: ch.hasPassword, permanent: ch.isPermanent, semiPermanent: ch.isSemiPermanent
      }
    },

    createChannel: (parentId, name, edit = {}) => this.act('Criar canal', name, async () => {
      const made = await createChannel(this.c, { name, parentID: asChannelID(parentId), isPermanent: edit.kind !== 'temporary' && edit.kind !== 'semi', ...this.settings({ ...edit, kind: edit.kind === 'temporary' ? undefined : edit.kind }) })
      return num(made)
    }),

    editChannel: (cid, edit) => this.act('Editar canal', this.channelName(cid), async () => {
      await editChannel(this.c, asChannelID(cid), { ...(edit.name !== undefined && { name: edit.name }), ...this.settings(edit) })
    }),

    deleteChannel: (cid) => this.act('Apagar canal', this.channelName(cid), () => deleteChannel(this.c, asChannelID(cid), { force: true })),

    moveChannel: (cid, parentId) => this.act('Mover canal', `${this.channelName(cid)} → ${parentId ? this.channelName(parentId) : 'raiz'}`, () => moveChannel(this.c, asChannelID(cid), asChannelID(parentId))),

    channelPerms: async (cid) => this.items(await listChannelPermissions(this.c, asChannelID(cid)) as never),

    setChannelPerm: (cid, name, value) => this.act(value === null ? 'Remover permissão de canal' : 'Definir permissão de canal', `${this.channelName(cid)}: ${name}${value === null ? '' : ` = ${value}`}`, async () => {
      if (value === null) await deleteChannelPermission(this.c, asChannelID(cid), permissionByName(name))
      else await addChannelPermission(this.c, asChannelID(cid), permissionByName(name), value)
    }),

    groupPerms: async (kind, gid) => this.items((kind === 'server' ? await listServerGroupPermissions(this.c, id(gid)) : await listChannelGroupPermissions(this.c, id(gid))) as never),

    setGroupPerm: (kind, gid, name, value) => this.act(value === null ? 'Remover permissão de cargo' : 'Definir permissão de cargo', `${gid}: ${name}${value === null ? '' : ` = ${value}`}`, async () => {
      const p = permissionByName(name)
      if (kind === 'server') {
        if (value === null) await deleteServerGroupPermission(this.c, id(gid), p)
        else await addServerGroupPermission(this.c, id(gid), p, value)
      } else if (value === null) await deleteChannelGroupPermission(this.c, id(gid), p)
      else await addChannelGroupPermission(this.c, id(gid), p, value)
    }),

    createGroup: (kind, name, copyFromId) => this.act(copyFromId ? 'Copiar cargo' : 'Criar cargo', name, async () => {
      if (kind === 'server') return num(copyFromId ? await copyServerGroup(this.c, id(copyFromId), id(0), name, GroupType.Regular) : await createServerGroup(this.c, name, GroupType.Regular))
      return num(copyFromId ? await copyChannelGroup(this.c, id(copyFromId), id(0), name, GroupType.Regular) : await createChannelGroup(this.c, name, GroupType.Regular))
    }),

    createGroupWithPerms: (kind, name, perms) => this.act('Criar cargo (preset)', name, async () => {
      const defs = new Set((await this.loadDefs()).map((d) => d.name))
      const skipped = perms.filter((p) => !defs.has(p.name)).map((p) => p.name)
      const gid = kind === 'server' ? await createServerGroup(this.c, name, GroupType.Regular) : await createChannelGroup(this.c, name, GroupType.Regular)
      let applied = 0
      for (const p of perms.filter((x) => defs.has(x.name))) {
        try {
          if (kind === 'server') await addServerGroupPermission(this.c, gid as ServerGroupID, permissionByName(p.name), p.value)
          else await addChannelGroupPermission(this.c, gid as ChannelGroupID, permissionByName(p.name), p.value)
          applied++
        } catch { skipped.push(p.name) }
      }
      return { id: num(gid), applied, skipped }
    }),

    renameGroup: (kind, gid, name) => this.act('Renomear cargo', `${gid} → ${name}`, async () => {
      if (kind === 'server') await renameServerGroup(this.c, id(gid), name)
      else await renameChannelGroup(this.c, id(gid), name)
    }),

    deleteGroup: (kind, gid) => this.act('Apagar cargo', String(gid), async () => {
      if (kind === 'server') await deleteServerGroup(this.c, id(gid), { force: true })
      else await deleteChannelGroup(this.c, id(gid), { force: true })
    }),

    onlinePeople: async (): Promise<Person[]> =>
      [...this.c.view.clients.values()]
        .filter((cl) => cl.type === 0 && cl.id !== this.c.clientID && cl.uid)
        .map((cl) => ({ dbid: num(cl.databaseID), uid: String(cl.uid), name: cl.nickname, online: true })),

    findPeople: async (query): Promise<Person[]> => {
      const q = query.trim()
      if (q.length < 2) return []
      const ids = (await findClientDatabase(this.c, q)).slice(0, 25)
      const online = new Set([...this.c.view.clients.values()].map((cl) => num(cl.databaseID)))
      const out: Person[] = []
      for (const dbid of ids) {
        const info = await getClientDatabaseInfo(this.c, dbid)
        out.push({ dbid: num(dbid), uid: String(info.uid), name: info.nickname, online: online.has(num(dbid)) })
      }
      return out
    },

    personServerGroups: async (dbid) => (await getServerGroupsByClient(this.c, id(dbid))).map((g) => num(g.id)),

    setServerGroupMember: (gid, dbid, on) => this.act(on ? 'Dar cargo' : 'Tirar cargo', `pessoa ${dbid}, cargo ${gid}`, async () => {
      if (on) await addClientToServerGroup(this.c, id(gid), id(dbid))
      else await removeClientFromServerGroup(this.c, id(gid), id(dbid))
    }),

    setChannelGroupOf: (gid, cid, dbid) => this.act('Definir cargo de canal', `pessoa ${dbid}, canal ${this.channelName(cid)}, cargo ${gid}`, () => setClientChannelGroup(this.c, id(gid), asChannelID(cid), id(dbid))),

    templates: async () => [...BUILTIN_TEMPLATES, ...this.custom],

    saveTemplate: (cid, name) => this.act('Salvar modelo', name, async () => {
      const root = await this.readNode(cid)
      this.custom.push({ id: randomUUID(), name, builtIn: false, root })
      this.saveTemplates()
    }),

    deleteTemplate: async (tid) => {
      this.custom = this.custom.filter((t) => t.id !== tid)
      this.saveTemplates()
    },

    applyTemplate: (tid, parentId, name) => this.act('Criar a partir de modelo', name, async () => {
      const tpl = [...BUILTIN_TEMPLATES, ...this.custom].find((t) => t.id === tid)
      if (!tpl) throw new Error('Modelo não encontrado')
      await this.makeNode(tpl.root, parentId, name)
    }),

    audit: async () => [...this.auditLog].reverse()
  }

  private channelName(cid: number): string {
    return this.c.view.channels.get(asChannelID(cid))?.name ?? `canal ${cid}`
  }

  /** Lê um canal e seus subcanais (propriedades e permissões) para virar modelo. */
  private async readNode(cid: number): Promise<TemplateNode> {
    const info = await this.api.channelInfo(cid)
    const perms = await this.api.channelPerms(cid).catch(() => [] as PermItem[])
    const kids = [...this.c.view.channels.values()].filter((ch) => num(ch.parentID) === cid)
    const ordered = this.sortSiblings(kids.map((k) => ({ id: num(k.id), order: num(k.order) })))
    return {
      name: info.name, topic: info.topic, description: info.description, maxClients: info.maxClients,
      kind: info.permanent ? 'permanent' : info.semiPermanent ? 'semi' : 'temporary',
      perms, children: await Promise.all(ordered.map((k) => this.readNode(k)))
    }
  }

  private sortSiblings(list: Array<{ id: number; order: number }>): number[] {
    const out: number[] = []
    let prev = 0
    for (let i = 0; i < list.length; i++) {
      const next = list.find((x) => x.order === prev && !out.includes(x.id))
      if (!next) break
      out.push(next.id); prev = next.id
    }
    for (const x of list) if (!out.includes(x.id)) out.push(x.id)
    return out
  }

  /** Cria o canal do modelo e, em sequência (para manter a ordem), os filhos. */
  private async makeNode(node: TemplateNode, parentId: number, nameOverride?: string): Promise<void> {
    const cid = num(await createChannel(this.c, {
      name: nameOverride || node.name, parentID: asChannelID(parentId), isPermanent: node.kind !== 'temporary' && node.kind !== 'semi',
      ...this.settings({ topic: node.topic, description: node.description, maxClients: node.maxClients, kind: node.kind === 'temporary' ? undefined : node.kind })
    }))
    for (const p of node.perms ?? []) await addChannelPermission(this.c, asChannelID(cid), permissionByName(p.name), p.value).catch(() => undefined)
    for (const child of node.children ?? []) await this.makeNode(child, cid)
  }
}
