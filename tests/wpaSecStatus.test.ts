import { describe, expect, it } from 'vitest'
import { parseWpaUploadStatus } from '../src/main/device/wpaSecStatus'

describe('local WPA-sec status', () => {
  it('keeps real zero counts distinct from an absent or unreadable database', () => {
    expect(parseWpaUploadStatus(JSON.stringify({ counts: { pending: 0, uploaded: 2, invalid: 1 }, message: 'Local records' })))
      .toEqual({ uploads: { pending: 0, uploaded: 2, invalid: 1 }, uploadsMessage: 'Local records' })
    expect(parseWpaUploadStatus(JSON.stringify({ counts: null, message: 'Database missing' })))
      .toEqual({ uploads: null, uploadsMessage: 'Database missing' })
  })
  it('rejects invalid and oversized responses instead of reporting fabricated counts', () => {
    expect(() => parseWpaUploadStatus('not JSON')).toThrow('Invalid')
    expect(() => parseWpaUploadStatus('x'.repeat(20001))).toThrow('too large')
    expect(() => parseWpaUploadStatus(JSON.stringify({ counts: { pending: -1, uploaded: 2, invalid: 1 }, message: 'Local records' }))).toThrow('counts')
    expect(() => parseWpaUploadStatus(JSON.stringify({ counts: { pending: 1, uploaded: '2', invalid: 1 }, message: 'Local records' }))).toThrow('counts')
    expect(() => parseWpaUploadStatus(JSON.stringify({ counts: null, message: '' }))).toThrow('Invalid')
  })
})
