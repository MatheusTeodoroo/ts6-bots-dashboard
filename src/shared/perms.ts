import type { AppSettings, Perm } from './types'

/** Qual permissão cada comando de chat exige. Comandos desconhecidos são ignorados. */
const CMD_PERM: Record<string, Perm> = {
  play: 'play', p: 'play', add: 'play',
  pause: 'control', resume: 'control', unpause: 'control', skip: 'control', next: 'control', stop: 'control',
  vol: 'volume', volume: 'volume',
  seek: 'seek', goto: 'seek', ff: 'seek', rw: 'seek',
  np: 'info', queue: 'info', q: 'info'
}

export const permForCommand = (cmd: string): Perm | undefined => CMD_PERM[cmd.toLowerCase()]

/** Quem está na lista usa as permissões da própria regra; os demais, as padrão. */
export function can(settings: AppSettings, uid: string, perm: Perm): boolean {
  const rule = settings.users.find((u) => u.uid === uid)
  return (rule ? rule.perms : settings.defaultPerms).includes(perm)
}
