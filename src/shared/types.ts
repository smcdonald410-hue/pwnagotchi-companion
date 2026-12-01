/**
 * Shared types used by the main process, preload bridge, and renderer.
 */

export type ConnectionKind = 'mock' | 'ssh'
export type DeviceMode = 'AUTO' | 'MANU'
export type DeviceWebUi = 'pwnagotchi' | 'bettercap'

export interface ConnectionTarget {
  kind: ConnectionKind
  /** Host/IP for ssh targets. Ignored for mock. */
  host?: string
  port?: number
  username?: string
  /** Used for the connection only; never persisted. */
  password?: string
  privateKeyPath?: string
  passphrase?: string
}

export interface DeviceInfo {
  hostname: string
  version: string
  fork: string
  model: string
  uptimeSeconds: number
  mode: DeviceMode | 'UNKNOWN'
  modeSwitchSupported?: boolean
  connection: ConnectionKind
}

export interface DeviceStatus {
  connected: boolean
  info?: DeviceInfo
  /** Current face shown on the e-ink display (simulated for mock). */
  face: string
  statusText: string
  handshakes: number
  peersSeen: number
}

export type DeviceServiceState = 'active' | 'inactive' | 'failed' | 'activating' | 'deactivating' | 'unknown'

export interface DeviceHealth {
  checkedAt: string
  temperatureC: number | null
  memoryTotalBytes: number | null
  memoryAvailableBytes: number | null
  diskTotalBytes: number | null
  diskUsedBytes: number | null
  diskAvailableBytes: number | null
  pwnagotchiService: DeviceServiceState
  bettercapService: DeviceServiceState
}

/**
 * Pwnagotchi configuration represented as a nested object mirroring
 * /etc/pwnagotchi/config.toml. Unknown keys must always be preserved.
 */
export type ConfigValue = string | number | boolean | Date | ConfigValue[] | ConfigTree
export interface ConfigTree {
  [key: string]: ConfigValue
}

/** A single pending edit, addressed by dotted path (e.g. "main.name"). */
export interface ConfigChange {
  path: string
  value: string | number | boolean | string[]
}

export interface ConfigDiffEntry {
  path: string
  oldValue: string
  newValue: string
}

export interface ApplyResult {
  ok: boolean
  backupId: string
  restarted: boolean
  error?: string
  rolledBack?: boolean
}

export interface BackupInfo {
  id: string
  createdAt: string
  label: string
}

export interface DeviceProfile {
  id: string
  name: string
  host: string
  port: number
  username: string
  privateKeyPath?: string
}

export interface AppearancePreset {
  id: string
  name: string
  faces: Record<string, string>
}

export interface DiagnosticCheck {
  name: string
  ok: boolean
  detail: string
}

export interface DisplayFrame {
  dataUrl: string
  capturedAt: string
}

export interface PluginInfo {
  name: string
  installed: boolean
  configuration: string
  defaults: string
}

export interface StorePlugin {
  name: string
  description: string
  author: string
  category: string
  version: string
  source: string
  installed: boolean
}

export interface HandshakeInfo {
  id: string
  fileName: string
  network: string
  bssid: string | null
  sizeBytes: number
  modifiedAt: string
}

export interface WpaKey {
  bssid: string
  station: string
  network: string
  password: string
}

export interface HandshakeDetails {
  capture: HandshakeInfo
  keys: WpaKey[]
  resultsModifiedAt: string | null
  resultsMessage: string
}

export interface WpaSecStatus {
  uploads: { pending: number; uploaded: number; invalid: number } | null
  uploadsMessage: string
  results: { keyCount: number; networkCount: number; modifiedAt: string } | null
  resultsMessage: string
  checkedAt: string
}

export interface ImportPreview {
  changedPaths: string[]
  fileName: string
}

export interface SelectedImage {
  path: string
  sha256: string
}

export type DeviceArchitecture = '32bit' | '64bit'

export interface DeviceRelease {
  version: string
  publishedAt: string
  url: string
  notes: string
  hasMatchingImage: boolean
}

export interface DeviceUpdateCheck {
  currentVersion: string
  architecture: DeviceArchitecture
  latest: DeviceRelease
  imageRelease: DeviceRelease | null
  newerImageAvailable: boolean
  checkedAt: string
}

export interface CaptureDownloadResult {
  downloaded: number
  failures: { id: string; error: string }[]
}

/** IPC channel names shared between main and preload. */
export const IPC = {
  connect: 'device:connect',
  disconnect: 'device:disconnect',
  getStatus: 'device:getStatus',
  getHealth: 'device:getHealth',
  getConfig: 'device:getConfig',
  getPlugins: 'device:getPlugins',
  getStorePlugins: 'device:getStorePlugins',
  changeStorePlugin: 'device:changeStorePlugin',
  previewPlugin: 'device:previewPlugin',
  previewChanges: 'device:previewChanges',
  applyChanges: 'device:applyChanges',
  createBackup: 'device:createBackup',
  listBackups: 'device:listBackups',
  restoreBackup: 'device:restoreBackup',
  setMode: 'device:setMode',
  getDisplay: 'device:getDisplay',
  listHandshakes: 'device:listHandshakes',
  downloadHandshakes: 'device:downloadHandshakes',
  readHandshake: 'device:readHandshake',
  getWpaSecStatus: 'device:getWpaSecStatus',
  diagnostics: 'device:diagnostics',
  exportBackup: 'desktop:exportBackup',
  previewImport: 'desktop:previewImport',
  applyImport: 'device:applyImport',
  listProfiles: 'desktop:listProfiles',
  saveProfile: 'desktop:saveProfile',
  deleteProfile: 'desktop:deleteProfile',
  selectKey: 'desktop:selectKey',
  listPresets: 'desktop:listPresets',
  savePreset: 'desktop:savePreset',
  deletePreset: 'desktop:deletePreset',
  openSetupLink: 'desktop:openSetupLink',
  launchImager: 'desktop:launchImager',
  selectImage: 'desktop:selectImage',
  checkDeviceUpdates: 'desktop:checkDeviceUpdates',
  openDeviceRelease: 'desktop:openDeviceRelease',
  openDeviceWebUi: 'desktop:openDeviceWebUi'
} as const
