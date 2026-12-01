import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type ConfigChange, type ConnectionTarget, type DeviceMode, type DeviceWebUi } from '../shared/types'
import type { DeviceApi } from './index.d'

const api: DeviceApi = {
  connect: (target: ConnectionTarget) => ipcRenderer.invoke(IPC.connect, target),
  disconnect: () => ipcRenderer.invoke(IPC.disconnect),
  getStatus: () => ipcRenderer.invoke(IPC.getStatus),
  getHealth: () => ipcRenderer.invoke(IPC.getHealth),
  getConfig: () => ipcRenderer.invoke(IPC.getConfig),
  getPlugins: () => ipcRenderer.invoke(IPC.getPlugins),
  getStorePlugins: () => ipcRenderer.invoke(IPC.getStorePlugins),
  changeStorePlugin: (action, name) => ipcRenderer.invoke(IPC.changeStorePlugin, action, name),
  previewPlugin: (name, text) => ipcRenderer.invoke(IPC.previewPlugin, name, text),
  previewChanges: (changes: ConfigChange[]) => ipcRenderer.invoke(IPC.previewChanges, changes),
  applyChanges: (changes: ConfigChange[]) => ipcRenderer.invoke(IPC.applyChanges, changes),
  createBackup: () => ipcRenderer.invoke(IPC.createBackup),
  listBackups: () => ipcRenderer.invoke(IPC.listBackups),
  restoreBackup: (id: string) => ipcRenderer.invoke(IPC.restoreBackup, id),
  setMode: (mode: DeviceMode) => ipcRenderer.invoke(IPC.setMode, mode),
  getDisplay: () => ipcRenderer.invoke(IPC.getDisplay),
  listHandshakes: () => ipcRenderer.invoke(IPC.listHandshakes),
  downloadHandshakes: (ids) => ipcRenderer.invoke(IPC.downloadHandshakes, ids),
  readHandshake: (id) => ipcRenderer.invoke(IPC.readHandshake, id),
  getWpaSecStatus: () => ipcRenderer.invoke(IPC.getWpaSecStatus),
  checkDeviceUpdates: (architecture) => ipcRenderer.invoke(IPC.checkDeviceUpdates, architecture),
  openDeviceRelease: (version) => ipcRenderer.invoke(IPC.openDeviceRelease, version),
  openDeviceWebUi: (ui) => ipcRenderer.invoke(IPC.openDeviceWebUi, ui),
  diagnostics: (target) => ipcRenderer.invoke(IPC.diagnostics, target),
  exportBackup: (id) => ipcRenderer.invoke(IPC.exportBackup, id),
  previewImport: () => ipcRenderer.invoke(IPC.previewImport),
  applyImport: () => ipcRenderer.invoke(IPC.applyImport),
  listProfiles: () => ipcRenderer.invoke(IPC.listProfiles),
  saveProfile: (profile) => ipcRenderer.invoke(IPC.saveProfile, profile),
  deleteProfile: (id) => ipcRenderer.invoke(IPC.deleteProfile, id),
  selectKey: () => ipcRenderer.invoke(IPC.selectKey),
  listPresets: () => ipcRenderer.invoke(IPC.listPresets),
  savePreset: (preset) => ipcRenderer.invoke(IPC.savePreset, preset),
  deletePreset: (id) => ipcRenderer.invoke(IPC.deletePreset, id),
  openSetupLink: (key) => ipcRenderer.invoke(IPC.openSetupLink, key),
  launchImager: () => ipcRenderer.invoke(IPC.launchImager),
  selectImage: () => ipcRenderer.invoke(IPC.selectImage)
}

contextBridge.exposeInMainWorld('api', api)
