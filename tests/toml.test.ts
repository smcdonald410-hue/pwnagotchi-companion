import { describe, expect, it } from 'vitest'
import { applyChangesToTree, parseToml, serializeToml } from '../src/main/device/toml'
import { getPath } from '../src/shared/configPath'

const SAMPLE = `
main.name = "pwnagotchi"
main.lang = "en"
main.whitelist = [ "HomeNet" ]

main.plugins.grid.enabled = true
main.plugins.some_unknown_plugin.enabled = true
main.plugins.some_unknown_plugin.obscure_option = 42

personality.deauth = true
personality.channels = [ 1, 6, 11 ]

ui.display.enabled = true
ui.display.type = "waveshare_2"
ui.faces.happy = "(•‿‿•)"

[bettercap]
handshakes = "/root/handshakes"
silence = [ "ble.device.new", "wifi.client.lost" ]
`

describe('TOML config round-trip', () => {
  it('preserves numeric arrays and TOML dates while editing a face', () => {
    const tree = parseToml('custom.channels = [1, 6, 11]\ncustom.date = 2026-11-26\n')
    const next = applyChangesToTree(tree, [{ path: 'ui.faces.happy', value: '(^_^)' }])
    const output = serializeToml(next)
    expect(output).toContain('2026-11-26')
    expect(output).not.toContain('"2026-11-26')
    expect(parseToml(output).custom).toEqual(tree.custom)
  })
  it('parses dotted-key pwnagotchi config into a nested tree', () => {
    const tree = parseToml(SAMPLE)
    expect(getPath(tree, 'main.name')).toBe('pwnagotchi')
    expect(getPath(tree, 'main.plugins.grid.enabled')).toBe(true)
    expect(getPath(tree, 'bettercap.handshakes')).toBe('/root/handshakes')
  })

  it('applies changes and survives serialize/parse with unknown keys intact', () => {
    const tree = parseToml(SAMPLE)
    const next = applyChangesToTree(tree, [
      { path: 'main.name', value: 'bandit' },
      { path: 'ui.display.type', value: 'inky' },
      { path: 'personality.channels', value: [] }
    ])

    const reparsed = parseToml(serializeToml(next))
    expect(getPath(reparsed, 'main.name')).toBe('bandit')
    expect(getPath(reparsed, 'ui.display.type')).toBe('inky')
    // Settings the app knows nothing about must survive untouched.
    expect(getPath(reparsed, 'main.plugins.some_unknown_plugin.obscure_option')).toBe(42)
    expect(getPath(reparsed, 'bettercap.silence')).toEqual(['ble.device.new', 'wifi.client.lost'])
    expect(getPath(reparsed, 'ui.faces.happy')).toBe('(•‿‿•)')
  })

  it('does not mutate the original tree when applying changes', () => {
    const tree = parseToml(SAMPLE)
    applyChangesToTree(tree, [{ path: 'main.name', value: 'changed' }])
    expect(getPath(tree, 'main.name')).toBe('pwnagotchi')
  })

  it('preserves value types through a full round-trip', () => {
    const tree = parseToml(SAMPLE)
    const reparsed = parseToml(serializeToml(tree))
    expect(reparsed).toEqual(tree)
  })
})
