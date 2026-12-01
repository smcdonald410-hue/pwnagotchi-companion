import { isIP } from 'net'
import type { DeviceWebUi } from '../../shared/types'

const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)(?:\.(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?))*\.?$/i

export function deviceWebUiUrl(host: string, ui: DeviceWebUi, port: number): string {
  const normalizedHost = host.trim()
  if (isIP(normalizedHost) !== 6 && !HOSTNAME_RE.test(normalizedHost)) {
    throw new Error('The connected device address cannot be used for a web link')
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid ${ui} web UI port`)
  }

  const urlHost = isIP(normalizedHost) === 6 ? `[${normalizedHost}]` : normalizedHost
  return new URL(`http://${urlHost}:${port}/`).toString()
}
