import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkDeviceUpdates, compareVersions, evaluateReleases, RELEASES_API, releaseUrl } from '../src/main/deviceUpdates'

function release(version: string, images: string[], extra = {}) {
  return { tag_name: `v${version}`, published_at: '2026-08-18T14:23:00Z', body: 'Fixture notes',
    draft: false, prerelease: false, assets: images.map((name) => ({ name })), ...extra }
}
const releases = [
  release('2.9.5.8', ['pwnagotchi-2.9.5.8-64bit.img.xz']),
  release('2.9.5.7', ['pwnagotchi-2.9.5.7-32bit.img.xz']),
  release('2.9.5.6', ['pwnagotchi-2.9.5.6-32bit.img.xz', 'pwnagotchi-2.9.5.6-64bit.img.xz']),
  release('2.9.4-2', ['pwnagotchi-2.9.4-2-32bit.img.xz']),
  release('2.9.4-1', ['pwnagotchi-2.9.4-1-32bit.img.xz']),
  release('2.9.5.9', ['pwnagotchi-2.9.5.9-32bit.img.xz'], { prerelease: true })
]
afterEach(() => vi.unstubAllGlobals())

describe('device release compatibility', () => {
  it('compares four-part versions numerically, not lexically', () => {
    expect(compareVersions('2.9.5.10', '2.9.5.8')).toBe(1)
    expect(compareVersions('v2.9.5.3', '2.9.5.3')).toBe(0)
    expect(() => compareVersions('unknown', '2.9.5.3')).toThrow('Unsupported')
  })
  it('supports historical numeric revision tags without treating them as newer base versions', () => {
    expect(compareVersions('v2.9.4-2', '2.9.4-1')).toBe(1)
    expect(compareVersions('2.9.4-10', '2.9.4-2')).toBe(1)
    expect(compareVersions('2.9.4-2', '2.9.4')).toBe(1)
    expect(compareVersions('2.9.4-2', '2.9.5')).toBe(-1)
    expect(compareVersions('2.9.4-2', '2.9.4.1')).toBe(-1)
    expect(releaseUrl('2.9.4-2')).toBe('https://github.com/jayofelony/pwnagotchi/releases/tag/v2.9.4-2')
    expect(evaluateReleases(releases, '2.9.4-2', '32bit').imageRelease?.version).toBe('2.9.5.6')
    expect(() => compareVersions('2.9.4-invalid', '2.9.5')).toThrow('Unsupported')
  })
  it('blocks unsupported newer 32-bit versions and selects only an actual matching stable image', () => {
    const check = evaluateReleases(releases, '2.9.5.3', '32bit')
    expect(check.latest.version).toBe('2.9.5.8')
    expect(check.latest.hasMatchingImage).toBe(false)
    expect(check.imageRelease?.version).toBe('2.9.5.6')
    expect(check.newerImageAvailable).toBe(true)
    expect(evaluateReleases(releases, '2.9.5.6', '32bit').newerImageAvailable).toBe(false)
    expect(evaluateReleases(releases, '2.9.5.3', '64bit').imageRelease?.version).toBe('2.9.5.8')
  })
  it('does not confuse source archives, checksum files, or absent image metadata with compatible images', () => {
    const check = evaluateReleases([release('2.9.5.6', ['source-32bit.zip', 'pwnagotchi-32bit.img.xz.sha256'])], '2.9.5.3', '32bit')
    expect(check.imageRelease).toBeNull()
    expect(check.newerImageAvailable).toBe(false)
    expect(() => evaluateReleases([{ bad: true }], '2.9.5.3', '32bit')).toThrow('Invalid')
    expect(() => releaseUrl('https://example.com')).toThrow('Unsupported')
  })
})

describe('public update feed', () => {
  it('uses only the fixed public release API without sending device information', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(releases)))
    vi.stubGlobal('fetch', request)
    expect((await checkDeviceUpdates('2.9.5.3', '32bit')).imageRelease?.version).toBe('2.9.5.6')
    expect(request.mock.calls[0][0]).toBe(RELEASES_API)
    expect(JSON.stringify(request.mock.calls)).not.toContain('2.9.5.3')
  })
  it('surfaces network, rate-limit, oversized, and malformed responses rather than claiming up to date', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    request.mockResolvedValueOnce(new Response('', { status: 403 }))
    await expect(checkDeviceUpdates('2.9.5.3', '32bit')).rejects.toThrow('403')
    request.mockResolvedValueOnce(new Response('x'.repeat(1_000_001)))
    await expect(checkDeviceUpdates('2.9.5.3', '32bit')).rejects.toThrow('1 MB')
    request.mockResolvedValueOnce(new Response('not JSON'))
    await expect(checkDeviceUpdates('2.9.5.3', '32bit')).rejects.toThrow('Invalid JSON')
    request.mockRejectedValueOnce(new Error('Connection unavailable'))
    await expect(checkDeviceUpdates('2.9.5.3', '32bit')).rejects.toThrow('Connection unavailable')
  })
})
