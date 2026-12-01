import type {
  ApplyResult,
  BackupInfo,
  ConfigChange,
  ConfigDiffEntry,
  ConfigTree,
  ConnectionTarget,
  DeviceInfo,
  DeviceWebUi,
  DeviceHealth,
  DeviceMode,
  DeviceStatus,
  DiagnosticCheck, DisplayFrame, HandshakeInfo, HandshakeDetails, PluginInfo, StorePlugin, WpaSecStatus, CaptureDownloadResult
} from '../../shared/types'
import type { DeviceService } from './DeviceService'
import { MockDeviceService } from './MockDeviceService'
import { SshDeviceService } from './SshDeviceService'

/**
 * Routes device calls to the implementation matching the connection target:
 * the in-memory simulator or a real device over SSH.
 */
export class DeviceManager implements DeviceService {
  private active: DeviceService | null = null
  private readonly mock = new MockDeviceService()

  constructor(private readonly knownHostsPath: string) {}

  async connect(target: ConnectionTarget): Promise<DeviceInfo> {
    await this.active?.disconnect()
    const service: DeviceService =
      target.kind === 'mock' ? this.mock : new SshDeviceService(this.knownHostsPath)
    const info = await service.connect(target)
    this.active = service
    return info
  }

  getWebUiUrl(ui: DeviceWebUi): string {
    return this.require().getWebUiUrl(ui)
  }

  async disconnect(): Promise<void> {
    await this.active?.disconnect()
    this.active = null
  }

  getStatus(): Promise<DeviceStatus> {
    if (!this.active) {
      return Promise.resolve({
        connected: false,
        face: '(x__x)',
        statusText: 'Not connected',
        handshakes: 0,
        peersSeen: 0
      })
    }
    return this.active.getStatus()
  }

  getHealth(): Promise<DeviceHealth> { return this.require().getHealth() }

  getConfig(): Promise<ConfigTree> {
    return this.require().getConfig()
  }

  getPlugins(): Promise<PluginInfo[]> { return this.require().getPlugins() }
  getStorePlugins(): Promise<StorePlugin[]> { return this.require().getStorePlugins() }
  changeStorePlugin(action: 'install' | 'uninstall', name: string): Promise<void> {
    return this.require().changeStorePlugin(action, name)
  }
  previewPlugin(name: string, text: string): Promise<ConfigDiffEntry[]> { return this.require().previewPlugin(name, text) }

  previewChanges(changes: ConfigChange[]): Promise<ConfigDiffEntry[]> {
    return this.require().previewChanges(changes)
  }

  applyChanges(changes: ConfigChange[]): Promise<ApplyResult> {
    return this.require().applyChanges(changes)
  }

  listBackups(): Promise<BackupInfo[]> {
    return this.require().listBackups()
  }

  createBackup(): Promise<BackupInfo> {
    return this.require().createBackup()
  }

  restoreBackup(id: string): Promise<void> {
    return this.require().restoreBackup(id)
  }

  private require(): DeviceService {
    if (!this.active) throw new Error('Not connected to a device')
    return this.active
  }

  setMode(mode: DeviceMode): Promise<void> {
    return this.require().setMode(mode)
  }
  getDisplay(): Promise<DisplayFrame> { return this.require().getDisplay() }
  listHandshakes(): Promise<HandshakeInfo[]> { return this.require().listHandshakes() }
  downloadHandshakes(ids: string[], directory: string): Promise<CaptureDownloadResult> { return this.require().downloadHandshakes(ids, directory) }
  readHandshake(id: string): Promise<HandshakeDetails> { return this.require().readHandshake(id) }
  getWpaSecStatus(): Promise<WpaSecStatus> { return this.require().getWpaSecStatus() }
  diagnostics(): Promise<DiagnosticCheck[]> { return this.require().diagnostics() }
  exportBackup(id: string): Promise<string> { return this.require().exportBackup(id) }
  previewImport(text: string): Promise<string[]> { return this.require().previewImport(text) }
  applyImport(): Promise<ApplyResult> { return this.require().applyImport() }
}
