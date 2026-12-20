/** Tipos e dados compartilhados do bot Admin (aba "Servidor"). */

export type GroupKind = 'server' | 'channel'

/** Canal como aparece na árvore (lido da visão local do bot, sem comandos ao servidor). */
export interface AdminChannel {
  id: number
  parentId: number
  /** Id do canal irmão que vem antes (0 = primeiro). */
  order: number
  name: string
  hasPassword: boolean
  permanent: boolean
  semiPermanent: boolean
  isDefault: boolean
  clients: number
}

export interface AdminChannelInfo {
  id: number
  name: string
  topic: string
  description: string
  maxClients: number | null
  hasPassword: boolean
  permanent: boolean
  semiPermanent: boolean
}

export interface ChannelEdit {
  name?: string
  topic?: string
  description?: string
  /** null = sem limite. */
  maxClients?: number | null
  /** string = define a senha; '' = remove. */
  password?: string
  kind?: 'permanent' | 'semi' | 'temporary'
}

export interface AdminGroup { id: number; name: string; kind: GroupKind; /** 0 = modelo, 1 = comum */ type: number }

export interface PermItem { name: string; value: number }
export interface PermDef { name: string; description: string }

export interface Person { dbid: number; uid: string; name: string; online: boolean }

export interface AdminSnapshot {
  /** UID do bot Admin: é ele que se coloca no cargo "Bot Admin". */
  botUid: string
  channels: AdminChannel[]
}

export interface AuditLine { ts: number; action: string; target: string; ok: boolean; error?: string }

export interface TemplateNode {
  name: string
  topic?: string
  description?: string
  maxClients?: number | null
  kind?: 'permanent' | 'semi' | 'temporary'
  perms?: PermItem[]
  children?: TemplateNode[]
}
export interface ChannelTemplate { id: string; name: string; builtIn: boolean; root: TemplateNode }

/** Tudo o que a aba Servidor pede ao bot Admin (cada método vira uma ação auditada). */
export interface AdminMethods {
  tree(): Promise<AdminSnapshot>
  groups(): Promise<AdminGroup[]>
  permDefs(): Promise<PermDef[]>
  channelInfo(id: number): Promise<AdminChannelInfo>
  createChannel(parentId: number, name: string, edit?: ChannelEdit): Promise<number>
  editChannel(id: number, edit: ChannelEdit): Promise<void>
  deleteChannel(id: number): Promise<void>
  moveChannel(id: number, parentId: number): Promise<void>
  channelPerms(id: number): Promise<PermItem[]>
  setChannelPerm(id: number, name: string, value: number | null): Promise<void>
  groupPerms(kind: GroupKind, id: number): Promise<PermItem[]>
  setGroupPerm(kind: GroupKind, id: number, name: string, value: number | null): Promise<void>
  createGroup(kind: GroupKind, name: string, copyFromId?: number): Promise<number>
  createGroupWithPerms(kind: GroupKind, name: string, perms: PermItem[]): Promise<{ id: number; applied: number; skipped: string[] }>
  renameGroup(kind: GroupKind, id: number, name: string): Promise<void>
  deleteGroup(kind: GroupKind, id: number): Promise<void>
  onlinePeople(): Promise<Person[]>
  findPeople(query: string): Promise<Person[]>
  personServerGroups(dbid: number): Promise<number[]>
  setServerGroupMember(groupId: number, dbid: number, on: boolean): Promise<void>
  setChannelGroupOf(groupId: number, channelId: number, dbid: number): Promise<void>
  templates(): Promise<ChannelTemplate[]>
  saveTemplate(channelId: number, name: string): Promise<void>
  deleteTemplate(id: string): Promise<void>
  applyTemplate(id: string, parentId: number, name: string): Promise<void>
  audit(): Promise<AuditLine[]>
}
export type AdminMethodName = keyof AdminMethods
export const ADMIN_METHODS: AdminMethodName[] = [
  'tree', 'groups', 'permDefs', 'channelInfo', 'createChannel', 'editChannel', 'deleteChannel', 'moveChannel',
  'channelPerms', 'setChannelPerm', 'groupPerms', 'setGroupPerm', 'createGroup', 'createGroupWithPerms', 'renameGroup', 'deleteGroup',
  'onlinePeople', 'findPeople', 'personServerGroups', 'setServerGroupMember', 'setChannelGroupOf',
  'templates', 'saveTemplate', 'deleteTemplate', 'applyTemplate', 'audit'
]

