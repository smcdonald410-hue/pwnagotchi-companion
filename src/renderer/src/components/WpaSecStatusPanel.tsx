import { useEffect, useState } from 'react'
import type { WpaSecStatus } from '../../../shared/types'

export default function WpaSecStatusPanel({ refreshVersion }: { refreshVersion: number }): React.JSX.Element {
  const [status, setStatus] = useState<WpaSecStatus | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setStatus(null)
    setError(null)
    window.api.getWpaSecStatus().then((value) => {
      if (active) setStatus(value)
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : String(err))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [refreshVersion, refresh])

  return <section className="panel">
    <h3>WPA-sec local status</h3>
    <p className="muted small">Read-only plugin records, not a live WPA-sec lookup. No uploads or external requests are made.
      Counts may include captures no longer on disk. Uploaded means the plugin recorded a successful upload, not that a key was found.</p>
    <button className="btn btn-secondary" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh WPA-sec status</button>
    {error && <div className="error-box" role="alert">{error}</div>}
    {loading && <p className="muted">Reading local WPA-sec status...</p>}
    {status && <>
      <div className="card-grid">
        <div className="card"><div className="muted small">Pending uploads</div><strong>{status.uploads?.pending ?? 'Unavailable'}</strong></div>
        <div className="card"><div className="muted small">Recorded uploaded</div><strong>{status.uploads?.uploaded ?? 'Unavailable'}</strong></div>
        <div className="card"><div className="muted small">Recorded invalid</div><strong>{status.uploads?.invalid ?? 'Unavailable'}</strong></div>
        <div className="card"><div className="muted small">Downloaded keys</div><strong>{status.results?.keyCount ?? 'Unavailable'}</strong></div>
      </div>
      <p className={status.uploads ? 'muted small' : 'error-box'} role={status.uploads ? undefined : 'alert'}>{status.uploadsMessage}</p>
      <p className={status.results ? 'muted small' : 'error-box'} role={status.results ? undefined : 'alert'}>{status.resultsMessage}</p>
      {status.results && <p className="muted small">
        {status.results.networkCount} network BSSIDs with downloaded keys.
        Results file last updated: {new Date(status.results.modifiedAt).toLocaleString()} (device file time).
        Select a capture below to read matching keys; the summary does not reveal them.
      </p>}
      <p className="muted small">Status checked (computer time): {new Date(status.checkedAt).toLocaleString()}</p>
    </>}
  </section>
}
