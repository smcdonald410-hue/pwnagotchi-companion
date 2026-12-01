import { randomUUID } from 'crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'fs/promises'
import { dirname } from 'path'
import type { AppearancePreset, DeviceProfile } from '../shared/types'
import { DEFAULT_FACES } from '../shared/faces'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateProfile(value: unknown): DeviceProfile {
  if (!record(value) || typeof value.name !== 'string' || !value.name.trim() ||
      typeof value.host !== 'string' || !value.host.trim() ||
      typeof value.username !== 'string' || !value.username.trim() ||
      typeof value.port !== 'number' || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535 ||
      (value.privateKeyPath !== undefined && typeof value.privateKeyPath !== 'string') ||
      (value.id !== undefined && typeof value.id !== 'string')) throw new Error('Invalid device profile')
  return {
    id: value.id || randomUUID(),
    name: value.name.trim(), host: value.host.trim(), port: value.port,
    username: value.username.trim(),
    ...(value.privateKeyPath ? { privateKeyPath: value.privateKeyPath } : {})
  }
}

export function validatePreset(value: unknown): AppearancePreset {
  if (!record(value) || typeof value.name !== 'string' || !value.name.trim() || !record(value.faces) ||
      (value.id !== undefined && typeof value.id !== 'string')) throw new Error('Invalid appearance preset')
  const faces: Record<string, string> = {}
  for (const [key, face] of Object.entries(value.faces)) {
    if (!Object.hasOwn(DEFAULT_FACES, key) || typeof face !== 'string' || face.length > 100) throw new Error('Invalid preset face')
    faces[key] = face
  }
  if (!Object.keys(faces).length) throw new Error('Preset must contain at least one face')
  return { id: value.id || randomUUID(), name: value.name.trim(), faces }
}

export class DesktopStore {
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private readonly path: string) {}

  private async read(): Promise<{ profiles: DeviceProfile[]; presets: AppearancePreset[] }> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { profiles: [], presets: [] }
      throw error
    }
    const value: unknown = JSON.parse(text)
    if (!record(value) || !Array.isArray(value.profiles) || !Array.isArray(value.presets)) {
      throw new Error('Local profiles/presets file is invalid; it was not overwritten')
    }
    if ([...value.profiles, ...value.presets].some((item) => !record(item) || typeof item.id !== 'string' || !item.id)) {
      throw new Error('Stored profile/preset identifiers are invalid')
    }
    return { profiles: value.profiles.map(validateProfile), presets: value.presets.map(validatePreset) }
  }

  async listProfiles(): Promise<DeviceProfile[]> { return (await this.read()).profiles }
  async listPresets(): Promise<AppearancePreset[]> { return (await this.read()).presets }

  private edit(update: (data: { profiles: DeviceProfile[]; presets: AppearancePreset[] }) => void): Promise<void> {
    const operation = this.queue.then(async () => {
      const data = await this.read()
      update(data)
      await mkdir(dirname(this.path), { recursive: true })
      const temp = `${this.path}.${randomUUID()}.tmp`
      await writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' })
      try { await rename(temp, this.path) }
      catch (error) {
        try { await unlink(temp) }
        catch (cleanupError) { throw new Error(`Settings save and temporary-file cleanup failed: ${String(error)}; ${String(cleanupError)}`) }
        throw error
      }
    })
    this.queue = operation.catch(() => undefined) // Caller receives the error; keep later edits usable.
    return operation
  }

  async saveProfile(value: unknown): Promise<DeviceProfile> {
    const profile = validateProfile(value)
    await this.edit((data) => { data.profiles = [...data.profiles.filter((p) => p.id !== profile.id), profile] })
    return profile
  }
  async savePreset(value: unknown): Promise<AppearancePreset> {
    const preset = validatePreset(value)
    await this.edit((data) => { data.presets = [...data.presets.filter((p) => p.id !== preset.id), preset] })
    return preset
  }
  async deleteProfile(id: string): Promise<void> {
    await this.edit((data) => {
      if (typeof id !== 'string' || !data.profiles.some((p) => p.id === id)) throw new Error('Profile not found')
      data.profiles = data.profiles.filter((p) => p.id !== id)
    })
  }
  async deletePreset(id: string): Promise<void> {
    await this.edit((data) => {
      if (typeof id !== 'string' || !data.presets.some((p) => p.id === id)) throw new Error('Preset not found')
      data.presets = data.presets.filter((p) => p.id !== id)
    })
  }
}
