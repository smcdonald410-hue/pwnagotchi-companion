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
  DiagnosticCheck, DisplayFrame, HandshakeInfo, HandshakeDetails, PluginInfo, StorePlugin, WpaSecStatus, CaptureDownloadResult
} from '../../shared/types'
import { deepClone, formatValue, getPath } from '../../shared/configPath'
import type { DeviceService } from './DeviceService'
import { SshClient } from './ssh/SshClient'
import { applyChangesToTree, parseToml, serializeToml } from './toml'
import { createHash, randomUUID } from 'crypto'
import { atomicReplaceCommand, CONFIG_PATH, modeFromProcesses, shellQuote } from './remoteCommands'
import { readFile } from 'fs/promises'
import { join, posix } from 'path'
import { changedPaths } from '../../shared/configDiff'
import { validatePng } from './display'
import { handshakeListCommand, wpaResultsCommand, parseWpaResults, parseHandshakeList, summarizeWpaResults } from './handshakes'
import { wpaSecStatusCommand, parseWpaUploadStatus } from './wpaSecStatus'
import { pluginCatalog, pluginDiscoveryCommand, parsePluginDiscovery, replacePlugin } from './plugins'
import { parseSystemHealth, systemHealthCommand } from './deviceHealth'
import { parseStoreCatalog, parseStoreResult, storeCommand } from './pwnStore'
import { deviceWebUiUrl } from './webUiLinks'

