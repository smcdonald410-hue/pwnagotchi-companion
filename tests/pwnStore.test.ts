import { describe, expect, it } from 'vitest'
import { parseStoreCatalog, parseStoreResult, storeCommand } from '../src/main/device/pwnStore'

const plugin = { name: 'instattack', version: '1.1.0', category: 'Attack', author: 'Author', description: 'Example', download_url: 'https://example.test/plugin.zip' }

describe('PwnStore integration', () => {
  it('reads catalog metadata and reports the store installation state', () => {
    const result = parseStoreCatalog(JSON.stringify({ plugins: [plugin], installed: ['instattack'] }))
    expect(result).toEqual([{ name: plugin.name, version: plugin.version, category: plugin.category,
      author: plugin.author, description: plugin.description, source: plugin.download_url, installed: true }])
    expect(parseStoreCatalog(JSON.stringify({ plugins: [plugin], installed: [] }))[0].installed).toBe(false)
  })

  it('reports unavailable or malformed catalogs instead of claiming no plugins exist', () => {
    expect(() => parseStoreCatalog('{"plugins":[],"installed":[]}')).toThrow('empty catalog')
    expect(() => parseStoreCatalog('{"plugins":[{}],"installed":[]}')).toThrow('metadata')
    expect(() => parseStoreCatalog(JSON.stringify({ plugins: [plugin, plugin], installed: [] }))).toThrow('metadata')
    expect(() => parseStoreCatalog('not json')).toThrow('invalid JSON')
  })

  it('rejects unsafe operation names and surfaces installer errors and unknown outcomes', () => {
    expect(() => storeCommand('sudo -n ', 'install', '../escape')).toThrow('Invalid')
    expect(() => parseStoreResult('{"success":false,"error":"download failed"}')).toThrow('download failed')
    expect(() => parseStoreResult('{}')).toThrow('outcome is unknown')
    expect(() => parseStoreResult('{"success":true}')).not.toThrow()
  })
})
