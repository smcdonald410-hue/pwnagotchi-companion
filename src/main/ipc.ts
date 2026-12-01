import { ipcMain, dialog, shell } from 'electron'
import { IPC, type ConfigChange, type ConnectionTarget, type DeviceMode, type DeviceArchitecture } from '../shared/types'
import { checkDeviceUpdates, releaseUrl } from './deviceUpdates'
import type { DeviceService } from './device/DeviceService'
import { DesktopStore } from './DesktopStore'
import { openSetupLink, launchImager, selectImage } from './desktopActions'
import { connectionDiagnostics } from './connectionDiagnostics'
import { readFile, stat, writeFile } from 'fs/promises'
import { basename } from 'path'

export function registerIpcHandlers(service: DeviceService, store: DesktopStore): void {
  ipcMain.handle(IPC.connect, (_e, target: ConnectionTarget) => service.connect(target))
  ipcMain.handle(IPC.disconnect, () => service.disconnect())
  ipcMain.handle(IPC.getStatus, () => service.getStatus())
  ipcMain.handle(IPC.getHealth, () => service.getHealth())
  ipcMain.handle(IPC.getConfig, () => service.getConfig())
  ipcMain.handle(IPC.getPlugins, () => service.getPlugins())
  ipcMain.handle(IPC.getStorePlugins, () => service.getStorePlugins())
  ipcMain.handle(IPC.changeStorePlugin, (_e, action: 'install' | 'uninstall', name: string) => service.changeStorePlugin(action, name))
  ipcMain.handle(IPC.previewPlugin, (_e, name: string, text: string) => service.previewPlugin(name, text))
  ipcMain.handle(IPC.previewChanges, (_e, changes: ConfigChange[]) => service.previewChanges(changes))
  ipcMain.handle(IPC.applyChanges, (_e, changes: ConfigChange[]) => service.applyChanges(changes))
  ipcMain.handle(IPC.createBackup, () => service.createBackup())
  ipcMain.handle(IPC.listBackups, () => service.listBackups())
  ipcMain.handle(IPC.restoreBackup, (_e, id: string) => service.restoreBackup(id))
  ipcMain.handle(IPC.setMode, (_e, mode: DeviceMode) => service.setMode(mode))
  ipcMain.handle(IPC.getDisplay, () => service.getDisplay())
  ipcMain.handle(IPC.listHandshakes, () => service.listHandshakes())
  ipcMain.handle(IPC.downloadHandshakes, async (_e, ids: unknown) => {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 10000 ||
      ids.some((id) => typeof id !== 'string' || !id || id.length > 4096 || id.includes('\0')) ||
      new Set(ids).size !== ids.length) throw new Error('Invalid capture selection')
    const result = await dialog.showOpenDialog({ title: 'Choose a folder for capture downloads', properties: ['openDirectory', 'createDirectory'] })
    if (result.canceled || !result.filePaths[0]) return null
    return service.downloadHandshakes(ids, result.filePaths[0])
  })
  ipcMain.handle(IPC.readHandshake, (_e, id: string) => service.readHandshake(id))
  ipcMain.handle(IPC.getWpaSecStatus, () => service.getWpaSecStatus())
  ipcMain.handle(IPC.checkDeviceUpdates, async (_e, architecture: DeviceArchitecture) => {
    const status = await service.getStatus()
    if (!status.connected || !status.info) throw new Error('Connect to a device before checking updates')
    return checkDeviceUpdates(status.info.version, architecture)
  })
  ipcMain.handle(IPC.openDeviceRelease, (_e, version: string) => shell.openExternal(releaseUrl(version)))
  ipcMain.handle(IPC.openDeviceWebUi, (_e, ui: unknown) => {
    if (ui !== 'pwnagotchi' && ui !== 'bettercap') throw new Error('Unknown device web UI')
    return shell.openExternal(service.getWebUiUrl(ui))
  })
  ipcMain.handle(IPC.diagnostics, async (_e, target?: ConnectionTarget) => {
    if (target) return connectionDiagnostics(target)
    return service.diagnostics()
  })
  ipcMain.handle(IPC.listProfiles, () => store.listProfiles())
  ipcMain.handle(IPC.saveProfile, (_e, value: unknown) => store.saveProfile(value))
  ipcMain.handle(IPC.deleteProfile, (_e, id: string) => store.deleteProfile(id))
  ipcMain.handle(IPC.listPresets, () => store.listPresets())
  ipcMain.handle(IPC.savePreset, (_e, value: unknown) => store.savePreset(value))
  ipcMain.handle(IPC.deletePreset, (_e, id: string) => store.deletePreset(id))
  ipcMain.handle(IPC.selectKey, async () => {
    const result = await dialog.showOpenDialog({ title: 'Select your SSH private key (not the .pub file)', properties: ['openFile'] })
    return result.canceled ? null : result.filePaths[0]
  })
  ipcMain.handle(IPC.openSetupLink, (_e, key: 'imager' | 'images') => openSetupLink(key))
  ipcMain.handle(IPC.launchImager, () => launchImager())
  ipcMain.handle(IPC.selectImage, () => selectImage())
  ipcMain.handle(IPC.exportBackup, async (_e, id: string) => {
    const confirmation = await dialog.showMessageBox({
      type: 'warning', buttons: ['Cancel', 'Export'], defaultId: 0, cancelId: 0,
      message: 'This backup may contain passwords and other secrets.',
      detail: 'Keep it private. Do not upload, commit, or share the exported configuration.'
    })
    if (confirmation.response !== 1) return false
    const result = await dialog.showSaveDialog({ defaultPath: id, filters: [{ name: 'TOML configuration', extensions: ['toml'] }] })
    if (result.canceled || !result.filePath) return false
    const text = await service.exportBackup(id)
    await writeFile(result.filePath, text, { mode: 0o600 })
    return true
  })
  ipcMain.handle(IPC.previewImport, async () => {
    const result = await dialog.showOpenDialog({ title: 'Import a full configuration backup', properties: ['openFile'],
      filters: [{ name: 'TOML configuration', extensions: ['toml'] }] })
    if (result.canceled) return null
    const path = result.filePaths[0]
    if ((await stat(path)).size > 2_000_000) throw new Error('Configuration import exceeds 2 MB')
    const changedPaths = await service.previewImport(await readFile(path, 'utf8'))
    return { fileName: basename(path), changedPaths }
  })
  ipcMain.handle(IPC.applyImport, () => service.applyImport())
}