/** Lista resumida de permissões, com nome claro. Só aparecem as que o servidor realmente tem. */
export interface CatalogEntry { name: string; label: string; group: string }
const c = (group: string, rows: Array<[string, string]>): CatalogEntry[] => rows.map(([name, label]) => ({ name, label, group }))
export const PERM_CATALOG: CatalogEntry[] = [
  ...c('Entrar e falar', [
    ['b_channel_join_permanent', 'Entrar em canais permanentes'],
    ['b_channel_join_semi_permanent', 'Entrar em canais semipermanentes'],
    ['b_channel_join_temporary', 'Entrar em canais temporários'],
    ['b_channel_join_ignore_password', 'Entrar em canais ignorando a senha'],
    ['b_channel_join_ignore_maxclients', 'Entrar em canais lotados'],
    ['i_channel_join_power', 'Poder para entrar (nível)'],
    ['i_client_talk_power', 'Poder de fala (nível)'],
    ['b_client_is_priority_speaker', 'Orador prioritário'],
    ['b_client_use_channel_commander', 'Usar comandante de canal']
  ]),
  ...c('Criar canais', [
    ['b_channel_create_permanent', 'Criar canais permanentes'],
    ['b_channel_create_semi_permanent', 'Criar canais semipermanentes'],
    ['b_channel_create_temporary', 'Criar canais temporários'],
    ['b_channel_create_child', 'Criar subcanais'],
    ['b_channel_create_with_topic', 'Criar já com tópico'],
    ['b_channel_create_with_description', 'Criar já com descrição'],
    ['b_channel_create_with_password', 'Criar já com senha'],
    ['b_channel_create_with_maxclients', 'Criar já com limite de pessoas']
  ]),
  ...c('Editar canais', [
    ['b_channel_modify_name', 'Renomear canais'],
    ['b_channel_modify_topic', 'Mudar o tópico'],
    ['b_channel_modify_description', 'Mudar a descrição'],
    ['b_channel_modify_password', 'Mudar a senha'],
    ['b_channel_modify_maxclients', 'Mudar o limite de pessoas'],
    ['b_channel_modify_parent', 'Mover canais'],
    ['b_channel_modify_make_permanent', 'Tornar permanente'],
    ['b_channel_modify_make_temporary', 'Tornar temporário'],
    ['i_channel_modify_power', 'Poder para editar canais (nível)'],
    ['i_channel_permission_modify_power', 'Poder para editar permissões de canal (nível)']
  ]),
  ...c('Apagar canais', [
    ['b_channel_delete_permanent', 'Apagar canais permanentes'],
    ['b_channel_delete_semi_permanent', 'Apagar canais semipermanentes'],
    ['b_channel_delete_temporary', 'Apagar canais temporários'],
    ['b_channel_delete_flag_force', 'Apagar mesmo com gente dentro'],
    ['i_channel_delete_power', 'Poder para apagar canais (nível)']
  ]),
  ...c('Pessoas', [
    ['i_client_move_power', 'Mover pessoas (nível)'],
    ['i_client_kick_from_channel_power', 'Expulsar do canal (nível)'],
    ['i_client_kick_from_server_power', 'Expulsar do servidor (nível)'],
    ['i_client_ban_power', 'Banir (nível)'],
    ['b_client_channel_textmessage_send', 'Mandar mensagem no canal'],
    ['b_client_server_textmessage_send', 'Mandar mensagem no servidor'],
    ['i_client_private_textmessage_power', 'Mensagem privada (nível)'],
    ['b_client_ignore_antiflood', 'Ignorar a proteção contra flood'],
    ['b_virtualserver_client_list', 'Ver quem está conectado'],
    ['b_virtualserver_client_dblist', 'Ver o histórico de pessoas'],
    ['b_virtualserver_client_dbsearch', 'Buscar pessoas no histórico'],
    ['b_virtualserver_client_dbinfo', 'Ver dados de uma pessoa']
  ]),
  ...c('Cargos', [
    ['b_virtualserver_servergroup_list', 'Ver cargos de servidor'],
    ['b_virtualserver_servergroup_permission_list', 'Ver permissões dos cargos de servidor'],
    ['b_virtualserver_servergroup_client_list', 'Ver quem tem cada cargo de servidor'],
    ['b_virtualserver_servergroup_create', 'Criar cargos de servidor'],
    ['b_virtualserver_servergroup_delete', 'Apagar cargos de servidor'],
    ['b_virtualserver_channelgroup_list', 'Ver cargos de canal'],
    ['b_virtualserver_channelgroup_permission_list', 'Ver permissões dos cargos de canal'],
    ['b_virtualserver_channelgroup_create', 'Criar cargos de canal'],
    ['b_virtualserver_channelgroup_delete', 'Apagar cargos de canal'],
    ['i_group_modify_power', 'Poder para editar cargos (nível)'],
    ['i_group_member_add_power', 'Poder para dar cargo (nível)'],
    ['i_group_member_remove_power', 'Poder para tirar cargo (nível)']
  ])
]

