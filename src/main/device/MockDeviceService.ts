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
  DeviceWebUi,
  DiagnosticCheck, DisplayFrame, HandshakeInfo, HandshakeDetails, PluginInfo, StorePlugin, WpaSecStatus
} from '../../shared/types'
import { deepClone, formatValue, getPath, setPath } from '../../shared/configPath'
import type { DeviceService } from './DeviceService'
import { defaultMockConfig } from './mockConfig'
import { parseToml, serializeToml } from './toml'
import { changedPaths } from '../../shared/configDiff'
import { pluginCatalog, replacePlugin } from './plugins'

interface StoredBackup extends BackupInfo {
  config: ConfigTree
}

const FACE_KEYS = ['awake', 'cool', 'happy', 'excited', 'intense', 'bored'] as const

/**
 * In-memory simulation of a Pwnagotchi. Clearly labeled as simulated in the
 * UI; lets the whole configure/preview/backup/restore flow be built and
 * tested before real hardware is reachable.
 */
export class MockDeviceService implements DeviceService {
  private connected = false
  private config: ConfigTree = defaultMockConfig()
  private backups: StoredBackup[] = []
  private connectedAt = 0
  private backupCounter = 0
  private mode: DeviceMode = 'AUTO'
  private importPreview: { current: string; text: string } | null = null

  async connect(target: ConnectionTarget): Promise<DeviceInfo> {
    if (target.kind !== 'mock') {
      throw new Error('SSH connections are not implemented yet. Use the simulated device.')
    }
    await delay(600)
    this.connected = true
    this.connectedAt = Date.now()
    return this.info()
  }

  async disconnect(): Promise<void> {
    this.connected = false
  }

  getWebUiUrl(_ui: DeviceWebUi): string {
    throw new Error('Web UI links are unavailable for the simulated device')
  }

  async getStatus(): Promise<DeviceStatus> {
    if (!this.connected) {
      return { connected: false, face: '(x__x)', statusText: 'Not connected', handshakes: 0, peersSeen: 0 }
    }
    const uptime = Math.floor((Date.now() - this.connectedAt) / 1000)
    const faces = getPath(this.config, 'ui.faces') as ConfigTree
    const faceKey = FACE_KEYS[Math.floor(uptime / 10) % FACE_KEYS.length]
    return {
      connected: true,
      info: this.info(),
      face: String(faces?.[faceKey] ?? '(◕‿‿◕)'),
      statusText: 'Simulated device — waiting for handshakes',
      handshakes: 3,
      peersSeen: 1
    }
  }

  async getHealth(): Promise<DeviceHealth> {
    this.ensureConnected()
    return {
      checkedAt: new Date().toISOString(),
      temperatureC: 42.6,
      memoryTotalBytes: 512 * 1024 * 1024,
      memoryAvailableBytes: 318 * 1024 * 1024,
      diskTotalBytes: 8 * 1024 * 1024 * 1024,
      diskUsedBytes: 2 * 1024 * 1024 * 1024,
      diskAvailableBytes: 6 * 1024 * 1024 * 1024,
      pwnagotchiService: 'active',
      bettercapService: 'active'
    }
  }

  async getConfig(): Promise<ConfigTree> {
    this.ensureConnected()
    return deepClone(this.config)
  }

  async getPlugins(): Promise<PluginInfo[]> {
    this.ensureConnected()
    const installed = ['grid', 'auto-update', 'webcfg', 'bt_tether', 'gps', 'memtemp', 'wpa-sec', 'demo-custom']
    return pluginCatalog(this.config, installed, {
      main: { plugins: {
        'wpa-sec': { enabled: false, api_key: '', api_url: 'https://wpa-sec.stanev.org',
          download_results: false, download_interval: 3600 },
        'demo-custom': { enabled: false, channels: [1, 6, 11], settings: { threshold: 0.5 } }
      } }
    })
  }

  async getStorePlugins(): Promise<StorePlugin[]> {
    this.ensureConnected()
    throw new Error('PwnStore is unavailable for the simulated device')
  }

  async changeStorePlugin(_action: 'install' | 'uninstall', _name: string): Promise<void> {
    this.ensureConnected()
    throw new Error('PwnStore is unavailable for the simulated device')
  }

  async previewPlugin(name: string, text: string): Promise<ConfigDiffEntry[]> {
    this.importPreview = null
    if (!(await this.getPlugins()).some((plugin) => plugin.name === name)) throw new Error('Plugin not found')
    const paths = await this.previewImport(replacePlugin(this.config, name, text))
    return paths.map((path) => ({ path, oldValue: '(private settings)', newValue: '(updated settings)' }))
  }

  async previewChanges(changes: ConfigChange[]): Promise<ConfigDiffEntry[]> {
    this.ensureConnected()
    return changes
      .filter((c) => formatValue(getPath(this.config, c.path)) !== formatValue(c.value))
      .map((c) => ({
        path: c.path,
        oldValue: formatValue(getPath(this.config, c.path)),
        newValue: formatValue(c.value)
      }))
  }

