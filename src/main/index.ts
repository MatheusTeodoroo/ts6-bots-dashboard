import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, Tray, nativeImage } from 'electron'
import { BotManager } from './bots/botManager'
import { MediaHost } from './media/host'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

// Mostra os IPs locais reais nos candidatos ICE: sem isso, quem assiste da mesma rede/PC
// não consegue resolver os nomes .local (mDNS) e a conexão fica em "conectando".
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')

let media: MediaHost
let manager: BotManager

function createWindow(): void {
  win = new BrowserWindow({
    width: 1100, height: 720, minWidth: 820, minHeight: 520,
    backgroundColor: '#0f1115', title: 'TS6 Bots',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true }
  })
  win.setMenuBarVisibility(false)
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  // Fechar a janela só esconde: os bots seguem rodando na bandeja.
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win?.hide() } })
}

function createTray(): void {
  tray = new Tray(nativeImage.createEmpty())
  tray.setToolTip('TS6 Bots')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir painel', click: () => win?.show() },
    { label: 'Sair e desligar bots', click: () => app.quit() }
  ]))
  tray.on('click', () => win?.show())
}

function registerIpc(): void {
  ipcMain.handle('admin:call', (_e, method, args) => manager.admin(method, args ?? []))
  ipcMain.handle('bots:lyrics', (_e, id, q) => manager.lyricsSearch(id, q))
  ipcMain.handle('bots:seek', (_e, id, ms) => manager.seek(id, ms))
  ipcMain.handle('bots:site', (_e, id, action) => manager.siteControl(id, action))
  ipcMain.handle('bots:list', () => manager.list())
  ipcMain.handle('bots:create', (_e, input) => manager.create(input))
  ipcMain.handle('bots:update', (_e, id, patch) => manager.update(id, patch))
  ipcMain.handle('bots:remove', (_e, id) => manager.remove(id))
  ipcMain.handle('bots:start', (_e, id) => manager.start(id))
  ipcMain.handle('bots:stop', (_e, id) => manager.stop(id))
  ipcMain.handle('bots:pause', (_e, id) => manager.pause(id))
  ipcMain.handle('bots:resume', (_e, id) => manager.resume(id))
  ipcMain.handle('bots:skip', (_e, id) => manager.skip(id))
  ipcMain.handle('bots:play', (_e, id, input) => manager.play(id, input))
  ipcMain.handle('bots:removeFromQueue', (_e, id, i) => manager.removeFromQueue(id, i))
  ipcMain.handle('bots:clearQueue', (_e, id) => manager.clearQueue(id))
  ipcMain.handle('dialog:pickAudio', async () => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Áudio e vídeo', extensions: ['mp3', 'flac', 'wav', 'ogg', 'opus', 'm4a', 'aac', 'mp4', 'mkv', 'webm'] }]
    })
    return r.canceled ? [] : r.filePaths
  })
  ipcMain.handle('settings:get', () => manager.getSettings())
  ipcMain.handle('settings:save', (_e, s) => manager.saveSettings(s))
  ipcMain.handle('users:list', () => manager.listUsers())
  ipcMain.handle('logs:get', () => manager.getLogs())
  manager.on('bots', (bots) => win?.webContents.send('bots:changed', bots))
  manager.on('log', (line) => win?.webContents.send('logs:line', line))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => win?.show())
  app.whenReady().then(() => {
    media = new MediaHost()
    manager = new BotManager(join(app.getPath('userData'), 'state.json'), app.getPath('userData'), media)
    registerIpc(); createWindow(); createTray() })
  app.on('before-quit', (e) => {
    if (quitting) return
    quitting = true; e.preventDefault();
    (manager ? manager.stopAll().then(() => media.dispose()) : Promise.resolve()).finally(() => app.quit())
  })
}
