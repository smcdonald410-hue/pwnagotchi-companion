import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SshDeviceService } from '../src/main/device/SshDeviceService'
import { parseToml } from '../src/main/device/toml'
import type { DeviceMode } from '../src/shared/types'

let current = ''
let mode: DeviceMode = 'MANU'
let requestedMode: DeviceMode = 'MANU'
let failRestart = false
let failRecovery = false
const files = new Map<string, string>()

const transport = vi.hoisted(() => ({
  connected: true,
  connect: vi.fn(),
  disconnect: vi.fn(),
  run: vi.fn(),
  exec: vi.fn(),
  writeFile: vi.fn(),
  downloadFile: vi.fn()
}))

vi.mock('../src/main/device/ssh/SshClient', () => ({
  SshClient: class {
    connected = transport.connected
    connect = transport.connect
    disconnect = transport.disconnect
    run = transport.run
    exec = transport.exec
    writeFile = transport.writeFile
    downloadFile = transport.downloadFile
  }
}))

async function connectedService(): Promise<SshDeviceService> {
  const service = new SshDeviceService('unused-known-hosts.json')
  await service.connect({ kind: 'ssh', host: 'test-device', username: 'pi' })
  vi.clearAllMocks()
  return service
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  files.clear()
  current = 'main.name = "test-device"\n# Keep in the backup\n'
  mode = requestedMode = 'MANU'
  failRestart = failRecovery = false
  transport.run.mockImplementation(async (command: string) => {
    if (command.includes('systemctl show --property=MainPID')) return '100'
    if (command.includes('ps -eo pid=,ppid=,args=')) {
      return `100 1 bash /usr/bin/pwnagotchi-launcher\n101 100 /home/pi/.pwn/bin/python3 /home/pi/.pwn/bin/pwnagotchi${mode === 'MANU' ? ' --manual' : ''}`
    }
    if (command === 'sudo -n cat /etc/pwnagotchi/config.toml') return current
    const backup = command.match(/backup-\d{8}-\d{6}-[0-9a-f-]+\.toml/)?.[0]
    if (command.startsWith('sudo -n cat /etc/pwnagotchi/companion-backups/')) {
      const content = files.get(backup ?? '')
      if (content === undefined) throw new Error('Backup not found')
      return content
    }
    if (command.includes('ln "$tmp"') && backup) files.set(backup, current)
    if (command.includes('flock -n')) {
      if (failRecovery && backup) throw new Error('Rollback failed')
      const upload = command.match(/\/tmp\/pwnagotchi-companion-[0-9a-f-]+\.toml/)?.[0]
      const content = files.get(upload ?? backup ?? '')
      if (content === undefined) throw new Error('Replacement source missing')
      current = content
    }
    if (command.includes('touch /root/.pwnagotchi-')) {
      requestedMode = command.includes('touch /root/.pwnagotchi-auto') ? 'AUTO' : 'MANU'
    }
    if (command === 'sudo -n systemctl restart pwnagotchi') {
      if (failRestart) {
        failRestart = false
        throw new Error('Service restart failed')
      }
      mode = requestedMode
    }
    return ''
  })
  transport.writeFile.mockImplementation(async (path: string, text: string) => { files.set(path, text) })
  transport.exec.mockImplementation(async (command: string) => ({
    code: 0,
    stdout: command.includes('is-active') ? 'active\n' :
      command.includes('pwnlib') ? 'is_auto_mode /root/.pwnagotchi-auto /root/.pwnagotchi-manual' : 'test-device',
    stderr: ''
  }))
})

afterEach(() => vi.useRealTimers())

