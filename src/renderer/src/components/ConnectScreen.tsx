import { useEffect, useState } from 'react'
import type { DeviceProfile } from '../../../shared/types'
import DiagnosticsPanel from './DiagnosticsPanel'

interface Props {
  onConnected: () => void
  onSetup: () => void
}

export default function ConnectScreen({ onConnected, onSetup }: Props): React.JSX.Element {
  const [kind, setKind] = useState<'mock' | 'ssh'>('mock')
  const [host, setHost] = useState('10.0.0.2')
  const [port, setPort] = useState(22)
  const [username, setUsername] = useState('pi')
  const [password, setPassword] = useState('')
  const [auth, setAuth] = useState<'password' | 'key'>('password')
  const [privateKeyPath, setPrivateKeyPath] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [profiles, setProfiles] = useState<DeviceProfile[]>([])
  const [profileId, setProfileId] = useState('')
  const [profileName, setProfileName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { window.api.listProfiles().then(setProfiles).catch((err: unknown) =>
    setError(err instanceof Error ? err.message : String(err))) }, [])

  const saveProfile = async (): Promise<void> => {
    try {
      const profile = await window.api.saveProfile({
        ...(profileId ? { id: profileId } : {}), name: profileName, host, port, username,
        ...(auth === 'key' && privateKeyPath ? { privateKeyPath } : {})
      })
      setProfileId(profile.id); setProfiles(await window.api.listProfiles()); setError(null)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  const selectProfile = (id: string): void => {
    setProfileId(id); setPassword(''); setPassphrase('')
    const profile = profiles.find((item) => item.id === id)
    if (!profile) { setProfileName(''); return }
    setKind('ssh'); setProfileName(profile.name); setHost(profile.host); setPort(profile.port); setUsername(profile.username)
    setPrivateKeyPath(profile.privateKeyPath ?? ''); setAuth(profile.privateKeyPath ? 'key' : 'password')
  }

  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      if (kind === 'ssh' && auth === 'key' && !privateKeyPath) throw new Error('Select a private key first')
      await window.api.connect({ kind, host, port, username,
        ...(auth === 'key' ? { privateKeyPath, passphrase } : { password }) })
      setPassword(''); setPassphrase('')
      onConnected()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="connect-screen">
      <div className="connect-card">
        <div className="face-large">(◕‿‿◕)</div>
        <h1>Pwnagotchi Companion</h1>
        <p className="muted">Connect to a device to view and customize it.</p>

        <div className="field">
          <label>Connection</label>
          <div className="segmented">
            <button
              className={kind === 'mock' ? 'active' : ''}
              onClick={() => setKind('mock')}
            >
              Simulated device
            </button>
            <button className={kind === 'ssh' ? 'active' : ''} onClick={() => setKind('ssh')}>
              SSH (USB / network)
            </button>
          </div>
        </div>

        {kind === 'ssh' && (
          <>
            <div className="field">
              <label>Saved device profile (no passwords stored)</label>
              <select value={profileId} onChange={(e) => selectProfile(e.target.value)}>
                <option value="">New profile</option>
                {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
              </select>
            </div>
            <div className="row">
              <div className="field" style={{ flex: 2 }}>
                <label>Host or IP</label>
                <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="10.0.0.2" />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Port</label>
                <input
                  type="number"
                  value={port}
                  min={1} max={65535}
                  onChange={(e) => setPort(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="field">
              <label>Username</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="pi" />
            </div>
            <div className="field">
              <label>Authentication</label>
              <select value={auth} onChange={(e) => setAuth(e.target.value === 'key' ? 'key' : 'password')}>
                <option value="password">Password</option><option value="key">SSH private key</option>
              </select>
            </div>
            {auth === 'password' ? <div className="field">
              <label>Password (not saved)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div> : <>
              <div className="field"><label>Private key file</label><p className="mono wrap">{privateKeyPath || 'No key selected'}</p>
                <button className="btn btn-secondary" onClick={async () => {
                  try { const path = await window.api.selectKey(); if (path) setPrivateKeyPath(path) }
                  catch (err) { setError(err instanceof Error ? err.message : String(err)) }
                }}>Select private key</button></div>
              <div className="field"><label>Key passphrase, if encrypted (not saved)</label>
                <input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} /></div>
            </>}
            <div className="field"><label>Profile name</label>
              <input value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="My Pi Zero W" /></div>
            <div className="row">
              <button className="btn btn-secondary" disabled={busy} onClick={saveProfile}>Save profile</button>
              <button className="btn btn-secondary" disabled={!profileId || busy} onClick={async () => {
                try { await window.api.deleteProfile(profileId); selectProfile(''); setProfiles(await window.api.listProfiles()) }
                catch (err) { setError(err instanceof Error ? err.message : String(err)) }
              }}>Delete profile</button>
            </div>
            <p className="muted small">
              Used for this connection only — never stored. The device's host key is remembered on
              first connect and verified afterwards.
            </p>
            <DiagnosticsPanel target={{ kind: 'ssh', host, port, username }} />
          </>
        )}

        {error && <div className="error-box">{error}</div>}

        <button className="btn btn-primary" onClick={connect} disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
        {busy && (
          <div
            className="connection-progress"
            role="progressbar"
            aria-label="Connecting to device"
            aria-valuetext="Connection in progress"
          >
            <span className="connection-progress-bar" />
          </div>
        )}
        <button className="btn btn-secondary" onClick={onSetup} disabled={busy}>New device / microSD setup</button>
      </div>
    </div>
  )
}
