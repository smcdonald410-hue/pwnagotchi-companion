import { createConnection } from 'net'
import { networkInterfaces } from 'os'
import type { ConnectionTarget, DiagnosticCheck } from '../shared/types'

export async function connectionDiagnostics(target: ConnectionTarget): Promise<DiagnosticCheck[]> {
  if (!target.host?.trim() || !Number.isInteger(target.port) || target.port! < 1 || target.port! > 65535) {
    throw new Error('Enter a host and valid SSH port before running diagnostics')
  }
  const interfaces = Object.values(networkInterfaces()).flat().filter((item) => item && !item.internal)
  const checks: DiagnosticCheck[] = [{
    name: 'Local networking', ok: interfaces.length > 0,
    detail: interfaces.length ? 'An external network interface is available. USB adapters require a data cable and a working driver.' : 'No external network interface is available.'
  }]
  const tcp = await new Promise<DiagnosticCheck>((resolve) => {
    const socket = createConnection({ host: target.host!.trim(), port: target.port! })
    const finish = (ok: boolean, detail: string): void => { socket.destroy(); resolve({ name: 'SSH TCP connection', ok, detail }) }
    socket.setTimeout(5000)
    socket.once('connect', () => finish(true, 'SSH port is reachable. This does not verify credentials or host identity.'))
    socket.once('timeout', () => finish(false, 'Timed out. Check the USB adapter/network and device address.'))
    socket.once('error', (error) => finish(false, error.message))
  })
  return [...checks, tcp]
}
