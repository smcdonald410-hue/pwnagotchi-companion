import { describe, expect, it } from 'vitest'
import { createServer } from 'net'
import { validatePng } from '../src/main/device/display'
import { pluginFields } from '../src/shared/plugins'
import { connectionDiagnostics } from '../src/main/connectionDiagnostics'

describe('display validation', () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII='
  it('accepts a small PNG and rejects non-PNGs and oversized dimensions/data', () => {
    expect(validatePng(png).readUInt32BE(16)).toBe(1)
    expect(() => validatePng(Buffer.from('not a PNG').toString('base64'))).toThrow()
    const enormous = Buffer.from(png, 'base64')
    enormous.writeUInt32BE(4097, 16)
    expect(() => validatePng(enormous.toString('base64'))).toThrow('oversized')
    expect(() => validatePng('A'.repeat(3_000_001))).toThrow()
  })
})

describe('plugin fields', () => {
  it('uses upstream Bluetooth device paths and adapts existing legacy keys', () => {
    const canonical = pluginFields({}).find((plugin) => plugin.name === 'Bluetooth tether')!
    expect(canonical.fields.some((field) => field.path === 'main.plugins.bt-tether.devices.android-phone.mac')).toBe(true)
    const legacy = pluginFields({ main: { plugins: { bt_tether: { enabled: false, devices: { custom: { mac: '' } } } } } })
      .find((plugin) => plugin.name === 'Bluetooth tether')!
    expect(legacy.fields.some((field) => field.path === 'main.plugins.bt_tether.devices.custom.mac')).toBe(true)
  })
})

describe('connection diagnostics', () => {
  it('checks TCP reachability without claiming authentication success', async () => {
    const server = createServer((socket) => socket.end())
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('No test port')
      const checks = await connectionDiagnostics({ kind: 'ssh', host: '127.0.0.1', port: address.port })
      expect(checks.find((check) => check.name === 'SSH TCP connection')).toMatchObject({ ok: true })
      expect(checks[1].detail).toContain('does not verify credentials')
    } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) }
  })
})
