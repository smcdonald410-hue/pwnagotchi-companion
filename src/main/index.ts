import { app, BrowserWindow, dialog, nativeImage, shell } from 'electron'
import { join } from 'path'
import { checkAppUpdate } from './appUpdates'
import { registerIpcHandlers } from './ipc'
import { DeviceManager } from './device/DeviceManager'
import { DesktopStore } from './DesktopStore'

let appUpdateCheckStarted = false

function createWindow(): void {
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, 'build', 'icon.png')
    : join(__dirname, '../../build/icon.png')

  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    icon: nativeImage.createFromPath(iconPath),
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#101418',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  win.on('ready-to-show', () => {
    win.show()
    if (app.isPackaged && !appUpdateCheckStarted) {
      appUpdateCheckStarted = true
      void checkAppUpdate(app.getVersion()).then(async (release) => {
        if (!release || win.isDestroyed()) return
        const result = await dialog.showMessageBox(win, {
          type: 'info',
          title: 'App update available',
          message: `Pwnagotchi Companion ${release.version} is available.`,
          detail: 'Open the GitHub release page to review and download the update.',
          buttons: ['Open release page', 'Later'],
          defaultId: 0,
          cancelId: 1,
          noLink: true
        })
        if (result.response === 0) await shell.openExternal(release.url)
      }).catch((error: unknown) => console.error('App update check failed:', error))
    }
  })

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  const knownHostsPath = join(app.getPath('userData'), 'known_hosts.json')
  registerIpcHandlers(new DeviceManager(knownHostsPath), new DesktopStore(join(app.getPath('userData'), 'companion-settings.json')))
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
