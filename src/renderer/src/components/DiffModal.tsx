import type { ConfigDiffEntry } from '../../../shared/types'

interface Props {
  diff: ConfigDiffEntry[]
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Shows pending changes before anything touches the device. Applying always
 * creates a backup first and restarts the pwnagotchi service.
 */
export default function DiffModal({ diff, busy, onConfirm, onCancel }: Props): React.JSX.Element {
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h3>Review changes</h3>
        {diff.length === 0 ? (
          <p className="muted">No changes to apply.</p>
        ) : (
          <table className="diff-table">
            <thead>
              <tr>
                <th>Setting</th>
                <th>Current</th>
                <th>New</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((d) => (
                <tr key={d.path}>
                  <td className="mono">{d.path}</td>
                  <td className="mono old">{d.oldValue}</td>
                  <td className="mono new">{d.newValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small">
          A backup is created before applying. The service restarts in its current mode,
          and the saved file is byte-verified. On failure the app attempts a verified rollback.
          TOML comments and formatting are not preserved by Apply; Restore recovers the exact backup.
        </p>
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={onConfirm}
            disabled={busy || diff.length === 0}
          >
            {busy ? 'Applying…' : 'Back up & apply'}
          </button>
        </div>
      </div>
    </div>
  )
}