describe('SSH web UI shortcuts', () => {
  it('uses the configured Pwnagotchi port and Bettercap web UI port', async () => {
    current = 'main.name = "test-device"\nui.web.enabled = true\nui.web.port = 9090\n'
    const service = await connectedService()
    expect(service.getWebUiUrl('pwnagotchi')).toBe('http://test-device:9090/')
    expect(service.getWebUiUrl('bettercap')).toBe('http://test-device:8081/')
    await service.disconnect()
  })

  it('reports when the Pwnagotchi web UI is disabled', async () => {
    current = 'main.name = "test-device"\nui.web.enabled = false\n'
    const service = await connectedService()
    expect(() => service.getWebUiUrl('pwnagotchi')).toThrow('disabled')
    await service.disconnect()
  })
})

async function complete<T>(promise: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync()
  return promise
}

describe('SSH PwnStore operations', () => {
  const entry = { name: 'example', version: '1', category: 'Display', author: 'Example',
    description: 'Example plugin', download_url: 'https://example.test/example.py' }

  it('only installs an entry present and not already installed in the current store catalog', async () => {
    const service = await connectedService()
    transport.exec.mockResolvedValueOnce({ code: 0, stdout: JSON.stringify({ plugins: [entry], installed: [] }), stderr: '' })
      .mockResolvedValueOnce({ code: 0, stdout: '{"success":true}', stderr: '' })
      .mockResolvedValueOnce({ code: 0, stdout: JSON.stringify({ plugins: [entry], installed: ['example'] }), stderr: '' })
    await service.changeStorePlugin('install', 'example')
    expect(transport.exec).toHaveBeenCalledTimes(3)
    transport.exec.mockResolvedValueOnce({ code: 0, stdout: JSON.stringify({ plugins: [entry], installed: ['example'] }), stderr: '' })
    await expect(service.changeStorePlugin('install', 'example')).rejects.toThrow('status changed')
    expect(transport.exec).toHaveBeenCalledTimes(4)
  })

  it('does not trust a successful response when the store does not list the installed plugin', async () => {
    const service = await connectedService()
    const catalog = JSON.stringify({ plugins: [entry], installed: [] })
    transport.exec.mockResolvedValueOnce({ code: 0, stdout: catalog, stderr: '' })
      .mockResolvedValueOnce({ code: 0, stdout: '{"success":true}', stderr: '' })
      .mockResolvedValueOnce({ code: 0, stdout: catalog, stderr: '' })
    await expect(service.changeStorePlugin('install', 'example')).rejects.toThrow('does not confirm the change')
  })

  it('surfaces a PwnStore server error without embedding the remote script in the error', async () => {
    const service = await connectedService()
    transport.exec.mockResolvedValueOnce({ code: 1, stdout: '', stderr: 'Traceback\nRuntimeError: PwnStore returned HTTP 503 for /api/plugins\n' })
    await expect(service.getStorePlugins()).rejects.toThrow('PwnStore returned HTTP 503')
  })
})

