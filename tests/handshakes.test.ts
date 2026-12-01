import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { handshakeListCommand, parseHandshakeList, parseWpaResults, wpaResultsCommand, summarizeWpaResults } from '../src/main/device/handshakes'
import { shellQuote } from '../src/main/device/remoteCommands'

const capture = parseHandshakeList('Lab_aabbccddeeff.pcap\0' + '123\0' + '1795734000.125\0')[0]
function results(text: string): string {
  return `${Buffer.byteLength(text)} 1795734000\n${Buffer.from(text).toString('base64')}`
}

describe('handshake reader', () => {
  it('summarizes unique network/key pairs without exposing keys or double-counting stations', () => {
    const summary = summarizeWpaResults(results(
      'aabbccddeeff:001122334455:Lab:fixture-key\n' +
      'aabbccddeeff:001122334466:Lab:fixture-key\n' +
      '112233445566:001122334455:Guest:other-fixture-key\n' +
      '112233445566:001122334455:Guest:\n'))
    expect(summary).toEqual({ keyCount: 2, networkCount: 2, modifiedAt: '2026-11-26T23:00:00.000Z' })
    expect(JSON.stringify(summary)).not.toContain('fixture-key')
    expect(summarizeWpaResults('MISSING\n')).toBeNull()
    expect(summarizeWpaResults(results(''))?.keyCount).toBe(0)
    expect(() => summarizeWpaResults(results('unsupported-format'))).toThrow('Unsupported')
  })
  it('reads pcap and pcapng metadata without breaking filenames containing newlines or quotes', () => {
    const items = parseHandshakeList("nested/Lab's\nGuest_AABBCCDDEEFF.pcapng\0" + '4096\0' + '1795734000.125\0')
    expect(items[0]).toMatchObject({ id: "nested/Lab's\nGuest_AABBCCDDEEFF.pcapng", network: "Lab's\nGuest",
      bssid: 'aabbccddeeff', sizeBytes: 4096, modifiedAt: '2026-11-26T23:00:00.125Z' })
    expect(parseHandshakeList('')).toEqual([])
    expect(parseHandshakeList('unrecognized.pcap\0' + '0\0' + '1795734000\0')[0].bssid).toBeNull()
  })

  it('matches by BSSID, retains original SSID and colon-containing keys, and deduplicates results', () => {
    const line = 'AABBCCDDEEFF:001122334455:Lab Network:example:key with spaces  \r\n'
    const details = parseWpaResults(capture, results(line + line + '112233445566:001122334455:Other:other-example\n'))
    expect(details.keys).toEqual([{ bssid: 'aabbccddeeff', station: '001122334455', network: 'Lab Network', password: 'example:key with spaces  ' }])
    expect(details.resultsModifiedAt).toBe('2026-11-26T23:00:00.000Z')
  })

  it('distinguishes missing results, empty files, and unmatchable filenames without claiming upload status', () => {
    expect(parseWpaResults(capture, 'MISSING\n')).toMatchObject({ keys: [], resultsModifiedAt: null })
    expect(parseWpaResults(capture, results('')).resultsMessage).toContain('does not mean the upload failed')
    expect(parseWpaResults({ ...capture, bssid: null }, results('')).resultsMessage).toContain('Cannot match')
  })

  it('rejects malformed, oversized, changed, and non-UTF8 responses without exposing result contents', () => {
    expect(() => parseHandshakeList('../outside.pcap\0' + '1\0' + '1795734000\0')).toThrow('metadata')
    expect(() => parseHandshakeList('missing delimiters')).toThrow('Invalid')
    expect(() => parseHandshakeList('a'.repeat(2_000_001))).toThrow('2 MB')
    expect(() => parseWpaResults(capture, results('invalid:example-private-key'))).toThrow('Unsupported WPA-sec result format')
    expect(() => parseWpaResults(capture, '99 1795734000\nYQ==')).toThrow('changed while reading')
    expect(() => parseWpaResults(capture, '1 1795734000\n/w==')).toThrow('not valid UTF-8')
    expect(() => parseWpaResults(capture, '1 1795734000\nnot base64')).toThrow('Invalid')
  })
})

const bash = process.platform === 'win32' ? join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe') : '/bin/bash'
const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe.skipIf(!existsSync(bash))('remote file commands using local GNU tools', () => {
  function fixture(): { local: string; remote: string } {
    const local = mkdtempSync(join(tmpdir(), "companion-handshake-test-quoted'-"))
    directories.push(local)
    const remote = process.platform === 'win32'
      ? execFileSync(bash, ['-c', `cygpath -u ${shellQuote(local)}`], { encoding: 'utf8' }).trim()
      : local
    return { local, remote }
  }
  function run(command: string): string {
    return execFileSync(bash, ['-c', command], { encoding: 'utf8' })
  }

  it('lists nested capture metadata and reads only the local results cache', () => {
    const { local, remote } = fixture()
    mkdirSync(join(local, 'nested'))
    writeFileSync(join(local, 'nested', "Lab's_aabbccddeeff.pcapng"), 'test fixture')
    writeFileSync(join(local, 'not-a-capture.txt'), 'ignored')
    const items = parseHandshakeList(run(handshakeListCommand('', remote)))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ network: "Lab's", bssid: 'aabbccddeeff', sizeBytes: 12 })
    expect(parseWpaResults(items[0], run(wpaResultsCommand('', remote))).resultsModifiedAt).toBeNull()
    writeFileSync(join(local, 'wpa-sec.cracked.potfile'), 'aabbccddeeff:001122334455:Lab:fixture-key:with-colon\n')
    expect(parseWpaResults(items[0], run(wpaResultsCommand('', remote))).keys[0].password).toBe('fixture-key:with-colon')
  })

  it('fails explicitly for missing directories and oversized caches', () => {
    const { local, remote } = fixture()
    expect(() => run(handshakeListCommand('', `${remote}/missing`))).toThrow()
    writeFileSync(join(local, 'wpa-sec.cracked.potfile'), Buffer.alloc(2_000_001))
    expect(() => run(wpaResultsCommand('', remote))).toThrow('WPA-sec results exceed 2 MB')
  })
})
