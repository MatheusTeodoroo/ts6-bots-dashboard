import type { ChannelTemplate } from '@shared/admin'

/** Modelos que já vêm no app. O nome do canal raiz é escolhido na hora de criar. */
export const BUILTIN_TEMPLATES: ChannelTemplate[] = [
  {
    id: 'builtin-category', name: 'Categoria com lobby e 3 salas', builtIn: true,
    root: { name: 'Categoria', kind: 'permanent', children: [
      { name: 'Lobby', kind: 'permanent' }, { name: 'Sala 1', kind: 'permanent' }, { name: 'Sala 2', kind: 'permanent' }, { name: 'Sala 3', kind: 'permanent' }
    ] }
  },
  {
    id: 'builtin-duo', name: 'Sala de 2 pessoas', builtIn: true,
    root: { name: 'Sala', kind: 'permanent', maxClients: 2 }
  },
  {
    id: 'builtin-game', name: 'Jogo: 5 salas de 5 pessoas', builtIn: true,
    root: { name: 'Jogo', kind: 'permanent', children: [1, 2, 3, 4, 5].map((n) => ({ name: `Time ${n}`, kind: 'permanent' as const, maxClients: 5 })) }
  }
]
