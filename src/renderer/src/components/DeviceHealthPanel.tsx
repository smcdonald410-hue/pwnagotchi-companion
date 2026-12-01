import { useEffect, useState } from 'react'
import type { DeviceHealth } from '../../../shared/types'

function gibibytes(bytes: number | null): string {
  return bytes === null ? 'Unavailable' : `${(bytes / 1024 ** 3).toFixed(1)} GiB`
}

function percent(used: number | null, total: number | null): string {
  return used === null || total === null || total === 0 ? 'Unavailable' : `${Math.round((used / total) * 100)}% used`
}

function serviceLabel(state: string): string {
  return state === 'active' ? 'Running' : state === 'unknown' ? 'Unavailable' : state
}

export default function DeviceHealthPanel(): React.JSX.Element {
  const [health, setHealth] = useState<DeviceHealth | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const refresh = async (): Promise<void> => {
      try {
        const result = await window.api.getHealth()
        if (active) { setHealth(result); setError(null) }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err))
      }
    }
    void refresh()
    const timer = setInterval(() => { void refresh() }, 30_000)
    return () => { active = false; clearInterval(timer) }
  }, [])

  return <section className="panel">
    <h3>Device health</h3>
    <p className="muted small">Read-only system checks, refreshed every 30 seconds. Unsupported device metrics are shown as unavailable.</p>
    {error && <div className="error-box" role="alert">{error}</div>}
    {!health && !error && <p className="muted">Checking device health…</p>}
    {health && <>
      <div className="card-grid">
        <div className="card"><div className="muted small">CPU temperature</div><strong>{health.temperatureC === null ? 'Unavailable' : `${health.temperatureC.toFixed(1)} °C`}</strong></div>
        <div className="card"><div className="muted small">Memory available</div><strong>{gibibytes(health.memoryAvailableBytes)}</strong>
          <div className="muted small">of {gibibytes(health.memoryTotalBytes)}</div></div>
        <div className="card"><div className="muted small">Root storage</div><strong>{percent(health.diskUsedBytes, health.diskTotalBytes)}</strong>
          <div className="muted small">{gibibytes(health.diskAvailableBytes)} available</div></div>
        <div className="card"><div className="muted small">Pwnagotchi service</div><strong>{serviceLabel(health.pwnagotchiService)}</strong></div>
        <div className="card"><div className="muted small">Bettercap service</div><strong>{serviceLabel(health.bettercapService)}</strong></div>
      </div>
      <p className="muted small">Last checked {new Date(health.checkedAt).toLocaleTimeString()}</p>
    </>}
  </section>
}
