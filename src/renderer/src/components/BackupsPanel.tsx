import { useCallback, useEffect, useState } from 'react'
import type { BackupInfo, ImportPreview } from '../../../shared/types'
import ConfirmModal from './ConfirmModal'

interface Props {
  onRestored: () => void
  onBusyChange: (busy: boolean) => void
}

export default function BackupsPanel({ onRestored, onBusyChange }: Props): React.JSX.Element {
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restoreId, setRestoreId] = useState<string | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)

  const importFile = async (): Promise<void> => {
    setCreating(true); onBusyChange(true); setError(null); setMessage(null)
    try { setImportPreview(await window.api.previewImport()) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setCreating(false); onBusyChange(false) }
  }
  const applyImport = async (): Promise<void> => {
    setBusyId('import'); onBusyChange(true)
    try {
      const result = await window.api.applyImport()
      if (!result.ok) throw new Error(result.error ?? 'Import failed')
      setMessage(`Imported configuration. Pre-import backup: ${result.backupId}`)
      onRestored(); await load()
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusyId(null); onBusyChange(false); setImportPreview(null) }
  }
  const exportFile = async (id: string): Promise<void> => {
    setCreating(true); onBusyChange(true); setError(null)
    try { if (await window.api.exportBackup(id)) setMessage('Backup exported. Keep the file private; it may contain credentials.') }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setCreating(false); onBusyChange(false) }
  }

  const load = useCallback(async () => {
    setError(null)
    try {
      setBackups(await window.api.listBackups())
      setLoaded(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const createBackup = async (): Promise<void> => {
    setCreating(true)
    onBusyChange(true)
    setMessage(null)
    setError(null)
    try {
      const backup = await window.api.createBackup()
      setMessage(`Created ${backup.id}. Configuration unchanged; no service restart.`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setCreating(false)
      onBusyChange(false)
    }
  }

  useEffect(() => {
    load()
  }, [load])

  const restore = async (id: string): Promise<void> => {
    setBusyId(id)
    onBusyChange(true)
    setError(null)
    setMessage(null)
    try {
      await window.api.restoreBackup(id)
      setMessage(`Restored ${id}. The service was restarted.`)
      onRestored()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
      setRestoreId(null)
      onBusyChange(false)
    }
  }

  return (
    <div>
      <h2>Backups</h2>
      <p className="muted">
        Create a backup without changing settings or restarting the service.
        Backups are also taken automatically before every change.
      </p>
      <button
        className="btn btn-primary"
        onClick={createBackup}
        disabled={creating || busyId !== null}
      >
        {creating ? 'Creating backup…' : 'Create backup'}
      </button>
      <button className="btn btn-secondary" disabled={creating || busyId !== null} onClick={importFile}>Import backup from computer…</button>

      {error && <div className="error-box">{error}</div>}
      {message && <div className="success-box">{message}</div>}

      {backups.length === 0 ? (
        !error && <p className="muted">{loaded ? 'No backups yet.' : 'Loading backups…'}</p>
      ) : (
        <table className="backup-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Created</th>
              <th>Label</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {backups.map((b) => (
              <tr key={b.id}>
                <td className="mono">{b.id}</td>
                <td>{new Date(b.createdAt).toLocaleString()}</td>
                <td>{b.label}</td>
                <td>
                  <button className="btn btn-secondary" disabled={creating || busyId !== null} onClick={() => exportFile(b.id)}>Export…</button>
                  <button
                    className="btn btn-secondary"
                    onClick={() => setRestoreId(b.id)}
                    disabled={creating || busyId !== null}
                  >
                    {busyId === b.id ? 'Restoring…' : 'Restore'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {restoreId && (
        <ConfirmModal title="Restore configuration backup?" busy={busyId !== null}
          onConfirm={() => restore(restoreId)} onCancel={() => setRestoreId(null)}>
          <p>Restore <span className="mono">{restoreId}</span>? A new backup is taken first.
            The service restarts in its current mode; the restored file is byte-verified.</p>
        </ConfirmModal>
      )}
      {importPreview && <ConfirmModal title="Replace the full device configuration?" busy={busyId !== null}
        onConfirm={applyImport} onCancel={() => setImportPreview(null)}>
        <p>Import {importPreview.fileName}. This is a full replacement, not a merge. It may change networking, plugins,
          credentials, or hostname (which can reboot the Pi). A backup is created first.
          Secret values are not displayed.</p>
        <p>{importPreview.changedPaths.length} changed paths:</p>
        <pre>{importPreview.changedPaths.join('\n') || 'No semantic changes; original file formatting will still be restored.'}</pre>
      </ConfirmModal>}
    </div>
  )
}
