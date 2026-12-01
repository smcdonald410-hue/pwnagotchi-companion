import type {
  ApplyResult,
  BackupInfo,
  ConfigChange,
  ConfigDiffEntry,
  ConfigTree,
  ConnectionTarget,
  DeviceInfo,
  DeviceHealth,
  DeviceMode,
  DeviceStatus,
  AppearancePreset, DeviceProfile, DiagnosticCheck, DisplayFrame, ImportPreview, SelectedImage,
  HandshakeInfo, HandshakeDetails, PluginInfo, StorePlugin, WpaSecStatus, DeviceArchitecture, DeviceUpdateCheck, CaptureDownloadResult, DeviceWebUi
} from '../shared/types'

export interface DeviceApi {
  connect(target: ConnectionTarget): Promise<DeviceInfo>
  disconnect(): Promise<void>
  getStatus(): Promise<DeviceStatus>
  getHealth(): Promise<DeviceHealth>
  getConfig(): Promise<ConfigTree>
  getPlugins(): Promise<PluginInfo[]>
  getStorePlugins(): Promise<StorePlugin[]>
  changeStorePlugin(action: 'install' | 'uninstall', name: string): Promise<void>
  previewPlugin(name: string, text: string): Promise<ConfigDiffEntry[]>
  previewChanges(changes: ConfigChange[]): Promise<ConfigDiffEntry[]>
  applyChanges(changes: ConfigChange[]): Promise<ApplyResult>
  createBackup(): Promise<BackupInfo>
  listBackups(): Promise<BackupInfo[]>
  restoreBackup(id: string): Promise<void>
  setMode(mode: DeviceMode): Promise<void>
  getDisplay(): Promise<DisplayFrame>
  listHandshakes(): Promise<HandshakeInfo[]>
  downloadHandshakes(ids: string[]): Promise<CaptureDownloadResult | null>
  readHandshake(id: string): Promise<HandshakeDetails>
  getWpaSecStatus(): Promise<WpaSecStatus>
  checkDeviceUpdates(architecture: DeviceArchitecture): Promise<DeviceUpdateCheck>
  openDeviceRelease(version: string): Promise<void>
  openDeviceWebUi(ui: DeviceWebUi): Promise<void>
  diagnostics(target?: ConnectionTarget): Promise<DiagnosticCheck[]>
  exportBackup(id: string): Promise<boolean>
  previewImport(): Promise<ImportPreview | null>
  applyImport(): Promise<ApplyResult>
  listProfiles(): Promise<DeviceProfile[]>
  saveProfile(profile: Omit<DeviceProfile, 'id'> & { id?: string }): Promise<DeviceProfile>
  deleteProfile(id: string): Promise<void>
  selectKey(): Promise<string | null>
  listPresets(): Promise<AppearancePreset[]>
  savePreset(preset: Omit<AppearancePreset, 'id'> & { id?: string }): Promise<AppearancePreset>
  deletePreset(id: string): Promise<void>
  openSetupLink(key: 'imager' | 'images'): Promise<void>
  launchImager(): Promise<void>
  selectImage(): Promise<SelectedImage | null>
}

declare global {
  interface Window {
    api: DeviceApi
  }
}