  async applyChanges(changes: ConfigChange[]): Promise<ApplyResult> {
    this.ensureConnected()
    const backup = this.takeBackup(`Before applying ${changes.length} change(s)`)
    try {
      for (const change of changes) {
        setPath(this.config, change.path, change.value)
      }
      await delay(800) // simulated service restart
      return { ok: true, backupId: backup.id, restarted: true }
    } catch (err) {
      this.config = deepClone(backup.config)
      return {
        ok: false,
        backupId: backup.id,
        restarted: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async listBackups(): Promise<BackupInfo[]> {
    return this.backups
      .map(({ id, createdAt, label }) => ({ id, createdAt, label }))
      .reverse()
  }

  async createBackup(): Promise<BackupInfo> {
    this.ensureConnected()
    const { id, createdAt, label } = this.takeBackup('Manual config backup (simulated)')
    return { id, createdAt, label }
  }

  async restoreBackup(id: string): Promise<void> {
    this.ensureConnected()
    const backup = this.backups.find((b) => b.id === id)
    if (!backup) throw new Error(`Backup ${id} not found`)
    this.takeBackup('Before restore')
    this.config = deepClone(backup.config)
    await delay(800)
  }

  private takeBackup(label: string): StoredBackup {
    const backup: StoredBackup = {
      id: `backup-${++this.backupCounter}`,
      createdAt: new Date().toISOString(),
      label,
      config: deepClone(this.config)
    }
    this.backups.push(backup)
    return backup
  }

  private info(): DeviceInfo {
    const name = getPath(this.config, 'main.name')
    return {
      hostname: typeof name === 'string' ? name : 'pwnagotchi',
      version: '2.9.5.3',
      fork: 'jayofelony',
      model: 'Raspberry Pi Zero W (simulated)',
      uptimeSeconds: Math.floor((Date.now() - this.connectedAt) / 1000),
      mode: this.mode,
      modeSwitchSupported: true,
      connection: 'mock'
    }
  }

  private ensureConnected(): void {
    if (!this.connected) throw new Error('Not connected to a device')
  }

  async setMode(mode: DeviceMode): Promise<void> {
    this.ensureConnected()
    if (mode !== 'AUTO' && mode !== 'MANU') throw new Error('Invalid device mode')
    await delay(800)
    this.mode = mode
  }

  async getDisplay(): Promise<DisplayFrame> {
    this.ensureConnected()
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="200"><rect width="420" height="200" fill="#eee"/><text x="40" y="100" fill="#111" font-size="28">SIMULATED DISPLAY</text></svg>'
    return { dataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, capturedAt: new Date().toISOString() }
  }
  async listHandshakes(): Promise<HandshakeInfo[]> {
    this.ensureConnected()
    return ['DemoLab', 'DemoGuest', 'DemoWorkshop'].map((network, index) => {
      const bssid = `02000000000${index}`
      const fileName = `${network}_${bssid}.${index === 1 ? 'pcapng' : 'pcap'}`
      return { id: fileName, fileName, network, bssid, sizeBytes: 1024 * (index + 1),
        modifiedAt: new Date(this.connectedAt - index * 60000).toISOString() }
    })
  }
  async downloadHandshakes(): Promise<never> {
    this.ensureConnected()
    throw new Error('Simulated captures cannot be downloaded')
  }
  async readHandshake(id: string): Promise<HandshakeDetails> {
    const capture = (await this.listHandshakes()).find((item) => item.id === id)
    if (!capture) throw new Error('Capture not found')
    const keys = capture.bssid === '020000000000' ? [{
      bssid: capture.bssid, station: '020000000010', network: 'DemoLab', password: 'simulated-example-key'
    }] : []
    return { capture, keys, resultsModifiedAt: new Date(this.connectedAt).toISOString(),
      resultsMessage: keys.length ? 'SIMULATED WPA-sec result; not a real network key.' : 'SIMULATED: no downloaded key for this capture.' }
  }
  async getWpaSecStatus(): Promise<WpaSecStatus> {
    this.ensureConnected()
    return { uploads: { pending: 1, uploaded: 1, invalid: 1 },
      uploadsMessage: 'SIMULATED plugin database counts; no uploads were made.',
      results: { keyCount: 1, networkCount: 1, modifiedAt: new Date(this.connectedAt).toISOString() },
      resultsMessage: 'SIMULATED downloaded results; no real keys or service lookup.',
      checkedAt: new Date().toISOString() }
  }
  async diagnostics(): Promise<DiagnosticCheck[]> {
    this.ensureConnected()
    return [{ name: 'Simulator', ok: true, detail: 'No real network, disk, or hardware checks were performed.' }]
  }
  async exportBackup(id: string): Promise<string> {
    this.ensureConnected()
    const backup = this.backups.find((item) => item.id === id)
    if (!backup) throw new Error('Backup not found')
    return serializeToml(backup.config)
  }
  async previewImport(text: string): Promise<string[]> {
    this.ensureConnected()
    const paths = changedPaths(this.config, parseToml(text))
    this.importPreview = { current: serializeToml(this.config), text }
    return paths
  }
  async applyImport(): Promise<ApplyResult> {
    this.ensureConnected()
    const preview = this.importPreview
    this.importPreview = null
    if (!preview || preview.current !== serializeToml(this.config)) throw new Error('Preview the import again')
    const backup = this.takeBackup('Before import (simulated)')
    this.config = parseToml(preview.text)
    return { ok: true, backupId: backup.id, restarted: true }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