const BACKUP_DIR = '/etc/pwnagotchi/companion-backups'
const BACKUP_ID_RE = /^backup-[0-9]{8}-[0-9]{6}(?:-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\.toml$/

/**
 * Talks to a real Pwnagotchi over SSH. Reads and writes
 * /etc/pwnagotchi/config.toml, always backing up on-device before a change
 * and restarting the pwnagotchi service afterwards.
 */
export class SshDeviceService implements DeviceService {
  private client: SshClient | null = null
  private host: string | null = null
  private sudo = ''
  private config: ConfigTree | null = null
  private info: DeviceInfo | null = null
  private connectedAt = 0
  private mutating = false
  private preview: { text: string; changes: string } | null = null
  private importPreview: { current: string; text: string } | null = null

  constructor(private readonly knownHostsPath: string) {}

  async connect(target: ConnectionTarget): Promise<DeviceInfo> {
    if (target.kind !== 'ssh') throw new Error('SshDeviceService only handles ssh targets')
    if (!target.host?.trim()) throw new Error('A host or IP address is required')
    if (!target.username?.trim()) throw new Error('A username is required')
    if (target.port !== undefined && (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535)) throw new Error('SSH port must be from 1 to 65535')

    const client = new SshClient({
      host: target.host.trim(),
      port: target.port ?? 22,
      username: target.username.trim(),
      password: target.password ?? '',
      privateKey: target.privateKeyPath ? await readFile(target.privateKeyPath) : undefined,
      passphrase: target.passphrase,
      knownHostsPath: this.knownHostsPath
    })
    await client.connect()

    this.client = client
    this.host = target.host.trim()
    this.sudo = target.username.trim() === 'root' ? '' : 'sudo -n '
    this.connectedAt = Date.now()

    try {
      await this.loadConfig()
      this.info = await this.probeInfo()
      return this.info
    } catch (err) {
      await this.disconnect()
      throw err
    }
  }

  async disconnect(): Promise<void> {
    if (this.mutating) throw new Error('Wait for the current device operation to finish')
    this.client?.disconnect()
    this.client = null
    this.host = null
    this.config = null
    this.info = null
    this.preview = null
    this.importPreview = null
  }

  getWebUiUrl(ui: DeviceWebUi): string {
    this.ensureConnected()
    if (!this.host || !this.config) throw new Error('Not connected to a device')

    if (ui === 'pwnagotchi') {
      const enabled = getPath(this.config, 'ui.web.enabled')
      if (enabled === false) {
        throw new Error('The Pwnagotchi web UI is disabled in the device configuration')
      }
      if (enabled !== undefined && typeof enabled !== 'boolean') {
        throw new Error('The Pwnagotchi web UI enabled setting is invalid')
      }
      const configuredPort = getPath(this.config, 'ui.web.port')
      const port = configuredPort === undefined ? 8080 : configuredPort
      if (typeof port !== 'number') throw new Error('The Pwnagotchi web UI port is invalid')
      return deviceWebUiUrl(this.host, ui, port)
    }

    if (ui === 'bettercap') return deviceWebUiUrl(this.host, ui, 8081)
    throw new Error('Unknown device web UI')
  }

  async getStatus(): Promise<DeviceStatus> {
    if (!this.client?.connected || !this.info) {
      return { connected: false, face: '(x__x)', statusText: 'Not connected', handshakes: 0, peersSeen: 0 }
    }
    const client = this.client
    const face = this.config ? String(getPath(this.config, 'ui.faces.awake') ?? '(◕‿‿◕)') : '(◕‿‿◕)'

    let handshakes = 0
    try {
      const dir = this.config ? String(getPath(this.config, 'bettercap.handshakes') ?? '/root/handshakes') : '/root/handshakes'
      // dir comes from the device's own config; quote it for safety.
      const out = await client.run(`${this.sudo}find -H ${shellQuote(dir)} -type f \\( -iname '*.pcap' -o -iname '*.pcapng' \\)`)
      handshakes = out.split('\n').filter(Boolean).length
    } catch (err) {
      console.error('Unable to read handshake count', err)
    }

    return {
      connected: true,
      info: { ...this.info, mode: this.mutating ? this.info.mode : await this.readMode(), uptimeSeconds: Math.floor((Date.now() - this.connectedAt) / 1000) },
      face,
      statusText: `Connected to ${this.info.hostname} via SSH`,
      handshakes,
      peersSeen: 0
    }
  }

  async getHealth(): Promise<DeviceHealth> {
    const client = this.ensureConnected()
    return parseSystemHealth(await client.run(systemHealthCommand()))
  }

  async getConfig(): Promise<ConfigTree> {
    this.ensureConnected()
    await this.loadConfig()
    return deepClone(this.config!)
  }

  async getPlugins(): Promise<PluginInfo[]> {
    const client = this.ensureConnected()
    const config = parseToml(await client.run(`${this.sudo}cat ${CONFIG_PATH}`))
    const configuredCustom = getPath(config, 'main.custom_plugins')
    const discover = async (custom: unknown) => {
      if (typeof custom !== 'string' || custom && !custom.startsWith('/') || custom.includes('\0')) {
        throw new Error('Custom plugin directory must be an absolute path')
      }
      return parsePluginDiscovery(await client.run(pluginDiscoveryCommand(this.sudo, custom)))
    }
    let discovered = await discover(configuredCustom ?? '')
    const defaultCustom = getPath(discovered.defaults, 'main.custom_plugins')
    if (configuredCustom === undefined && defaultCustom) discovered = await discover(defaultCustom)
    return pluginCatalog(config, discovered.names, discovered.defaults)
  }

  async getStorePlugins(): Promise<StorePlugin[]> {
    return parseStoreCatalog(await this.runStoreCommand(storeCommand(this.sudo, 'catalog')))
  }

  async changeStorePlugin(action: 'install' | 'uninstall', name: string): Promise<void> {
    if (action !== 'install' && action !== 'uninstall') throw new Error('Invalid PwnStore operation')
    await this.mutate(async () => {
      const catalog = await this.getStorePlugins()
      const plugin = catalog.find((item) => item.name === name)
      if (!plugin) throw new Error('Plugin not found in PwnStore; refresh the catalog')
      if (action === 'install' && plugin.installed || action === 'uninstall' && !plugin.installed) {
        throw new Error('Plugin installation status changed; refresh the catalog')
      }
      this.preview = null
      this.importPreview = null
      parseStoreResult(await this.runStoreCommand(storeCommand(this.sudo, action, name)))
      const after = (await this.getStorePlugins()).find((item) => item.name === name)
      if (!after || after.installed !== (action === 'install')) {
        throw new Error('PwnStore reported success, but its installed list does not confirm the change; inspect the device before retrying')
      }
    })
  }

  private async runStoreCommand(command: string): Promise<string> {
    const result = await this.ensureConnected().exec(command)
    if (result.code !== 0) {
      const detail = result.stderr.trim().split('\n').pop() || 'No error details were returned'
      throw new Error(`PwnStore request failed: ${detail}`)
    }
    return result.stdout
  }

  async previewPlugin(name: string, text: string): Promise<ConfigDiffEntry[]> {
    if (this.mutating) throw new Error('Wait for the current device operation to finish')
    this.importPreview = null
    const catalog = await this.getPlugins()
    if (!catalog.some((plugin) => plugin.name === name)) throw new Error('Plugin not found; refresh the catalog')
    const current = await this.ensureConnected().run(`${this.sudo}cat ${CONFIG_PATH}`)
    const paths = await this.previewImport(replacePlugin(parseToml(current), name, text), current)
    return paths.map((path) => ({ path, oldValue: '(private settings)', newValue: '(updated settings)' }))
  }

  async previewChanges(changes: ConfigChange[]): Promise<ConfigDiffEntry[]> {
    if (this.mutating) throw new Error('Wait for the current device operation to finish')
    this.validateChanges(changes)
    const text = await this.ensureConnected().run(`${this.sudo}cat ${CONFIG_PATH}`)
    const config = parseToml(text)
    this.preview = { text, changes: JSON.stringify(changes) }
    return changes
      .filter((c) => formatValue(getPath(config, c.path)) !== formatValue(c.value))
      .map((c) => ({
        path: c.path,
        oldValue: formatValue(getPath(config, c.path)),
        newValue: formatValue(c.value)
      }))
  }

  async applyChanges(changes: ConfigChange[]): Promise<ApplyResult> {
    return this.mutate(async () => {
      this.validateChanges(changes)
      const reviewed = this.preview
      this.preview = null
      if (!reviewed || reviewed.changes !== JSON.stringify(changes) || changes.length === 0) {
        throw new Error('Review the changes before applying')
      }
      const client = this.ensureConnected()
      const current = await client.run(`${this.sudo}cat ${CONFIG_PATH}`)
      if (current !== reviewed.text) throw new Error('Configuration changed on the device; reload and review again')
      const next = serializeToml(applyChangesToTree(parseToml(current), changes))
      const mode = await this.requireMode()
      const backupId = await this.takeBackup()
      const backedUp = await client.run(`${this.sudo}cat ${BACKUP_DIR}/${backupId}`)
      if (backedUp !== current) throw new Error('Configuration changed while backing up; reload and review again')
      return this.replaceAndRestart(next, current, backupId, mode)
    })
  }

  async listBackups(): Promise<BackupInfo[]> {
    const client = this.ensureConnected()
    const out = await client.run(
      `${this.sudo}sh -c 'if [ ! -e ${BACKUP_DIR} ]; then exit 0; fi; ls -1 ${BACKUP_DIR}'`
    )
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter((name) => BACKUP_ID_RE.test(name))
      .sort()
      .reverse()
      .map((name) => ({
        id: name,
        createdAt: backupIdToIso(name),
        label: 'On-device config backup'
      }))
  }

  async createBackup(): Promise<BackupInfo> {
    return this.mutate(async () => {
      const id = await this.takeBackup()
      return { id, createdAt: backupIdToIso(id), label: 'Verified on-device config backup' }
    })
  }

  async restoreBackup(id: string): Promise<void> {
    await this.mutate(async () => {
      const client = this.ensureConnected()
      if (!BACKUP_ID_RE.test(id)) throw new Error('Invalid backup id')
      const target = await client.run(`${this.sudo}cat ${BACKUP_DIR}/${id}`)
      parseToml(target)
      const mode = await this.requireMode()
      const backupId = await this.takeBackup()
      const current = await client.run(`${this.sudo}cat ${BACKUP_DIR}/${backupId}`)
      const result = await this.replaceAndRestart(target, current, backupId, mode)
      if (!result.ok) throw new Error(result.error)
    })
  }

  async exportBackup(id: string): Promise<string> {
    if (!BACKUP_ID_RE.test(id)) throw new Error('Invalid backup id')
    return this.ensureConnected().run(`${this.sudo}cat ${BACKUP_DIR}/${id}`)
  }

  async previewImport(text: string, expectedCurrent?: string): Promise<string[]> {
    if (this.mutating) throw new Error('Wait for the current operation')
    if (Buffer.byteLength(text) > 2_000_000) throw new Error('Configuration import is too large')
    const target = parseToml(text)
    const current = await this.ensureConnected().run(`${this.sudo}cat ${CONFIG_PATH}`)
    if (expectedCurrent !== undefined && current !== expectedCurrent) {
      throw new Error('Configuration changed while preparing the plugin preview; refresh and review again')
    }
    const paths = changedPaths(parseToml(current), target)
    this.importPreview = { current, text }
    return paths
  }

  async applyImport(): Promise<ApplyResult> {
    return this.mutate(async () => {
      const preview = this.importPreview
      this.importPreview = null
      if (!preview) throw new Error('Select and preview an import first')
      const current = await this.ensureConnected().run(`${this.sudo}cat ${CONFIG_PATH}`)
      if (current !== preview.current) throw new Error('Configuration changed; preview the import again')
      const mode = await this.requireMode()
      const backupId = await this.takeBackup()
      if (await this.exportBackup(backupId) !== current) throw new Error('Configuration changed during backup')
      return this.replaceAndRestart(preview.text, current, backupId, mode)
    })
  }

  async getDisplay(): Promise<DisplayFrame> {
    const client = this.ensureConnected()
    const path = '/var/tmp/pwnagotchi/pwnagotchi.png'
    const metadata = (await client.run(`${this.sudo}stat -c '%s %Y' ${path}`)).trim().split(/\s+/).map(Number)
    if (metadata.length !== 2 || !Number.isSafeInteger(metadata[0]) || !Number.isFinite(metadata[1]) || metadata[0] < 24 || metadata[0] > 2_000_000) {
      throw new Error('Display frame is missing or too large')
    }
    const content = (await client.run(`${this.sudo}base64 -w0 ${path}`)).trim()
    const data = validatePng(content)
    return { dataUrl: `data:image/png;base64,${data.toString('base64')}`, capturedAt: new Date(metadata[1] * 1000).toISOString() }
  }

  private async handshakeDirectory(): Promise<string> {
    await this.loadConfig()
    const directory = getPath(this.config!, 'bettercap.handshakes') ?? '/root/handshakes'
    if (typeof directory !== 'string' || !directory.startsWith('/') || directory.includes('\0')) {
      throw new Error('Configured handshake directory must be an absolute path')
    }
    return directory
  }

  async listHandshakes(): Promise<HandshakeInfo[]> {
    const client = this.ensureConnected()
    return parseHandshakeList(await client.run(handshakeListCommand(this.sudo, await this.handshakeDirectory())))
  }

  async downloadHandshakes(ids: string[], localDirectory: string): Promise<CaptureDownloadResult> {
    const client = this.ensureConnected()
    if (!Array.isArray(ids) || !ids.length || ids.length > 10000 ||
      ids.some((id) => typeof id !== 'string' || !id || id.length > 4096 || id.includes('\0')) ||
      new Set(ids).size !== ids.length) throw new Error('Invalid capture selection')
    const directory = await this.handshakeDirectory()
    const captures = parseHandshakeList(await client.run(handshakeListCommand(this.sudo, directory)))
    const byId = new Map(captures.map((capture) => [capture.id, capture]))
    const result: CaptureDownloadResult = { downloaded: 0, failures: [] }
    for (const id of ids) {
      const capture = byId.get(id)
      if (!capture) {
        result.failures.push({ id, error: 'Capture not found; refresh the list' })
        continue
      }
      const name = capture.fileName
      if (/[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
        result.failures.push({ id, error: 'Filename is not supported on the computer' })
        continue
      }
      try {
        await this.downloadCapture(client, posix.join(directory, id), join(localDirectory, name))
        result.downloaded++
      } catch (error) {
        result.failures.push({ id, error: message(error) })
      }
    }
    return result
  }

  private async downloadCapture(client: SshClient, remotePath: string, localPath: string): Promise<void> {
    const temporaryDirectory = (await client.run('mktemp -d /tmp/pwnagotchi-companion-XXXXXXXXXX')).trim()
    if (!/^\/tmp\/pwnagotchi-companion-[A-Za-z0-9]{10}$/.test(temporaryDirectory)) {
      throw new Error('Device returned an invalid temporary directory')
    }
    const staged = `${temporaryDirectory}/capture`
    let failure: unknown
    let saved = false
    try {
      await client.run(`${this.sudo}cp --no-dereference -- ${shellQuote(remotePath)} ${shellQuote(staged)} && ` +
        `${this.sudo}test ! -L ${shellQuote(staged)} && ${this.sudo}test -f ${shellQuote(staged)} && ` +
        `${this.sudo}chown "$(id -u):$(id -g)" ${shellQuote(staged)} && ${this.sudo}chmod 600 ${shellQuote(staged)}`)
      await client.downloadFile(staged, localPath)
      saved = true
    } catch (error) {
      failure = error
    }
    try {
      await client.run(`${this.sudo}rm -f -- ${shellQuote(staged)} && rmdir -- ${shellQuote(temporaryDirectory)}`)
    } catch (error) {
      throw new Error(`Could not clean up temporary device capture at ${temporaryDirectory}: ${message(error)}${failure ? `; download also failed: ${message(failure)}` : saved ? '; capture was saved locally' : ''}`)
    }
    if (failure) throw failure
  }

  async readHandshake(id: string): Promise<HandshakeDetails> {
    const client = this.ensureConnected()
    if (typeof id !== 'string' || !id || id.length > 4096 || id.includes('\0')) throw new Error('Invalid capture id')
    const directory = await this.handshakeDirectory()
    const captures = parseHandshakeList(await client.run(handshakeListCommand(this.sudo, directory)))
    const capture = captures.find((item) => item.id === id)
    if (!capture) throw new Error('Capture not found; refresh the list')
    return parseWpaResults(capture, await client.run(wpaResultsCommand(this.sudo, directory)))
  }

  async getWpaSecStatus(): Promise<WpaSecStatus> {
    const client = this.ensureConnected()
    const uploads = async (): Promise<Pick<WpaSecStatus, 'uploads' | 'uploadsMessage'>> => {
      try { return parseWpaUploadStatus(await client.run(wpaSecStatusCommand(this.sudo))) }
      catch (err) { return { uploads: null, uploadsMessage: `Upload status unavailable: ${message(err)}` } }
    }
    const results = async (): Promise<Pick<WpaSecStatus, 'results' | 'resultsMessage'>> => {
      try {
        const results = summarizeWpaResults(await client.run(wpaResultsCommand(this.sudo, await this.handshakeDirectory())))
        return { results, resultsMessage: results ? 'Read from the locally downloaded results file.'
          : 'No downloaded WPA-sec results file. The plugin must download results before keys can be counted.' }
      } catch (err) { return { results: null, resultsMessage: `Downloaded results unavailable: ${message(err)}` } }
    }
    const [uploadStatus, resultStatus] = await Promise.all([uploads(), results()])
    return { ...uploadStatus, ...resultStatus, checkedAt: new Date().toISOString() }
  }

  async diagnostics(): Promise<DiagnosticCheck[]> {
    const client = this.ensureConnected()
    const checks = [
      ['Passwordless privileges', 'sudo -n true'],
      ['Pwnagotchi service', `${this.sudo}systemctl is-active pwnagotchi`],
      ['Bettercap service', `${this.sudo}systemctl is-active bettercap`],
      ['Configuration readable', `${this.sudo}test -r ${CONFIG_PATH}`],
      ['Live frame present', `${this.sudo}test -r /var/tmp/pwnagotchi/pwnagotchi.png`],
      ['Disk space', 'df -h /etc/pwnagotchi']
    ]
    return Promise.all(checks.map(async ([name, command]) => {
      try {
        const result = await client.exec(command)
        return { name, ok: result.code === 0, detail: result.stdout.trim() || result.stderr.trim() || (result.code === 0 ? 'OK' : 'Check failed') }
      } catch (error) {
        return { name, ok: false, detail: message(error) }
      }
    }))
  }

  private async replaceAndRestart(text: string, original: string, backupId: string, mode: DeviceMode): Promise<ApplyResult> {
    const client = this.ensureConnected()
    const upload = `/tmp/pwnagotchi-companion-${randomUUID()}.toml`
    let installed = false
    try {
      await client.writeFile(upload, text)
      await client.run(atomicReplaceCommand(this.sudo, upload, digest(original), digest(text)))
      installed = true
      await client.run(`rm -f ${shellQuote(upload)}`)
      await this.restartInMode(mode)
      const saved = await client.run(`${this.sudo}cat ${CONFIG_PATH}`)
      if (saved !== text) throw new Error('Saved configuration verification failed')
      this.config = parseToml(saved)
      return { ok: true, backupId, restarted: true }
    } catch (err) {
      let error = message(err)
      let rolledBack = false
      try {
        const actual = await client.run(`${this.sudo}cat ${CONFIG_PATH}`)
        if (actual === text) {
          await client.run(atomicReplaceCommand(this.sudo, `${BACKUP_DIR}/${backupId}`, digest(text), digest(original)))
          await this.restartInMode(mode)
          if (await client.run(`${this.sudo}cat ${CONFIG_PATH}`) !== original) {
            throw new Error('Rollback byte verification failed')
          }
          rolledBack = true
          error += '. Original configuration restored and service verified.'
        } else if (actual === original && !installed) {
          error += '. Original configuration is unchanged.'
        } else {
          throw new Error('Device configuration differs from both expected versions; refusing to overwrite it')
        }
        this.config = parseToml(original)
      } catch (recoveryError) {
        this.config = null
        error += `. Recovery failed: ${message(recoveryError)}. Backup retained: ${backupId}; reconnect and inspect the device.`
      }
      try {
        await client.run(`rm -f ${shellQuote(upload)}`)
      } catch (cleanupError) {
        error += `. Temporary upload cleanup failed: ${message(cleanupError)}`
      }
      return { ok: false, backupId, restarted: false, rolledBack, error }
    }
  }

  async setMode(mode: DeviceMode): Promise<void> {
    await this.mutate(async () => {
      if (mode !== 'AUTO' && mode !== 'MANU') throw new Error('Invalid device mode')
      if (!this.info?.modeSwitchSupported) throw new Error('This launcher does not support verified mode switching')
      const previous = await this.requireMode()
      if (previous === mode) return
      try {
        await this.restartInMode(mode, true)
      } catch (err) {
        try {
          await this.restartInMode(previous, true)
        } catch (recoveryError) {
          throw new Error(`${message(err)}. Previous mode recovery failed: ${message(recoveryError)}; reconnect and check the device.`)
        }
        throw new Error(`${message(err)}. Previous mode restored.`)
      }
    })
  }

  private async restartInMode(mode: DeviceMode, restartBettercap = false): Promise<void> {
    const client = this.ensureConnected()
    if (!this.info?.modeSwitchSupported) throw new Error('Cannot safely preserve mode with this launcher')
    const marker = mode === 'AUTO' ? '/root/.pwnagotchi-auto' : '/root/.pwnagotchi-manual'
    await client.run(`${this.sudo}sh -c ${shellQuote(`rm -f /root/.pwnagotchi-auto /root/.pwnagotchi-manual && touch ${marker}`)}`)
    if (restartBettercap) await client.run(`${this.sudo}systemctl restart bettercap`)
    await client.run(`${this.sudo}systemctl restart pwnagotchi`)
    let stable = 0
    for (let attempt = 0; attempt < 60; attempt++) {
      const active = await client.exec(`${this.sudo}systemctl is-active pwnagotchi`)
      const observed = active.code === 0 ? await this.readMode() : 'UNKNOWN'
      stable = observed === mode && active.stdout.trim() === 'active' ? stable + 1 : 0
      if (stable >= 3) {
        if (this.info) this.info.mode = mode
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    throw new Error(`Service did not stay active in ${mode} mode within 60 seconds`)
  }

  private async readMode(): Promise<DeviceInfo['mode']> {
    const client = this.ensureConnected()
    const [pid, table] = await Promise.all([
      client.run(`${this.sudo}systemctl show --property=MainPID --value pwnagotchi`),
      client.run(`${this.sudo}ps -eo pid=,ppid=,args=`)
    ])
    return modeFromProcesses(pid, table)
  }

  private async requireMode(): Promise<DeviceMode> {
    if (!this.info?.modeSwitchSupported) throw new Error('Cannot safely preserve mode with this launcher')
    const mode = await this.readMode()
    if (mode === 'UNKNOWN') throw new Error('Cannot determine the running mode; check that the service is running')
    return mode
  }

  private async mutate<T>(operation: () => Promise<T>): Promise<T> {
    this.ensureConnected()
    if (this.mutating) throw new Error('Another device operation is in progress')
    this.mutating = true
    try {
      return await operation()
    } finally {
      this.mutating = false
    }
  }

  private validateChanges(changes: ConfigChange[]): void {
    if (!Array.isArray(changes)) throw new Error('Invalid configuration changes')
    const paths = new Set<string>()
    for (const change of changes) {
      if (!change || typeof change.path !== 'string' ||
          change.path.split('.').some((part) => !part || ['__proto__', 'constructor', 'prototype'].includes(part)) ||
          paths.has(change.path)) throw new Error('Invalid or duplicate configuration path')
      paths.add(change.path)
      const value = change.value
      if (!(typeof value === 'string' || typeof value === 'boolean' ||
          (typeof value === 'number' && Number.isFinite(value)) ||
          (Array.isArray(value) && value.every((item) => typeof item === 'string')))) {
        throw new Error('Invalid configuration value')
      }
    }
  }

  private async loadConfig(): Promise<void> {
    const client = this.ensureConnected()
    const out = await client.run(`${this.sudo}cat ${CONFIG_PATH}`)
    try {
      this.config = parseToml(out)
    } catch (err) {
      throw new Error(
        `Could not parse ${CONFIG_PATH}: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  private async takeBackup(): Promise<string> {
    const client = this.ensureConnected()
    const stamp = new Date()
      .toISOString()
      .replace(/[-:T]/g, '')
      .slice(0, 14)
      .replace(/^(\d{8})/, '$1-')
    const id = `backup-${stamp}-${randomUUID()}.toml`
    const destination = `${BACKUP_DIR}/${id}`
    await client.run(`${this.sudo}install -d -m 700 ${BACKUP_DIR}`)
    // Stage privately and publish only a byte-verified copy. ln refuses to
    // replace an existing backup; the trap removes only this staging file.
    await client.run(
      `${this.sudo}sh -c 'umask 077; ` +
        `tmp=$(mktemp ${BACKUP_DIR}/.pending-XXXXXXXX) || exit 1; ` +
        `trap '\\''rm -f "$tmp"'\\'' EXIT; ` +
        `cat ${CONFIG_PATH} > "$tmp" && ` +
        `cmp -s ${CONFIG_PATH} "$tmp" && ln "$tmp" ${destination}'`
    )
    return id
  }

  private async probeInfo(): Promise<DeviceInfo> {
    const client = this.ensureConnected()
    const [hostname, model, version, mode, launcher] = await Promise.all([
      client.exec('hostname'),
      client.exec('cat /proc/device-tree/model 2>/dev/null'),
      client.exec('pwnagotchi --version 2>/dev/null || pwnagotchi-launcher --version 2>/dev/null'),
      this.readMode(),
      client.exec(`${this.sudo}sh -c 'cat /usr/bin/pwnagotchi-launcher /usr/bin/pwnlib'`)
    ])

    const versionMatch = version.stdout.match(/(\d+\.\d+[\w.]*)/)
    return {
      hostname: hostname.stdout.trim() || 'pwnagotchi',
      version: versionMatch?.[1] ?? 'unknown',
      fork: 'pwnagotchi',
      model: model.stdout.replace(/\0/g, '').trim() || 'unknown',
      uptimeSeconds: 0,
      mode,
      modeSwitchSupported: launcher.code === 0 && launcher.stdout.includes('is_auto_mode') &&
        launcher.stdout.includes('/root/.pwnagotchi-auto') && launcher.stdout.includes('/root/.pwnagotchi-manual'),
      connection: 'ssh'
    }

  }

  private ensureConnected(): SshClient {
    if (!this.client?.connected) throw new Error('Not connected to a device')
    return this.client
  }
}

function backupIdToIso(id: string): string {
  const m = id.match(/^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-[0-9a-f-]+)?\.toml$/)
  if (!m) return new Date(0).toISOString()
  const [, y, mo, d, h, mi, s] = m
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`
}

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