/** O que o cargo "Bot Admin" precisa ter para o painel funcionar por inteiro (níveis sugeridos). */
export const ADMIN_BOT_PERMS: PermItem[] = [
  ...['b_channel_create_permanent', 'b_channel_create_semi_permanent', 'b_channel_create_temporary', 'b_channel_create_child',
    'b_channel_create_with_topic', 'b_channel_create_with_description', 'b_channel_create_with_password', 'b_channel_create_with_maxclients',
    'b_channel_create_modify_with_codec_opusvoice', 'b_channel_create_modify_with_codec_opusmusic', 'b_channel_create_with_sortorder', 'b_channel_create_with_default',
    'b_channel_modify_name', 'b_channel_modify_topic', 'b_channel_modify_description', 'b_channel_modify_password', 'b_channel_modify_maxclients',
    'b_channel_modify_parent', 'b_channel_modify_make_permanent', 'b_channel_modify_make_temporary',
    'b_channel_delete_permanent', 'b_channel_delete_semi_permanent', 'b_channel_delete_temporary', 'b_channel_delete_flag_force',
    'b_virtualserver_client_list', 'b_virtualserver_client_dblist', 'b_virtualserver_client_dbsearch', 'b_virtualserver_client_dbinfo',
    'b_virtualserver_servergroup_list', 'b_virtualserver_servergroup_permission_list', 'b_virtualserver_servergroup_client_list',
    'b_virtualserver_servergroup_create', 'b_virtualserver_servergroup_delete',
    'b_virtualserver_channelgroup_list', 'b_virtualserver_channelgroup_permission_list', 'b_virtualserver_channelgroup_create',
    'b_virtualserver_channelgroup_delete', 'b_group_is_permanent', 'b_client_ignore_antiflood', 'b_client_use_reserved_slot',
    'b_channel_join_permanent', 'b_channel_join_semi_permanent', 'b_channel_join_temporary', 'b_channel_info_view', 'b_client_info_view'].map((name) => ({ name, value: 1 })),
  ...['i_client_max_idletime', 'i_client_talk_power', 'i_channel_max_depth', 'i_channel_modify_power', 'i_channel_delete_power', 'i_channel_permission_modify_power', 'i_group_modify_power',
    'i_group_member_add_power', 'i_group_member_remove_power'].map((name) => ({ name, value: 75 }))
]

/** Cargo para os outros bots (música, vídeo, site): entram, falam e escrevem, sem nenhum poder de administração. */
export const REGULAR_BOT_PRESET_NAME = 'Bots'
export const REGULAR_BOT_PERMS: PermItem[] = [
  ...['b_group_is_permanent', 'b_channel_join_permanent', 'b_channel_join_semi_permanent', 'b_channel_join_temporary',
    'b_channel_info_view', 'b_client_info_view', 'b_client_channel_textmessage_send', 'b_client_ignore_antiflood',
    'b_client_use_reserved_slot', 'b_channel_create_modify_with_codec_opusmusic', 'b_channel_create_modify_with_codec_opusvoice',
    'b_client_use_channel_commander'].map((name) => ({ name, value: 1 })),
  { name: 'i_client_talk_power', value: 75 },
  { name: 'i_client_private_textmessage_power', value: 75 },
  { name: 'i_client_max_idletime', value: 999999 }
]