describe('SSH handshake browser', () => {
  it('downloads captures from the configured directory and cleans up staging', async () => {
    const service = await connectedService()
    current = 'bettercap.handshakes = "/root/captures"\n'
    const originalRun = transport.run.getMockImplementation()!
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('find ') && command.includes('-printf')) return 'Lab.pcap\0' + '123\0' + '1795734000\0'
      if (command.startsWith('mktemp -d ')) return '/tmp/pwnagotchi-companion-0123456789\n'
      return originalRun(command)
    })
    expect(await service.downloadHandshakes(['Lab.pcap'], 'C:\\captures')).toEqual({ downloaded: 1, failures: [] })
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('/root/captures/Lab.pcap'))).toBe(true)
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('rmdir --'))).toBe(true)
    await expect(service.downloadHandshakes(['Lab.pcap', 'Lab.pcap'], 'C:\\captures')).rejects.toThrow('Invalid capture selection')
  })

  it('downloads listed captures through a private sudo staging directory and reports individual failures', async () => {
    const service = await connectedService()
    current = 'bettercap.handshakes = "/root/custom handshakes"\n'
    const originalRun = transport.run.getMockImplementation()!
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('find ') && command.includes('-printf')) return 'nested/Lab.pcap\0' + '123\0' + '1795734000\0'
      if (command.startsWith('mktemp -d ')) return '/tmp/pwnagotchi-companion-0123456789\n'
      return originalRun(command)
    })
    transport.downloadFile.mockRejectedValueOnce(new Error('File exists'))
    const result = await service.downloadHandshakes(['nested/Lab.pcap', 'missing.pcap'], 'C:\\captures')
    expect(result.downloaded).toBe(0)
    expect(result.failures).toEqual([
      { id: 'nested/Lab.pcap', error: 'File exists' },
      { id: 'missing.pcap', error: 'Capture not found; refresh the list' }
    ])
    expect(transport.downloadFile).toHaveBeenCalledWith('/tmp/pwnagotchi-companion-0123456789/capture', expect.stringContaining('Lab.pcap'))
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('sudo -n cp --no-dereference') &&
      String(command).includes('/root/custom handshakes/nested/Lab.pcap'))).toBe(true)
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('rmdir --'))).toBe(true)
  })

  it('rejects unsafe names and reports staging cleanup failures', async () => {
    const service = await connectedService()
    const originalRun = transport.run.getMockImplementation()!
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('find ') && command.includes('-printf')) return 'bad:name.pcap\0' + '1\0' + '1795734000\0' + 'good.pcap\0' + '1\0' + '1795734000\0'
      if (command.startsWith('mktemp -d ')) return '/tmp/pwnagotchi-companion-0123456789\n'
      if (command.includes('rmdir --')) throw new Error('cleanup denied')
      return originalRun(command)
    })
    const result = await service.downloadHandshakes(['bad:name.pcap', 'good.pcap'], 'C:\\captures')
    expect(result.downloaded).toBe(0)
    expect(result.failures[0].error).toContain('Filename is not supported')
    expect(result.failures[1].error).toContain('cleanup denied')
    expect(transport.downloadFile).toHaveBeenCalledTimes(1)
  })

  it('reads local WPA-sec counts and results without uploading, restarting, or returning keys in the summary', async () => {
    const service = await connectedService()
    const originalRun = transport.run.getMockImplementation()!
    const potfile = 'aabbccddeeff:001122334455:Lab:fixture-private-key\n'
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('sqlite3.connect')) return JSON.stringify({ counts: { pending: 2, uploaded: 1, invalid: 0 }, message: 'Local plugin records' })
      if (command.includes('wpa-sec.cracked.potfile')) return `${Buffer.byteLength(potfile)} 1795734000\n${Buffer.from(potfile).toString('base64')}`
      return originalRun(command)
    })
    const status = await service.getWpaSecStatus()
    expect(status.uploads).toEqual({ pending: 2, uploaded: 1, invalid: 0 })
    expect(status.results).toMatchObject({ keyCount: 1, networkCount: 1 })
    expect(JSON.stringify(status)).not.toContain('fixture-private-key')
    expect(transport.writeFile).not.toHaveBeenCalled()
    expect(transport.run.mock.calls.some(([command]) => /systemctl|curl|requests\./.test(String(command)))).toBe(false)
  })
  it('reports database failures separately while keeping valid downloaded-result counts', async () => {
    const service = await connectedService()
    const originalRun = transport.run.getMockImplementation()!
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('sqlite3.connect')) throw new Error('Unsupported database schema')
      if (command.includes('wpa-sec.cracked.potfile')) return '0 1795734000\n'
      return originalRun(command)
    })
    const status = await service.getWpaSecStatus()
    expect(status.uploads).toBeNull()
    expect(status.uploadsMessage).toContain('Unsupported database schema')
    expect(status.results?.keyCount).toBe(0)
  })
  it('does not invent zero keys when the results file is missing', async () => {
    const service = await connectedService()
    const originalRun = transport.run.getMockImplementation()!
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('sqlite3.connect')) return JSON.stringify({ counts: { pending: 0, uploaded: 0, invalid: 0 }, message: 'Empty local database' })
      if (command.includes('wpa-sec.cracked.potfile')) return 'MISSING\n'
      return originalRun(command)
    })
    const status = await service.getWpaSecStatus()
    expect(status.uploads?.uploaded).toBe(0)
    expect(status.results).toBeNull()
    expect(status.resultsMessage).toContain('No downloaded')
  })
  it('uses the configured directory and returns locally downloaded WPA keys without uploading or restarting', async () => {
    const service = await connectedService()
    current = 'bettercap.handshakes = "/root/custom handshakes"\n'
    const originalRun = transport.run.getMockImplementation()!
    const potfile = 'aabbccddeeff:001122334455:Authorized Lab:example:key\n'
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('find ') && command.includes('-printf')) return 'AuthorizedLab_aabbccddeeff.pcapng\0' + '123\0' + '1795734000\0'
      if (command.includes('wpa-sec.cracked.potfile')) return `${Buffer.byteLength(potfile)} 1795734000\n${Buffer.from(potfile).toString('base64')}`
      return originalRun(command)
    })
    const items = await service.listHandshakes()
    expect(items[0].bssid).toBe('aabbccddeeff')
    expect((await service.readHandshake(items[0].id)).keys[0].password).toBe('example:key')
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('/root/custom handshakes'))).toBe(true)
    expect(transport.writeFile).not.toHaveBeenCalled()
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('systemctl'))).toBe(false)
  })

  it('rejects unknown capture ids before reading results', async () => {
    const service = await connectedService()
    await expect(service.readHandshake('../outside.pcap')).rejects.toThrow('Capture not found')
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('wpa-sec.cracked.potfile'))).toBe(false)
  })
})

