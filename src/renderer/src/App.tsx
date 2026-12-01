import { useCallback, useEffect, useState } from 'react'
import type { DeviceStatus } from '../../shared/types'
import ConnectScreen from './components/ConnectScreen'
import Dashboard from './components/Dashboard'
import ConfigEditor from './components/ConfigEditor'
import FacesEditor from './components/FacesEditor'
import BackupsPanel from './components/BackupsPanel'
import PluginsPanel from './components/PluginsPanel'
import DiagnosticsPanel from './components/DiagnosticsPanel'
import SetupWizard from './components/SetupWizard'
import HandshakesPanel from './components/HandshakesPanel'
import ComputerClock from './components/ComputerClock'
import DeviceUpdatesPanel from './components/DeviceUpdatesPanel'

type Page = 'dashboard' | 'handshakes' | 'config' | 'faces' | 'backups' | 'plugins' | 'diagnostics' | 'setup' | 'updates'

const PAGES: { id: Page; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'handshakes', label: 'Handshakes' },
  { id: 'config', label: 'Configuration' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'faces', label: 'Faces' },
  { id: 'backups', label: 'Backups' },
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'updates', label: 'Device updates' },
  { id: 'setup', label: 'Setup wizard' }
]

export default function App(): React.JSX.Element {
  const [status, setStatus] = useState<DeviceStatus | null>(null)
  const [page, setPage] = useState<Page>('dashboard')
  const [configVersion, setConfigVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [showSetup, setShowSetup] = useState(false)

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await window.api.getStatus())
      setStatusError(null)
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    if (busy) return
    refreshStatus()
    const timer = setInterval(refreshStatus, 5000)
    return () => clearInterval(timer)
  }, [refreshStatus, busy])

  const handleDisconnect = async (): Promise<void> => {
    try {
      await window.api.disconnect()
      await refreshStatus()
      setPage('dashboard')
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err))
    }
  }

  // Bumping configVersion makes config-driven pages reload from the device.
  const notifyConfigChanged = (): void => setConfigVersion((v) => v + 1)

  if (showSetup) return <SetupWizard onConnect={() => setShowSetup(false)} />
  if (!status?.connected) {
    return <ConnectScreen onConnected={refreshStatus} onSetup={() => setShowSetup(true)} />
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-title">
          <span className="face-small">{status.face}</span>
          <div>
            <strong>{status.info?.hostname}</strong>
            <div className="muted small">
              {status.info?.fork} v{status.info?.version}
            </div>
          </div>
        </div>
        <nav>
          {PAGES.map((p) => (
            <button
              key={p.id}
              className={page === p.id ? 'nav-item active' : 'nav-item'}
              onClick={() => setPage(p.id)}
              disabled={busy}
            >
              {p.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <ComputerClock />
          {status.info?.connection === 'mock' ? (
            <span className="badge badge-sim">SIMULATED DEVICE</span>
          ) : (
            <span className="badge badge-live">LIVE DEVICE (SSH)</span>
          )}
          <button className="btn btn-secondary" onClick={handleDisconnect} disabled={busy}>
            Disconnect
          </button>
        </div>
      </aside>
      <main className="content">
        {statusError && <div className="error-box">{statusError}</div>}
        {page === 'dashboard' && <Dashboard status={status} onBusyChange={setBusy} onModeChanged={refreshStatus} />}
        {page === 'handshakes' && <HandshakesPanel simulated={status.info?.connection === 'mock'} />}
        {page === 'config' && (
          <ConfigEditor configVersion={configVersion} onApplied={notifyConfigChanged} onBusyChange={setBusy} />
        )}
        {page === 'faces' && (
          <FacesEditor configVersion={configVersion} onApplied={notifyConfigChanged} onBusyChange={setBusy} />
        )}
        {page === 'backups' && <BackupsPanel onRestored={notifyConfigChanged} onBusyChange={setBusy} />}
        {page === 'plugins' && <PluginsPanel configVersion={configVersion} onApplied={notifyConfigChanged} onBusyChange={setBusy} />}
        {page === 'diagnostics' && <DiagnosticsPanel />}
        {page === 'updates' && <DeviceUpdatesPanel info={status.info} onBackups={() => setPage('backups')} onSetup={() => setPage('setup')} />}
        {page === 'setup' && <SetupWizard onConnect={() => setPage('dashboard')} />}
      </main>
    </div>
  )
}
