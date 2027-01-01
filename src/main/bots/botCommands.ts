/** `!ligar`, `!desligar` e `!bots`: um bot que está no canal chama ou dispensa os outros. */
import { can } from '@shared/perms'
import type { AppSettings, BotKind, BotState } from '@shared/types'
import type { ChatMessage } from './ts6Session'

export interface BotControl {
  settings: AppSettings
  list(): BotState[]
  /** Liga (ou, se já estiver ligado, só leva) o bot para o canal, sem mudar o canal salvo. */
  summon(id: string, channel: string): Promise<void>
  stop(id: string): Promise<void>
  log(message: string): void
}

/** Outras formas de chamar um tipo de bot, além do nome dele. O Admin fica de fora de propósito. */
const ALIAS: Record<string, BotKind> = {
  musica: 'media', music: 'media', radio: 'radio', youtube: 'screen', video: 'screen', tela: 'site', site: 'site'
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const isOn = (b: BotState) => b.status === 'online' || b.status === 'connecting'

/** Primeiro pelo nome, depois pelo tipo; entre vários, o que ainda está no estado oposto ao pedido. */
export function findBot(bots: BotState[], wanted: string, turningOn: boolean): BotState | undefined {
  const q = plain(wanted)
  if (!q) return undefined
  const usable = bots.filter((b) => b.kind !== 'admin')
  let found = usable.filter((b) => plain(b.name) === q)
  if (!found.length) found = usable.filter((b) => plain(b.name).includes(q))
  if (!found.length && ALIAS[q]) found = usable.filter((b) => b.kind === ALIAS[q])
  return found.find((b) => isOn(b) !== turningOn) ?? found[0]
}

/** Vários bots no mesmo canal ouvem a mesma frase: só o primeiro a entregar é atendido. */
const recent = new Map<string, number>()
const DUPLICATE_MS = 3000

/** Devolve true se a mensagem era um destes comandos (o bot que ouviu não faz mais nada com ela). */
export function handleBotCommand(m: ChatMessage, control: BotControl, now = Date.now()): boolean {
  const [word, ...rest] = m.text.trim().split(/\s+/)
  const cmd = word.toLowerCase()
  if (cmd !== '!ligar' && cmd !== '!desligar' && cmd !== '!bots') return false
  const key = `${m.uid}|${m.text.trim().toLowerCase()}`
  if (now - (recent.get(key) ?? -Infinity) < DUPLICATE_MS) return true
  recent.set(key, now)
  void run(cmd, rest.join(' '), m, control).catch((e: Error) => m.reply(e.message).catch(() => undefined))
  return true
}

async function run(cmd: string, arg: string, m: ChatMessage, control: BotControl): Promise<void> {
  if (!can(control.settings, m.uid, cmd === '!bots' ? 'info' : 'bots')) {
    control.log(`${m.name} tentou ${cmd} sem permissão`)
    await m.reply(`Você não tem permissão para usar ${cmd}`)
    return
  }
  const bots = control.list().filter((b) => b.kind !== 'admin')
  if (cmd === '!bots') {
    await m.reply(bots.map((b) => `${b.name}: ${isOn(b) ? 'ligado' : 'desligado'}`).join(' · ') || 'Nenhum bot criado no painel.')
    return
  }
  const on = cmd === '!ligar'
  const bot = findBot(bots, arg, on)
  if (!bot) {
    await m.reply(`Uso: ${cmd} <bot>. Disponíveis: ${bots.map((b) => b.name).join(', ') || 'nenhum'}`)
    return
  }
  control.log(`${m.name} pediu ${cmd} ${bot.name}`)
  if (on) {
    await control.summon(bot.id, m.channel)
    const after = control.list().find((b) => b.id === bot.id)
    await m.reply(after?.status === 'error' ? `Não consegui ligar ${bot.name}: ${after.error}` : `${bot.name} está no canal`)
  } else if (!isOn(bot)) {
    await m.reply(`${bot.name} já está desligado`)
  } else {
    // Responde antes: o bot desligado pode ser justamente o que está respondendo.
    await m.reply(`Desligando ${bot.name}`)
    await control.stop(bot.id)
  }
}
