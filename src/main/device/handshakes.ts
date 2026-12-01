import type { HandshakeDetails, HandshakeInfo, WpaKey, WpaSecStatus } from '../../shared/types'
import { shellQuote } from './remoteCommands'

const MAX_BYTES = 2_000_000

export function handshakeListCommand(sudo: string, directory: string): string {
  const script = `set -euo pipefail; test -d ${shellQuote(directory)}; find -H ${shellQuote(directory)} -type f \\( -iname '*.pcap' -o -iname '*.pcapng' \\) -printf '%P\\0%s\\0%T@\\0' | head -c ${MAX_BYTES + 1}`
  return `${sudo}bash -c ${shellQuote(script)}`
}

export function wpaResultsCommand(sudo: string, directory: string): string {
  const path = shellQuote(`${directory.replace(/\/+$/, '')}/wpa-sec.cracked.potfile`)
  const script = [
    'set -euo pipefail',
    `if [ ! -e ${path} ] && [ ! -L ${path} ]; then printf 'MISSING\\n'; exit 0; fi`,
    `test ! -L ${path} && test -f ${path} || { echo "WPA-sec results must be a regular file, not a symlink" >&2; exit 1; }`,
    `metadata=$(stat -c '%s %Y' ${path})`,
    'size=${metadata%% *}',
    `[ "$size" -le ${MAX_BYTES} ] || { echo "WPA-sec results exceed 2 MB" >&2; exit 1; }`,
    `content=$(head -c ${MAX_BYTES + 1} ${path} | base64 -w0)`,
    'printf "%s\\n%s" "$metadata" "$content"'
  ].join('\n')
  return `${sudo}bash -c ${shellQuote(script)}`
}

export function parseHandshakeList(text: string): HandshakeInfo[] {
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Capture list exceeds 2 MB')
  if (!text) return []
  const fields = text.split('\0')
  if (fields.pop() !== '' || fields.length % 3 !== 0) throw new Error('Invalid capture list from device')
  if (fields.length / 3 > 10000) throw new Error('Handshake directory exceeds 10000 captures')
  const captures: HandshakeInfo[] = []
  for (let index = 0; index < fields.length; index += 3) {
    const [id, size, modified] = fields.slice(index, index + 3)
    const fileName = id.split('/').pop()!
    const stem = fileName.replace(/\.(pcap|pcapng)$/i, '')
    const match = stem.match(/^(.*)_([a-f0-9]{12})$/is)
    const sizeBytes = Number(size)
    const modifiedAt = new Date(Number(modified) * 1000)
    if (!id || id.startsWith('/') || id.split('/').includes('..') || !/\.(pcap|pcapng)$/i.test(fileName) ||
      !/^\d+$/.test(size) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0 ||
      !modified.trim() || !Number.isFinite(modifiedAt.getTime())) {
      throw new Error('Invalid capture metadata from device')
    }
    captures.push({ id, fileName, network: match?.[1] ?? stem, bssid: match?.[2].toLowerCase() ?? null,
      sizeBytes, modifiedAt: modifiedAt.toISOString() })
  }
  return captures
}

// WPA-sec's local download format is BSSID:station:SSID:key. Passwords may contain colons.
function decodeWpaResults(response: string): { keys: WpaKey[]; modifiedAt: string } | null {
  if (response === 'MISSING\n') return null
  const newline = response.indexOf('\n')
  const metadata = response.slice(0, newline).match(/^(\d+) (\d+)$/)
  const encoded = response.slice(newline + 1)
  if (!metadata || encoded.length > Math.ceil(MAX_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new Error('Invalid WPA-sec results response')
  }
  const data = Buffer.from(encoded, 'base64')
  const modifiedAt = new Date(Number(metadata[2]) * 1000)
  if (data.length > MAX_BYTES || data.length !== Number(metadata[1]) || !Number.isFinite(modifiedAt.getTime())) {
    throw new Error('WPA-sec results are too large or changed while reading; refresh and try again')
  }
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data) }
  catch { throw new Error('WPA-sec results are not valid UTF-8') }
  const keys: WpaKey[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const match = line.match(/^([a-f0-9]{12}):([a-f0-9]{12}):([^:]*):(.*)$/i)
    if (!match) throw new Error('Unsupported WPA-sec result format; expected BSSID:station:SSID:key')
    const [, bssid, station, network, password] = match
    if (password) {
      const key = { bssid: bssid.toLowerCase(), station: station.toLowerCase(), network, password }
      keys.push(key)
    }
  }
  return { keys, modifiedAt: modifiedAt.toISOString() }
}

export function summarizeWpaResults(response: string): WpaSecStatus['results'] {
  const results = decodeWpaResults(response)
  if (!results) return null
  const uniqueKeys = new Set(results.keys.map((key) => JSON.stringify([key.bssid, key.network, key.password])))
  return { keyCount: uniqueKeys.size, networkCount: new Set(results.keys.map((key) => key.bssid)).size,
    modifiedAt: results.modifiedAt }
}

export function parseWpaResults(capture: HandshakeInfo, response: string): HandshakeDetails {
  const results = decodeWpaResults(response)
  if (!results) {
    return { capture, keys: [], resultsModifiedAt: null,
      resultsMessage: "No downloaded WPA-sec results. Enable download_results in the device's WPA-sec plugin and allow it to download results." }
  }
  const keys = [...new Map(results.keys.filter((key) => capture.bssid === key.bssid)
    .map((key) => [JSON.stringify(key), key])).values()]
  const resultsMessage = capture.bssid === null
    ? 'Cannot match results: the capture filename does not end with _ followed by a 12-digit BSSID.'
    : keys.length ? 'Downloaded WPA-sec keys for this BSSID.'
      : 'No downloaded key matches this capture BSSID. This does not mean the upload failed or the network has no password.'
  return { capture, keys, resultsModifiedAt: results.modifiedAt, resultsMessage }
}
