interface Props {
  title: string
  children: React.ReactNode
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmModal({ title, children, busy, onConfirm, onCancel }: Props): React.JSX.Element {
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
        <div className="modal-actions">
          <button className="btn btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? 'Working…' : 'Confirm & restart service'}
          </button>
        </div>
      </div>
    </div>
  )
}
