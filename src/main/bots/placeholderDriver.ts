import type { BotDriver, DriverContext } from './driver'

/**
 * Driver provisório: NÃO conecta ao TeamSpeak. Existe só para o painel funcionar
 * enquanto os drivers reais (protocolo de voz TS6) não estão prontos.
 */
export class PlaceholderDriver implements BotDriver {
  private timer?: NodeJS.Timeout
  constructor(private ctx: DriverContext) {}

  async start(): Promise<void> {
    const { host, port } = this.ctx.server
    this.ctx.log('warn', `Driver provisório: não conecta de verdade a ${host}:${port}`)
    this.timer = setTimeout(() => this.ctx.setOnline(), 500)
  }
  async stop(): Promise<void> {
    clearTimeout(this.timer)
  }
  async moveToChannel(channel: string): Promise<void> {
    this.ctx.log('info', `(provisório) mover para o canal "${channel}"`)
  }
  async setVolume(volume: number): Promise<void> {
    this.ctx.log('info', `(provisório) volume ${volume}`)
  }
}
