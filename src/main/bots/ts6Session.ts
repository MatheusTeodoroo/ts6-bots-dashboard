import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { asChannelID, moveClient, sendChannelMessage, sendPrivateMessage, updateClient } from '@honeybbq/teamspeak'
import { Client, generateIdentity, parseIdentity, defaultClientShouldRetry, type Identity } from '@honeybbq/teamspeak/client'
import type { ConnectedUser } from '@shared/types'
import type { DriverContext } from './driver'

export interface ChatMessage {
  text: string
  /** Identidade (UID) de quem escreveu — usada para listas de permitidos. */
  uid: string
  name: string
  /** true se veio por mensagem privada. */
  isPrivate: boolean
  /** Canal de quem escreveu. */
  channel: string
  /** Responde no mesmo lugar em que a mensagem chegou. */
  reply(text: string): Promise<void>
}

/** Nível de segurança da identidade; 8 é o padrão exigido pelos servidores TS6. */
const IDENTITY_LEVEL = 8

/**
 * Uma conexão de voz com o servidor TS6. Cada bot tem uma identidade própria,
 * guardada em disco para que ele seja sempre o "mesmo usuário".
 */
export class Ts6Session {
  client!: Client

  /** `key` separa as identidades (uma por conexão); sem `nick`/`channel`, vale a configuração do bot. */
  constructor(
    private ctx: DriverContext,
    private onChat: (m: ChatMessage) => void,
    private opts: { key?: string; nick?: string; channel?: string } = {}
  ) {}

  get channel(): string { return this.opts.channel ?? this.ctx.config.channel }

  private async loadIdentity(): Promise<Identity> {
    const dir = join(this.ctx.dataDir, 'identities')
    const file = join(dir, `${this.opts.key ?? this.ctx.config.id}.txt`)
    if (existsSync(file)) return parseIdentity(readFileSync(file, 'utf8').trim())
    this.ctx.log('info', `Gerando identidade (nível ${IDENTITY_LEVEL}); pode levar alguns segundos…`)
    const identity = await generateIdentity(IDENTITY_LEVEL)
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, identity.export())
    return identity
  }

  async connect(): Promise<void> {
    const { host, port, password } = this.ctx.server
    const identity = await this.loadIdentity()
    this.client = new Client(identity, `${host}:${port}`, this.opts.nick ?? this.ctx.config.name, {
      serverPassword: password || undefined,
      defaultChannel: this.channel || undefined,
      reconnect: { shouldRetry: defaultClientShouldRetry }
    })
    this.client.on('disconnected', ({ error, willReconnect }) =>
      this.ctx.log(error ? 'warn' : 'info', `Desconectado${error ? `: ${error.message}` : ''}${willReconnect ? ' (reconectando)' : ''}`))
    this.client.on('connected', ({ reconnected }) => {
      this.ctx.log('info', reconnected ? 'Reconectado ao servidor' : 'Conectado ao servidor')
    })
    this.client.on('textMessage', (e) => {
      if (e.invokerID === this.client.clientID) return
      // targetMode: 1 = privada, 2 = canal, 3 = servidor
      if (e.targetMode !== 1 && e.targetMode !== 2) return
      const isPrivate = e.targetMode === 1
      const view = this.client.view
      const channelOf = (id: typeof e.invokerID) => view.channels.get(view.clients.get(id)?.channelID as never)?.name
      const message: ChatMessage = {
        text: e.message, uid: String(e.invokerUID), name: e.invokerName, isPrivate,
        // Quem fala no canal está no mesmo canal deste bot, mesmo que a visão ainda não o tenha.
        channel: channelOf(e.invokerID) ?? channelOf(this.client.clientID) ?? '',
        reply: (text) => isPrivate ? sendPrivateMessage(this.client, e.invokerID, text) : sendChannelMessage(this.client, text)
      }
      if (!this.ctx.botCommand?.(message)) this.onChat(message)
    })
    await this.client.connect({ signal: AbortSignal.timeout(20_000) })
    await this.client.view.whenReady()
  }

  /** Quem esta conexão enxerga no servidor (só pessoas, sem a própria conexão). */
  listUsers(): ConnectedUser[] {
    const view = this.client.view
    const out: ConnectedUser[] = []
    for (const c of view.clients.values()) {
      if (c.type !== 0 || c.id === this.client.clientID || !c.uid) continue
      out.push({ uid: String(c.uid), name: c.nickname, channel: view.channels.get(c.channelID)?.name ?? '' })
    }
    return out
  }

  get uid(): string { return String(this.client.uid) }

  async moveToChannel(name: string): Promise<void> {
    const wanted = name.trim().toLowerCase()
    if (!wanted) return
    const ch = [...this.client.view.channels.values()].find((c) => c.name.toLowerCase() === wanted)
    if (!ch) { this.ctx.log('warn', `Canal "${name}" não encontrado`); return }
    if (this.client.view.clients.get(this.client.clientID)?.channelID === ch.id) return
    await moveClient(this.client, this.client.clientID, asChannelID(Number(ch.id)))
    this.ctx.log('info', `Movido para o canal "${ch.name}"`)
  }

  async setNickname(nickname: string): Promise<void> {
    await updateClient(this.client, { nickname })
  }

  async disconnect(): Promise<void> {
    await this.client?.disconnect().catch(() => undefined)
  }
}
