import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_RELEASE_API, checkAppUpdate, newerAppRelease } from '../src/main/appUpdates'

const release = (tag_name: string) => ({ tag_name, draft: false, prerelease: false })

afterEach(() => vi.unstubAllGlobals())

describe('app release checks', () => {
  it('compares stable versions numerically and builds a fixed GitHub release URL', () => {
    expect(newerAppRelease(release('v0.1.10'), '0.1.6')).toEqual({
      version: '0.1.10',
      url: 'https://github.com/smcdonald410-hue/pwnagotchi-companion/releases/tag/v0.1.10'
    })
    expect(newerAppRelease(release('0.1.6'), '0.1.6')).toBeNull()
    expect(newerAppRelease(release('v0.1.5'), '0.1.6')).toBeNull()
    expect(newerAppRelease(release('v1.0.0'), '0.99.99')?.version).toBe('1.0.0')
  })

  it('rejects invalid, prerelease, draft and unsafe release metadata', () => {
    expect(() => newerAppRelease(release('v1.0.0-beta'), '0.1.6')).toThrow('Unsupported')
    expect(() => newerAppRelease(release('https://example.com'), '0.1.6')).toThrow('Unsupported')
    expect(() => newerAppRelease({ ...release('v1.0.0'), prerelease: true }, '0.1.6')).toThrow('Invalid')
    expect(() => newerAppRelease({ ...release('v1.0.0'), draft: true }, '0.1.6')).toThrow('Invalid')
    expect(() => newerAppRelease({}, '0.1.6')).toThrow('Invalid')
  })

  it('requests the fixed public endpoint without sending device information', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(release('v0.2.0'))))
    vi.stubGlobal('fetch', request)
    expect((await checkAppUpdate('0.1.6'))?.version).toBe('0.2.0')
    expect(request.mock.calls[0][0]).toBe(APP_RELEASE_API)
    expect(JSON.stringify(request.mock.calls)).not.toContain('0.1.6')
  })

  it('reports missing releases, network errors, oversized responses and invalid JSON', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    request.mockResolvedValueOnce(new Response('', { status: 404 }))
    await expect(checkAppUpdate('0.1.6')).rejects.toThrow('not found')
    request.mockResolvedValueOnce(new Response('', { status: 403 }))
    await expect(checkAppUpdate('0.1.6')).rejects.toThrow('403')
    request.mockResolvedValueOnce(new Response('x'.repeat(1_000_001)))
    await expect(checkAppUpdate('0.1.6')).rejects.toThrow('1 MB')
    request.mockResolvedValueOnce(new Response('not JSON'))
    await expect(checkAppUpdate('0.1.6')).rejects.toThrow('Invalid JSON')
    request.mockRejectedValueOnce(new Error('Connection unavailable'))
    await expect(checkAppUpdate('0.1.6')).rejects.toThrow('Connection unavailable')
  })
})
