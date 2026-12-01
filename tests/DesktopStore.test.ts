import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { DesktopStore, validatePreset, validateProfile } from '../src/main/DesktopStore'

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    for (const name of await readdir(directory)) await rm(join(directory, name))
    await rmdir(directory)
  }
})

async function store(): Promise<{ store: DesktopStore; path: string }> {
  const directory = await mkdtemp(join(tmpdir(), 'companion-store-test-'))
  directories.push(directory)
  const path = join(directory, 'settings.json')
  return { store: new DesktopStore(path), path }
}

describe('desktop profiles and presets', () => {
  it('persists only profile connection metadata, never supplied secrets', async () => {
    const { store: settings, path } = await store()
    const profile = await settings.saveProfile({
      name: 'Pi', host: '10.0.0.2', port: 22, username: 'pi', privateKeyPath: 'dummy-key-path',
      password: 'test-only-password', passphrase: 'test-only-passphrase', privateKey: 'test-only-key'
    })
    expect(await settings.listProfiles()).toEqual([profile])
    const text = await readFile(path, 'utf8')
    expect(text).not.toContain('test-only')
    expect(text).not.toContain('"password"')
    await settings.deleteProfile(profile.id)
    expect(await settings.listProfiles()).toEqual([])
  })

  it('serializes simultaneous profile and preset writes without losing either', async () => {
    const { store: settings } = await store()
    await Promise.all([
      settings.saveProfile({ name: 'Pi', host: 'test-device', port: 22, username: 'pi' }),
      settings.savePreset({ name: 'Friendly', faces: { happy: '(^_^)' } })
    ])
    expect(await settings.listProfiles()).toHaveLength(1)
    expect(await settings.listPresets()).toHaveLength(1)
  })

  it('rejects corrupt storage rather than overwriting it with empty defaults', async () => {
    const { store: settings, path } = await store()
    await writeFile(path, '{"broken":true}')
    await expect(settings.savePreset({ name: 'Faces', faces: { happy: '(^_^)' } })).rejects.toThrow('invalid')
    expect(await readFile(path, 'utf8')).toBe('{"broken":true}')
  })

  it('rejects invalid profiles and unknown/polluting preset keys', () => {
    expect(() => validateProfile({ name: 'Pi', host: 'x', port: 0, username: 'pi' })).toThrow('Invalid')
    expect(() => validatePreset({ name: 'Bad', faces: { password: 'not-a-face' } })).toThrow('Invalid')
    expect(() => validatePreset(JSON.parse('{"name":"Bad","faces":{"__proto__":"not-a-face"}}'))).toThrow('Invalid')
  })
})