describe('SSH all-plugin editor', () => {
  function discovery(): void {
    const originalRun = transport.run.getMockImplementation()!
    transport.run.mockImplementation(async (command: string) => {
      if (command.includes('find_spec')) return JSON.stringify({
        names: ['wpa-sec', 'custom-plugin'],
        defaults: 'main.custom_plugins = "/usr/local/share/custom plugins"\nmain.plugins.wpa-sec.download_results = false\n'
      })
      return originalRun(command)
    })
  }
  it('discovers installed plugins and edits only selected overrides through verified backup/apply', async () => {
    const service = await connectedService()
    discovery()
    const catalog = await service.getPlugins()
    expect(catalog.map((plugin) => plugin.name)).toEqual(['custom-plugin', 'wpa-sec'])
    expect(transport.run.mock.calls.some(([command]) => String(command).includes('/usr/local/share/custom plugins'))).toBe(true)
    const original = current
    const diff = await service.previewPlugin('wpa-sec', 'download_results = true\napi_key = "fixture-private"\n')
    expect(JSON.stringify(diff)).not.toContain('fixture-private')
    expect(current).toBe(original)
    const result = await complete(service.applyImport())
    expect(result.ok).toBe(true)
    expect(parseToml(current).main).toEqual({ name: 'test-device', plugins: { 'wpa-sec': { download_results: true, api_key: 'fixture-private' } } })
    expect(files.get(result.backupId)).toBe(original)
  })
  it('rejects drift during plugin preview before allowing apply', async () => {
    const service = await connectedService()
    discovery()
    const originalRun = transport.run.getMockImplementation()!
    let reads = 0
    transport.run.mockImplementation(async (command: string) => {
      if (command === 'sudo -n cat /etc/pwnagotchi/config.toml' && ++reads === 3) current += 'main.lang = "de"\n'
      return originalRun(command)
    })
    await expect(service.previewPlugin('wpa-sec', 'download_results = true')).rejects.toThrow('Configuration changed')
    await expect(service.applyImport()).rejects.toThrow('Select and preview')
    expect(transport.writeFile).not.toHaveBeenCalled()
  })
})

