import { useEffect, useState } from 'react'
import type { DisplayFrame } from '../../../shared/types'

export default function LiveDisplay({ paused, simulated }: { paused: boolean; simulated: boolean }): React.JSX.Element {
  const [frame, setFrame] = useState<(DisplayFrame & { receivedAt: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (paused) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = async (): Promise<void> => {
      try {
        const next = await window.api.getDisplay()
        if (!stopped) { setFrame({ ...next, receivedAt: new Date().toISOString() }); setError(null) }
      } catch (err) {
        if (!stopped) { setFrame(null); setError(err instanceof Error ? err.message : String(err)) }
      } finally {
        if (!stopped) timer = setTimeout(refresh, 5000)
      }
    }
    void refresh()
    return () => { stopped = true; if (timer) clearTimeout(timer) }
  }, [paused])
  return <section className="panel">
    <h3>{simulated ? 'Simulated display illustration' : 'Live device display snapshot'}</h3>
    {frame && <><img className="live-frame" src={frame.dataUrl} alt={simulated ? 'Simulated display illustration' : 'Pwnagotchi display snapshot'} />
      <p className="muted small">Frame received (computer time): {new Date(frame.receivedAt).toLocaleString()}</p></>}
    {error && <div className="error-box">Display unavailable: {error}. Check that the device web UI is enabled and a frame has been generated. See Diagnostics.</div>}
    {!frame && !error && <p className="muted">{paused ? 'Preview paused during device operation.' : 'Loading snapshot…'}</p>}
  </section>
}
