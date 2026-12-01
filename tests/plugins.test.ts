import { describe, expect, it } from 'vitest'
import { parsePluginDiscovery, pluginCatalog, replacePlugin } from '../src/main/device/plugins'
import { parseToml } from '../src/main/device/toml'
import { setPluginBoolean } from '../src/shared/pluginSettings'

describe('plugin action buttons', () => {
  it('enables downloads without enabling the plugin or dropping existing options', () => {
    const draft = 'enabled = false\napi_key = "fixture-secret"\nchannels = [1, 6]\n[custom]\nthreshold = 0.5\n'
    const next = parseToml(setPluginBoolean(draft, 'download_results', true))
    expect(next).toEqual({ ...parseToml(draft), download_results: true })
  })

  it('can explicitly disable default-enabled plugins and re-enable disabled ones', () => {
    expect(parseToml(setPluginBoolean('', 'enabled', false))).toEqual({ enabled: false })
    const draft = 'enabled = false\ndownload_results = true\n'
    expect(parseToml(setPluginBoolean(draft, 'enabled', true))).toEqual({ enabled: true, download_results: true })
  })

  it('reports malformed TOML without falling back to an empty plugin configuration', () => {
    expect(() => setPluginBoolean('api_key = ', 'enabled', false)).toThrow('Fix the TOML syntax')
  })
})

describe('all-plugin configuration editing', () => {
  it('includes installed, unconfigured, custom, and configured-only plugins without applying defaults', () => {
    const config = parseToml('main.plugins.existing.enabled = true\nmain.plugins.missing.token = "fixture-secret"\n')
    const defaults = parseToml('main.plugins.custom.channels = [1, 6, 11]\n')
    const catalog = pluginCatalog(config, ['existing', 'custom'], defaults)
    expect(catalog.map((plugin) => plugin.name)).toEqual(['custom', 'existing', 'missing'])
    expect(catalog[0].installed).toBe(true)
    expect(parseToml(catalog[0].configuration)).toEqual({})
    expect(parseToml(catalog[0].defaults)).toEqual({ channels: [1, 6, 11] })
    expect(catalog[2].installed).toBe(false)
    expect(config.main).toEqual({ plugins: { existing: { enabled: true }, missing: { token: 'fixture-secret' } } })
  })

  it('replaces only the selected plugin while supporting nested options, arrays, dates, and dotted plugin names', () => {
    const config = parseToml('main.name = "unchanged"\nmain.plugins."custom.plugin".removed = 1\nmain.plugins.other.enabled = true\ncustom.date = 2026-11-26\n')
    const replacement = replacePlugin(config, 'custom.plugin',
      'enabled = true\nchannels = [1, 6, 11]\ndate = 2026-11-27\n[settings]\nthreshold = 0.5\n')
    const next = parseToml(replacement)
    expect(next.main).toEqual({ name: 'unchanged', plugins: {
      other: { enabled: true },
      'custom.plugin': parseToml('enabled = true\nchannels = [1, 6, 11]\ndate = 2026-11-27\n[settings]\nthreshold = 0.5\n')
    } })
    expect(next.custom).toEqual(config.custom)
    expect(replacement).toContain('date = 2026-11-26')
    expect(replacement).toContain('date = 2026-11-27')
    expect(config.main).toEqual({ name: 'unchanged', plugins: { 'custom.plugin': { removed: 1 }, other: { enabled: true } } })
  })

  it('validates discovery responses and rejects invalid edits instead of changing unrelated values', () => {
    expect(parsePluginDiscovery(JSON.stringify({ names: ['custom'], defaults: 'main.plugins.custom.enabled = false\n' })).names).toEqual(['custom'])
    expect(() => parsePluginDiscovery('not JSON')).toThrow('Invalid')
    expect(() => parsePluginDiscovery(JSON.stringify({ names: ['__proto__'], defaults: '' }))).toThrow('Invalid')
    expect(() => replacePlugin({}, '__proto__', 'enabled = true')).toThrow('Invalid')
    expect(() => replacePlugin({ main: 'invalid' }, 'custom', '')).toThrow('main must be a TOML table')
    expect(() => replacePlugin({}, 'custom', 'enabled = ')).toThrow()
    expect(() => replacePlugin({}, 'custom', 'x'.repeat(2_000_001))).toThrow('2 MB')
  })
})
