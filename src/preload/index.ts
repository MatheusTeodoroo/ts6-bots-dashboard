import { contextBridge, ipcRenderer } from 'electron'
import type { Api, BotState, LogLine } from '@shared/types'

const api: Api = {
  listBots: () => ipcRenderer.invoke('bots:list'),
  createBot: (input) => ipcRenderer.invoke('bots:create', input),
  updateBot: (id, patch) => ipcRenderer.invoke('bots:update', id, patch),
  removeBot: (id) => ipcRenderer.invoke('bots:remove', id),
  startBot: (id) => ipcRenderer.invoke('bots:start', id),
  stopBot: (id) => ipcRenderer.invoke('bots:stop', id),
  pauseBot: (id) => ipcRenderer.invoke('bots:pause', id),
  resumeBot: (id) => ipcRenderer.invoke('bots:resume', id),
  skipBot: (id) => ipcRenderer.invoke('bots:skip', id),
  playBot: (id, input) => ipcRenderer.invoke('bots:play', id, input),
  removeFromQueue: (id, i) => ipcRenderer.invoke('bots:removeFromQueue', id, i),
  clearQueue: (id) => ipcRenderer.invoke('bots:clearQueue', id),
  pickAudio: () => ipcRenderer.invoke('dialog:pickAudio'),
  admin: ((method: string, ...args: unknown[]) => ipcRenderer.invoke('admin:call', method, args)) as Api['admin'],
  lyricsSearch: (id, q) => ipcRenderer.invoke('bots:lyrics', id, q),
  seekBot: (id, ms) => ipcRenderer.invoke('bots:seek', id, ms),
  siteControl: (id, action) => ipcRenderer.invoke('bots:site', id, action),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  listUsers: () => ipcRenderer.invoke('users:list'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  getLogs: () => ipcRenderer.invoke('logs:get'),
  onBots: (cb) => {
    const h = (_: unknown, bots: BotState[]) => cb(bots)
    ipcRenderer.on('bots:changed', h)
    return () => ipcRenderer.removeListener('bots:changed', h)
  },
  onLog: (cb) => {
    const h = (_: unknown, line: LogLine) => cb(line)
    ipcRenderer.on('logs:line', h)
    return () => ipcRenderer.removeListener('logs:line', h)
  }
}
contextBridge.exposeInMainWorld('api', api)
