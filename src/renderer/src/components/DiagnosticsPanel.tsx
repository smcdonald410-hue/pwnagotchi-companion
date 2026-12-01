import { useState } from 'react'
import type { ConnectionTarget, DiagnosticCheck } from '../../../shared/types'

export default function DiagnosticsPanel({ target }: { target?: ConnectionTarget }): React.JSX.Element {
  const [checks, setChecks] = useState<DiagnosticCheck[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (): Promise<void> => {
    setBusy(true); setError(null)
    try { setChecks(await window.api.diagnostics(target)) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  return <section className="panel">
    <h3>Connection diagnostics</h3>
    <button className="btn btn-secondary" onClick={run} disabled={busy}>{busy ? 'Checking…' : 'Run read-only checks'}</button>
    {error && <div className="error-box">{error}</div>}
    {checks.map((check) => <div key={check.name} className={check.ok ? 'success-box' : 'error-box'}>
      <strong>{check.name}: {check.ok ? 'OK' : 'Failed'}</strong><pre>{check.detail}</pre>
    </div>)}
  </section>
}
