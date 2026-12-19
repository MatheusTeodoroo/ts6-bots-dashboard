import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { BrowserWindow, ipcMain } from 'electron'
import { MediaProxy } from './proxy'

/**
 * Janela escondida que roda o WebRTC (RTCPeerConnection só existe no Chromium).
 * O processo principal cuida do TeamSpeak e conversa com ela por IPC.
 */
export class MediaHost extends EventEmitter {
  private win?: BrowserWindow
  private loading?: Promise<void>
  private seq = 0
  private waiting = new Map<number, { ok(v: unknown): void; fail(e: Error): void }>()
  readonly proxy = new MediaProxy()

  constructor() {
    super()
    this.proxy.onLog = (m) => this.emit('log', m)
    ipcMain.on('host:reply', (e, id: number, ok: boolean, value: unknown) => {
      if (e.sender !== this.win?.webContents) return
      const w = this.waiting.get(id)
      if (!w) return
      this.waiting.delete(id)
      if (ok) w.ok(value); else w.fail(new Error(String(value)))
    })
    ipcMain.on('host:event', (e, name: string, payload: unknown) => {
      if (e.sender === this.win?.webContents) this.emit(name, payload)
    })
  }

  private ensure(): Promise<void> {
    if (this.loading) return this.loading
    const win = new BrowserWindow({
      show: false, width: 1280, height: 720,
      webPreferences: {
        preload: join(__dirname, '../preload/host.js'), sandbox: true, contextIsolation: true,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required'
      }
    })
    win.webContents.setAudioMuted(true) // o PC não toca o que está sendo transmitido
    win.on('closed', () => { this.win = undefined; this.loading = undefined })
    this.win = win
    this.loading = (process.env.ELECTRON_RENDERER_URL
      ? win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/host.html`)
      : win.loadFile(join(__dirname, '../renderer/host.html')))
    return this.loading
  }

  async call<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
    await this.ensure()
    const id = ++this.seq
    return new Promise<T>((ok, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(id); fail(new Error(`Tempo esgotado em ${method}`)) }, 30_000)
      this.waiting.set(id, {
        ok: (v) => { clearTimeout(timer); ok(v as T) },
        fail: (e) => { clearTimeout(timer); fail(e) }
      })
      this.win!.webContents.send('host:call', id, method, args)
    })
  }

  sendFrame(botId: string, jpeg: Buffer): void {
    this.win?.webContents.send('host:frame', botId, jpeg)
  }

  async dispose(): Promise<void> {
    this.win?.destroy()
    await this.proxy.dispose()
  }
}
