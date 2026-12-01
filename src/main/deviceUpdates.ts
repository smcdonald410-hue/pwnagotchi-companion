import type { DeviceArchitecture, DeviceRelease, DeviceUpdateCheck } from '../shared/types'

export const RELEASES_API = 'https://api.github.com/repos/jayofelony/pwnagotchi/releases?per_page=20'

export function compareVersions(a: string, b: string): number {
  const parts = (value: string): number[] => {
    const match = value.match(/^v?(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-(\d+))?$/)
    if (!match) throw new Error(`Unsupported Pwnagotchi version: ${value}`)
    const components = match.slice(1).map((part) => Number(part ?? 0))
    if (!components.every(Number.isSafeInteger)) throw new Error(`Unsupported Pwnagotchi version: ${value}`)
    return components
  }
  const first = parts(a)
  const second = parts(b)
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const difference = (first[index] ?? 0) - (second[index] ?? 0)
    if (difference) return Math.sign(difference)
  }
  return 0
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function releaseUrl(version: string): string {
  compareVersions(version, version)
  return `https://github.com/jayofelony/pwnagotchi/releases/tag/v${version.replace(/^v/, '')}`
}

export function evaluateReleases(value: unknown, currentVersion: string, architecture: DeviceArchitecture): DeviceUpdateCheck {
  compareVersions(currentVersion, currentVersion)
  if (architecture !== '32bit' && architecture !== '64bit') throw new Error('Select the device image architecture')
  if (!Array.isArray(value) || value.length > 20) throw new Error('Invalid release response')
  const releases: DeviceRelease[] = []
  for (const item of value) {
    if (!record(item) || typeof item.draft !== 'boolean' || typeof item.prerelease !== 'boolean') throw new Error('Invalid release metadata')
    if (item.draft || item.prerelease) continue
    if (typeof item.tag_name !== 'string' || typeof item.published_at !== 'string' ||
      !Number.isFinite(Date.parse(item.published_at)) || !(item.body === null || typeof item.body === 'string') ||
      !Array.isArray(item.assets)) throw new Error('Invalid release metadata')
    const version = item.tag_name.replace(/^v/, '')
    compareVersions(version, version)
    const images = item.assets.map((asset: unknown) => {
      if (!record(asset) || typeof asset.name !== 'string') throw new Error('Invalid release asset metadata')
      return asset.name
    })
    // Upstream explicitly dropped 32-bit support starting at 2.9.5.7.
    const supported = architecture !== '32bit' || compareVersions(version, '2.9.5.7') < 0
    const hasMatchingImage = supported && images.some((name) =>
      new RegExp(`(?:^|[^a-z0-9])${architecture}(?:[^a-z0-9]|$)`, 'i').test(name) &&
      /\.img(?:\.(?:xz|gz|zip))?$/i.test(name))
    releases.push({ version, publishedAt: item.published_at, url: releaseUrl(version),
      notes: item.body ?? '', hasMatchingImage })
  }
  releases.sort((a, b) => compareVersions(b.version, a.version))
  if (!releases.length) throw new Error('No stable jayofelony releases returned')
  const imageRelease = releases.find((release) => release.hasMatchingImage) ?? null
  return { currentVersion, architecture, latest: releases[0], imageRelease,
    newerImageAvailable: imageRelease !== null && compareVersions(imageRelease.version, currentVersion) > 0,
    checkedAt: new Date().toISOString() }
}

export async function checkDeviceUpdates(currentVersion: string, architecture: DeviceArchitecture): Promise<DeviceUpdateCheck> {
  compareVersions(currentVersion, currentVersion)
  if (architecture !== '32bit' && architecture !== '64bit') throw new Error('Invalid device architecture')
  const response = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json',
    'User-Agent': 'Pwnagotchi-Companion' }, signal: AbortSignal.timeout(20000), redirect: 'error' })
  if (!response.ok) throw new Error(`GitHub release check failed (${response.status}); check connectivity or API rate limits`)
  if (!response.body) throw new Error('GitHub returned an empty release response')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > 1_000_000) throw new Error('GitHub release response exceeds 1 MB')
    chunks.push(chunk)
  }
  let value: unknown
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new Error('Invalid JSON in GitHub release response') }
  return evaluateReleases(value, currentVersion, architecture)
}
