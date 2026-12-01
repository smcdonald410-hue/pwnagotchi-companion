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
  DiagnosticCheck, DisplayFrame, HandshakeInfo, HandshakeDetails, PluginInfo, StorePlugin, WpaSecStatus, CaptureDownloadResult, DeviceWebUi
} from '../../shared/types'

/**
 * Abstraction over a Pwnagotchi device. The mock implementation simulates a
 * device in memory; a future SSH implementation will talk to real hardware
 * through the same interface.
 */
export interface DeviceService {
  connect(target: ConnectionTarget): Promise<DeviceInfo>
  getWebUiUrl(ui: DeviceWebUi): string
  disconnect(): Promise<void>
  getStatus(): Promise<DeviceStatus>
  getHealth(): Promise<DeviceHealth>
  getConfig(): Promise<ConfigTree>
  getPlugins(): Promise<PluginInfo[]>
  getStorePlugins(): Promise<StorePlugin[]>
  changeStorePlugin(action: 'install' | 'uninstall', name: string): Promise<void>
  previewPlugin(name: string, text: string): Promise<ConfigDiffEntry[]>
  /** Compute a human-readable diff without touching the device. */
  previewChanges(changes: ConfigChange[]): Promise<ConfigDiffEntry[]>
  /** Back up current config, apply changes, restart the pwnagotchi service. */
  applyChanges(changes: ConfigChange[]): Promise<ApplyResult>
  /** Copy the current configuration without changing it or restarting. */
  createBackup(): Promise<BackupInfo>
  listBackups(): Promise<BackupInfo[]>
  restoreBackup(id: string): Promise<void>
  setMode(mode: DeviceMode): Promise<void>
  getDisplay(): Promise<DisplayFrame>
  listHandshakes(): Promise<HandshakeInfo[]>
  downloadHandshakes(ids: string[], directory: string): Promise<CaptureDownloadResult>
  readHandshake(id: string): Promise<HandshakeDetails>
  getWpaSecStatus(): Promise<WpaSecStatus>
  diagnostics(): Promise<DiagnosticCheck[]>
  exportBackup(id: string): Promise<string>
  previewImport(text: string): Promise<string[]>
  applyImport(): Promise<ApplyResult>
}
