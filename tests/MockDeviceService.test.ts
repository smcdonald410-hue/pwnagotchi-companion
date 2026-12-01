import { describe, expect, it } from 'vitest'
import { MockDeviceService } from '../src/main/device/MockDeviceService'
import { getPath } from '../src/shared/configPath'
import type { ConfigTree } from '../src/shared/types'

async function connectedService(): Promise<MockDeviceService> {
  const service = new MockDeviceService()
  await service.connect({ kind: 'mock' })
  return service
}

describe('MockDeviceService', () => {
  it('labels local WPA-sec status as simulated and requires a connection', async () => {
    const service = await connectedService()
    const before = await service.getConfig()
    const status = await service.getWpaSecStatus()
    expect(status.uploads).toEqual({ pending: 1, uploaded: 1, invalid: 1 })
    expect(status.uploadsMessage).toContain('SIMULATED')
    expect(status.results?.keyCount).toBe(1)
    expect(await service.getConfig()).toEqual(before)
    await service.disconnect()
    await expect(service.getWpaSecStatus()).rejects.toThrow('Not connected')
  })
  it('edits unconfigured plugins with a private review and preserves other plugins and settings', async () => {
    const service = await connectedService()
    const before = await service.getConfig()
    const plugin = (await service.getPlugins()).find((plugin) => plugin.name === 'wpa-sec')!
    expect(plugin.installed).toBe(true)
    expect(plugin.configuration.trim()).toBe('')
    const diff = await service.previewPlugin('wpa-sec', 'enabled = false\ndownload_results = true\napi_key = "fixture-secret"\nchannels = [1, 6]\n')
    expect(JSON.stringify(diff)).not.toContain('fixture-secret')
    expect(await service.getConfig()).toEqual(before)
    const result = await service.applyImport()
    expect(result.ok).toBe(true)
    expect(getPath(await service.getConfig(), 'main.plugins.wpa-sec')).toEqual({
      enabled: false, download_results: true, api_key: 'fixture-secret', channels: [1, 6]
    })
    expect(getPath(await service.getConfig(), 'main.plugins.gps')).toEqual(getPath(before, 'main.plugins.gps'))
    await service.restoreBackup(result.backupId)
    expect(await service.getConfig()).toEqual(before)
  })
  it('browses simulated captures and returns only labeled example keys without changing configuration', async () => {
    const service = await connectedService()
    const original = await service.getConfig()
    const captures = await service.listHandshakes()
    expect(captures).toHaveLength((await service.getStatus()).handshakes)
    expect(captures.some((item) => item.fileName.endsWith('.pcapng'))).toBe(true)
    const details = await service.readHandshake(captures[0].id)
    expect(details.resultsMessage).toContain('SIMULATED')
    expect(details.keys[0].password).toBe('simulated-example-key')
    expect((await service.readHandshake(captures[1].id)).keys).toEqual([])
    await expect(service.readHandshake('../outside.pcap')).rejects.toThrow('Capture not found')
    expect(await service.getConfig()).toEqual(original)
    await service.disconnect()
    await expect(service.listHandshakes()).rejects.toThrow('Not connected')
  })
  it('previews/imports a backup without returning secret values in the path summary', async () => {
    const service = await connectedService()
    const before = await service.getConfig()
    const preview = await service.previewImport('main.name = "imported"\nui.web.password = "test-only-value"\n')
    expect(preview.join(' ')).not.toContain('test-only-value')
    expect(await service.getConfig()).toEqual(before)
    const result = await service.applyImport()
    expect(result.ok).toBe(true)
    await service.restoreBackup(result.backupId)
    expect(await service.getConfig()).toEqual(before)
  })
  it('switches mode without changing configuration', async () => {
    const service = await connectedService()
    const original = await service.getConfig()
    await service.setMode('MANU')
    expect((await service.getStatus()).info?.mode).toBe('MANU')
    await service.setMode('AUTO')
    expect((await service.getStatus()).info?.mode).toBe('AUTO')
    expect(await service.getConfig()).toEqual(original)
  })
  it('creates manual backups without changing the config', async () => {
    const service = await connectedService()
    const original = await service.getConfig()
    const backup = await service.createBackup()
    expect(await service.getConfig()).toEqual(original)
    expect(await service.listBackups()).toContainEqual(backup)
    await service.disconnect()
    await expect(service.createBackup()).rejects.toThrow('Not connected')
  })
  it('applies changes while preserving unrelated and unknown settings', async () => {
    const service = await connectedService()
    const before = await service.getConfig()

    const result = await service.applyChanges([
      { path: 'main.name', value: 'bandit' },
      { path: 'ui.display.type', value: 'inky' }
    ])
    expect(result.ok).toBe(true)
    expect(result.restarted).toBe(true)

    const after = await service.getConfig()
    expect(getPath(after, 'main.name')).toBe('bandit')
    expect(getPath(after, 'ui.display.type')).toBe('inky')
    // Settings the UI never touches must survive a save untouched.
    expect(getPath(after, 'bettercap.handshakes')).toBe(getPath(before, 'bettercap.handshakes'))
    expect(getPath(after, 'fs.memory.mounts.log.size')).toBe('50M')
    expect(getPath(after, 'main.plugins.gps.device')).toBe('/dev/ttyUSB0')
  })

  it('creates a backup on apply and restores it exactly', async () => {
    const service = await connectedService()
    const original = await service.getConfig()

    const result = await service.applyChanges([
      { path: 'main.name', value: 'changed' },
      { path: 'personality.deauth', value: false }
    ])
    const backups = await service.listBackups()
    expect(backups.some((b) => b.id === result.backupId)).toBe(true)

    await service.restoreBackup(result.backupId)
    const restored = await service.getConfig()
    expect(restored).toEqual(original)
  })

  it('previewChanges reports only real differences and does not modify config', async () => {
    const service = await connectedService()
    const before = await service.getConfig()

    const diff = await service.previewChanges([
      { path: 'main.name', value: 'pwnagotchi' }, // unchanged
      { path: 'main.lang', value: 'de' } // changed
    ])
    expect(diff).toHaveLength(1)
    expect(diff[0].path).toBe('main.lang')
    expect(diff[0].oldValue).toBe('"en"')
    expect(diff[0].newValue).toBe('"de"')

    expect(await service.getConfig()).toEqual(before)
  })

  it('rejects operations when not connected', async () => {
    const service = new MockDeviceService()
    await expect(service.getConfig()).rejects.toThrow('Not connected')
  })

  it('rejects ssh connections until implemented', async () => {
    const service = new MockDeviceService()
    await expect(service.connect({ kind: 'ssh', host: '10.0.0.2' })).rejects.toThrow(
      /not implemented/
    )
  })
})

describe('config path helpers', () => {
  it('setPath creates intermediate objects without clobbering siblings', async () => {
    const { setPath } = await import('../src/shared/configPath')
    const tree: ConfigTree = { a: { keep: 1 } }
    setPath(tree, 'a.b.c', true)
    expect(getPath(tree, 'a.keep')).toBe(1)
    expect(getPath(tree, 'a.b.c')).toBe(true)
  })
})
