import { useState } from 'react'
import type { DeviceArchitecture, DeviceInfo, DeviceUpdateCheck } from '../../../shared/types'

interface Props { info: DeviceInfo | undefined; onBackups: () => void; onSetup: () => void }

export default function DeviceUpdatesPanel({ info, onBackups, onSetup }: Props): React.JSX.Element {
  const [architecture, setArchitecture] = useState<DeviceArchitecture>('32bit')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<DeviceUpdateCheck | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runCheck = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setCheck(null)
    try { setCheck(await window.api.checkDeviceUpdates(architecture)) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  const openRelease = async (version: string): Promise<void> => {
    setError(null)
    try { await window.api.openDeviceRelease(version) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  return <div>
    <h2>Device updates</h2>
    <p>Installed version: <strong>{info?.version ?? 'Unknown'}</strong></p>
    <p className="muted">Checks the public jayofelony GitHub release feed from this computer.
      No device configuration, credentials, or captures are sent. Nothing is installed automatically.</p>
    {info?.connection === 'mock' && <p className="badge badge-sim">SIMULATED DEVICE VERSION; RELEASE CHECK IS LIVE</p>}
    <label className="check">
      <input type="checkbox" checked={confirmed} disabled={busy}
        onChange={(event) => { setConfirmed(event.target.checked); setCheck(null) }} />
      I confirm this device runs the jayofelony fork
    </label>
    <div className="field">
      <label htmlFor="update-architecture">Image architecture (confirm against your board)</label>
      <select id="update-architecture" value={architecture} disabled={busy}
        onChange={(event) => { setArchitecture(event.target.value === '64bit' ? '64bit' : '32bit'); setCheck(null) }}>
        <option value="32bit">32-bit - original Pi Zero W</option>
        <option value="64bit">64-bit - Pi Zero 2 W / Pi 3 / 4 / 5</option>
      </select>
    </div>
    <button className="btn btn-primary" disabled={busy || !confirmed} onClick={runCheck}>
      {busy ? 'Checking releases...' : 'Check for device updates'}
    </button>
    {error && <div className="error-box" role="alert">{error}</div>}
    {check && <section className="panel">
      <h3>Latest upstream: {check.latest.version}</h3>
      <button className="btn btn-secondary" onClick={() => openRelease(check.latest.version)}>Open latest release notes</button>
      {check.architecture === '32bit' && <p className="error-box">
        Original Pi Zero W is 32-bit. Upstream dropped 32-bit support at 2.9.5.7.
        Do not install a 64-bit image or push the latest updater onto this board.
      </p>}
      {check.imageRelease ? <>
        <p>Newest stable release with a matching {check.architecture} image in the checked feed: <strong>{check.imageRelease.version}</strong>.</p>
        <p>{check.newerImageAvailable ? 'A newer matching image is available. Review the release notes and board requirements before proceeding.'
          : 'No newer matching image found in the checked feed.'}</p>
        <button className="btn btn-secondary" onClick={() => openRelease(check.imageRelease!.version)}>Open matching image release</button>
        <details><summary>Matching release notes</summary><pre className="plugin-defaults">{check.imageRelease.notes || 'No release notes supplied.'}</pre></details>
      </> : <p className="error-box">No matching stable image found in the latest 20 releases. This is not proof that no compatible older release exists.</p>}
      <p className="muted small">Image availability is not a guarantee of compatibility. Verify your board and read upgrade notes.
        Upgrading from 2.9.5.3 across the 2.9.5.5 OS/firmware changes requires reflashing; no in-place push is offered.</p>
      <p className="muted small">Checked (computer time): {new Date(check.checkedAt).toLocaleString()}</p>
    </section>}
    <section className="panel">
      <h3>Guided image upgrade</h3>
      <ol>
        <li>Export a configuration backup. Separately back up captures, custom plugins, and other files you need;
          the app's configuration backup does not include them.</li>
        <li>Review a matching release and download its image from the maintainer. Verify its published checksum.</li>
        <li>Use the setup wizard to open Raspberry Pi Imager. Select the correct SD card yourself; flashing erases it.</li>
        <li>Reconnect after flashing and restore only settings compatible with the new release.</li>
      </ol>
      <div className="row">
        <button className="btn btn-secondary" onClick={onBackups}>Open configuration backups</button>
        <button className="btn btn-secondary" onClick={onSetup}>Open setup / reflash guide</button>
      </div>
    </section>
  </div>
}