describe('SSH backups', () => {
  it('creates distinct verified backups without uploading config or restarting', async () => {
    const service = await connectedService()
    const original = await service.getConfig()
    const first = await service.createBackup()
    const second = await service.createBackup()

    expect(first.id).not.toBe(second.id)
    expect(Number.isNaN(Date.parse(first.createdAt))).toBe(false)
    expect(await service.getConfig()).toEqual(original)
    expect(transport.writeFile).not.toHaveBeenCalled()
    const commands = transport.run.mock.calls.map(([command]) => String(command))
    expect(commands.some((command) => command.includes('systemctl'))).toBe(false)
    expect(commands.some((command) => command.includes('install -d -m 700'))).toBe(true)
    const copy = commands.find((command) => command.includes('mktemp'))
    expect(copy).toContain('umask 077')
    expect(copy).toContain('cmp -s /etc/pwnagotchi/config.toml "$tmp" && ln "$tmp"')
    expect(copy).toContain(first.id)
  })

  describe('SSH Apply and Restore', () => {
    const edits = [{ path: 'ui.faces.happy', value: '(^_^)' }]

    it('applies exactly the reviewed edit and restores the original bytes and mode', async () => {
      const service = await connectedService()
      const original = current
      expect(await service.previewChanges(edits)).toHaveLength(1)
      const result = await complete(service.applyChanges(edits))
      expect(result.ok).toBe(true)
      expect(parseToml(current).ui).toEqual({ faces: { happy: '(^_^)' } })
      expect(parseToml(current).main).toEqual({ name: 'test-device' })
      expect(files.get(result.backupId)).toBe(original)
      expect(mode).toBe('MANU')
      expect((await service.getConfig()).ui).toEqual({ faces: { happy: '(^_^)' } })
      await complete(service.restoreBackup(result.backupId))
      expect(current).toBe(original)
      expect(mode).toBe('MANU')
    })

    it('rejects a stale or missing preview without uploading or restarting', async () => {
      const service = await connectedService()
      await expect(service.applyChanges(edits)).rejects.toThrow('Review')
      await service.previewChanges(edits)
      current += 'main.lang = "de"\n'
      await expect(service.applyChanges(edits)).rejects.toThrow('Configuration changed')
      expect(transport.writeFile).not.toHaveBeenCalled()
    })

    it('restores and verifies the original configuration when restart fails', async () => {
      const service = await connectedService()
      const original = current
      await service.previewChanges(edits)
      failRestart = true
      const result = await complete(service.applyChanges(edits))
      expect(result.ok).toBe(false)
      expect(result.rolledBack).toBe(true)
      expect(result.error).toContain('Original configuration restored')
      expect(current).toBe(original)
      expect(mode).toBe('MANU')
    })

    it('reports recovery failure and retains the exact original backup', async () => {
      const service = await connectedService()
      const original = current
      await service.previewChanges(edits)
      failRestart = failRecovery = true
      const result = await complete(service.applyChanges(edits))
      expect(result.ok).toBe(false)
      expect(result.rolledBack).toBe(false)
      expect(result.error).toContain('Recovery failed')
      expect(files.get(result.backupId)).toBe(original)
    })

    it('rejects a missing backup before changing configuration or restarting', async () => {
      const service = await connectedService()
      const original = current
      await expect(service.restoreBackup('backup-20261126-170000.toml')).rejects.toThrow('Backup not found')
      expect(current).toBe(original)
      expect(transport.writeFile).not.toHaveBeenCalled()
    })

    it('imports exact backup bytes with a prior preview and retains the old file for export', async () => {
      const service = await connectedService()
      const original = current
      const imported = 'main.name = "test-device"\n# imported formatting\nui.faces.happy = "(imported)"\n'
      expect(await service.previewImport(imported)).toEqual(['ui'])
      expect(current).toBe(original)
      const result = await complete(service.applyImport())
      expect(result.ok).toBe(true)
      expect(current).toBe(imported)
      expect(await service.exportBackup(result.backupId)).toBe(original)
    })

    it('rejects a stale import without uploading or changing configuration', async () => {
      const service = await connectedService()
      await service.previewImport('main.name = "test-device"\n')
      current += 'main.lang = "de"\n'
      const expected = current
      await expect(service.applyImport()).rejects.toThrow('Configuration changed')
      expect(current).toBe(expected)
      expect(transport.writeFile).not.toHaveBeenCalled()
    })

    it('rejects malformed imports and traversal backup IDs', async () => {
      const service = await connectedService()
      await expect(service.previewImport('invalid = [')).rejects.toThrow()
      await expect(service.exportBackup('../config.toml')).rejects.toThrow('Invalid backup')
    })
  })

  describe('SSH mode switching', () => {
    it('switches both ways, verifies process mode, and leaves config untouched', async () => {
      const service = await connectedService()
      const original = current
      await complete(service.setMode('AUTO'))
      expect(mode).toBe('AUTO')
      expect((await service.getStatus()).info?.mode).toBe('AUTO')
      await complete(service.setMode('MANU'))
      expect(mode).toBe('MANU')
      expect(current).toBe(original)
      expect(transport.writeFile).not.toHaveBeenCalled()
      const commands = transport.run.mock.calls.map(([command]) => String(command))
      expect(commands.findIndex((command) => command.includes('touch /root/.pwnagotchi-auto')))
        .toBeLessThan(commands.indexOf('sudo -n systemctl restart bettercap'))
    })

    it('rejects an unsupported launcher without creating mode markers', async () => {
      transport.exec.mockResolvedValue({ code: 0, stdout: 'unrecognized launcher', stderr: '' })
      const service = await connectedService()
      await expect(service.setMode('AUTO')).rejects.toThrow('does not support')
      expect(transport.run.mock.calls.some(([command]) => String(command).includes('touch '))).toBe(false)
    })

    it('recovers the previous mode when the switch fails', async () => {
      const service = await connectedService()
      failRestart = true
      const operation = service.setMode('AUTO')
      const assertion = expect(operation).rejects.toThrow('Previous mode restored')
      await vi.runAllTimersAsync()
      await assertion
      expect(mode).toBe('MANU')
    })

    it('does not claim success when the service never becomes active', async () => {
      const service = await connectedService()
      transport.exec.mockResolvedValue({ code: 3, stdout: 'failed\n', stderr: '' })
      const operation = service.setMode('AUTO')
      const assertion = expect(operation).rejects.toThrow('Previous mode recovery failed')
      await vi.runAllTimersAsync()
      await assertion
    })

    it('prevents a second mutation while a mode change is running', async () => {
      const service = await connectedService()
      const operation = service.setMode('AUTO')
      await expect(service.createBackup()).rejects.toThrow('operation is in progress')
      await expect(service.disconnect()).rejects.toThrow('Wait')
      await complete(operation)
    })
  })

  it('reports copy or verification failure rather than returning a backup', async () => {
    const service = await connectedService()
    transport.run.mockResolvedValueOnce('').mockRejectedValueOnce(new Error('Copy verification failed'))
    await expect(service.createBackup()).rejects.toThrow('Copy verification failed')
  })

  it('lists both old timestamp-only and new unique backup names', async () => {
    const service = await connectedService()
    const old = 'backup-20261126-173000.toml'
    const recent = 'backup-20261126-174000-12345678-1234-1234-1234-123456789abc.toml'
    transport.run.mockResolvedValue(`${old}\n.pending-ABCDEFGH\n${recent}\nnot-a-backup\n`)
    expect(await service.listBackups()).toEqual([
      { id: recent, createdAt: '2026-11-26T17:40:00Z', label: 'On-device config backup' },
      { id: old, createdAt: '2026-11-26T17:30:00Z', label: 'On-device config backup' }
    ])
  })

  it('surfaces listing permission failures', async () => {
    const service = await connectedService()
    transport.run.mockRejectedValue(new Error('Permission denied'))
    await expect(service.listBackups()).rejects.toThrow('Permission denied')
  })

  it('rejects manual backups when disconnected', async () => {
    await expect(new SshDeviceService('unused').createBackup()).rejects.toThrow('Not connected')
  })
})
