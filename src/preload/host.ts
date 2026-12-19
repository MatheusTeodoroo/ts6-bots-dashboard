import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('host', {
  onCall: (cb: (id: number, method: string, args: unknown[]) => void) =>
    ipcRenderer.on('host:call', (_e, id, method, args) => cb(id, method, args)),
  onFrame: (cb: (botId: string, jpeg: Uint8Array) => void) =>
    ipcRenderer.on('host:frame', (_e, botId, jpeg) => cb(botId, jpeg)),
  reply: (id: number, ok: boolean, value: unknown) => ipcRenderer.send('host:reply', id, ok, value),
  emit: (name: string, payload: unknown) => ipcRenderer.send('host:event', name, payload)
})
