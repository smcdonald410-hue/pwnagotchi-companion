import { useState } from 'react'
import type { DeviceMode, DeviceStatus, DeviceWebUi } from '../../../shared/types'
import ConfirmModal from './ConfirmModal'
import LiveDisplay from './LiveDisplay'
import DeviceHealthPanel from './DeviceHealthPanel'

interface Props {
  status: DeviceStatus
  onBusyChange: (busy: boolean) => void
  onModeChanged: () => void
}

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return `${h}h ${m}m ${s}s`
}

export default function Dashboard({ status, onBusyChange, onModeChanged }: Props): React.JSX.Element {
  const info = status.info
  const [target, setTarget] = useState<DeviceMode | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [webUiError, setWebUiError] = useState<string | null>(null)

  const openWebUi = async (ui: DeviceWebUi): Promise<void> => {
    setWebUiError(null)
    try {
      await window.api.openDeviceWebUi(ui)
    } catch (err) {
      setWebUiError(err instanceof Error ? err.message : String(err))
    }
  }

  const switchMode = async (): Promise<void> => {
    if (!target) return
    setBusy(true)
    onBusyChange(true)
    setError(null)
    setMessage(null)
    try {
      await window.api.setMode(target)
      setMessage(`Service verified in ${target === 'MANU' ? 'Manual' : 'Auto'} mode.`)
      onModeChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      setTarget(null)
      onBusyChange(false)
    }
  }
  return (
    <div>
      <h2>Dashboard</h2>
      <section className="panel">
        <h3>Operating mode: {info?.mode}</h3>
        <p className="muted small">Switching restarts bettercap and pwnagotchi, not the Pi.
          This is a one-shot selection; a later boot may choose a mode based on USB.
          Auto may actively interact with nearby networks; use only where authorized.</p>
        <div className="row">
          <button className="btn btn-secondary" disabled={busy || !info?.modeSwitchSupported || info.mode === 'MANU' || info.mode === 'UNKNOWN'}
            onClick={() => setTarget('MANU')}>Switch to Manual</button>
          <button className="btn btn-secondary" disabled={busy || !info?.modeSwitchSupported || info.mode === 'AUTO' || info.mode === 'UNKNOWN'}
            onClick={() => setTarget('AUTO')}>Switch to Auto</button>
        </div>
        {!info?.modeSwitchSupported && <p className="muted small">Mode switching is unavailable for this launcher.</p>}
        {error && <div className="error-box">{error}</div>}
        {message && <div className="success-box">{message}</div>}
      </section>
      <LiveDisplay paused={busy} simulated={info?.connection === 'mock'} />
      <DeviceHealthPanel />
      {info?.connection === 'ssh' && <section className="panel">
        <h3>Device web interfaces</h3>
        <p className="muted small">Open the device interfaces in your default browser. Pwnagotchi uses its configured web UI port; Bettercap uses port 8081.</p>
        <div className="row">
          <button className="btn btn-secondary" onClick={() => openWebUi('pwnagotchi')}>Open Pwnagotchi web UI</button>
          <button className="btn btn-secondary" onClick={() => openWebUi('bettercap')}>Open Bettercap web UI</button>
        </div>
        {webUiError && <div className="error-box" role="alert">{webUiError}</div>}
      </section>}
      {info?.connection === 'mock' && <div className="display-mock">
        <div className="display-header">
          <span>{info?.hostname}</span>
          <span>{info?.mode}</span>
        </div>
        <div className="display-face">{status.face}</div>
        <div className="display-status">{status.statusText}</div>
        <div className="display-footer">
          <span>PWND {status.handshakes}</span>
          <span>FRND {status.peersSeen}</span>
          <span>UPS {formatUptime(info?.uptimeSeconds ?? 0)}</span>
        </div>
      </div>}

      <div className="card-grid">
        <div className="card">
          <div className="muted small">Device</div>
          <strong>{info?.model}</strong>
        </div>
        <div className="card">
          <div className="muted small">Version</div>
          <strong>
            {info?.fork} v{info?.version}
          </strong>
        </div>
        <div className="card">
          <div className="muted small">Handshakes captured</div>
          <strong>{status.handshakes}</strong>
        </div>
        <div className="card">
          <div className="muted small">Peers seen</div>
          <strong>{status.peersSeen}</strong>
        </div>
      </div>
      {target && (
        <ConfirmModal title={`Switch to ${target === 'MANU' ? 'Manual' : 'Auto'}?`} busy={busy}
          onConfirm={switchMode} onCancel={() => setTarget(null)}>
          <p>The services restart and the running process mode is verified.
            {target === 'AUTO' && ' Auto may send wireless traffic according to your existing configuration. Only proceed on networks you are authorized to test.'}</p>
        </ConfirmModal>
      )}
    </div>
  )
}
