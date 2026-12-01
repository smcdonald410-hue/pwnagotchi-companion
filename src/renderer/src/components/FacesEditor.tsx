import { useCallback, useEffect, useState } from 'react'
import type { AppearancePreset, ConfigChange, ConfigDiffEntry, ConfigTree } from '../../../shared/types'
import { changedValues, getPath } from '../../../shared/configPath'
import { DEFAULT_FACES } from '../../../shared/faces'
import DiffModal from './DiffModal'

interface Props {
  configVersion: number
  onApplied: () => void
  onBusyChange: (busy: boolean) => void
}

/** Face slots in display order with friendly labels. */
const FACE_SLOTS: { key: string; label: string }[] = [
  { key: 'awake', label: 'Awake' },
  { key: 'happy', label: 'Happy' },
  { key: 'excited', label: 'Excited' },
  { key: 'grateful', label: 'Grateful' },
  { key: 'motivated', label: 'Motivated' },
  { key: 'demotivated', label: 'Demotivated' },
  { key: 'cool', label: 'Cool' },
  { key: 'smart', label: 'Smart' },
  { key: 'intense', label: 'Intense' },
  { key: 'bored', label: 'Bored' },
  { key: 'lonely', label: 'Lonely' },
  { key: 'sad', label: 'Sad' },
  { key: 'angry', label: 'Angry' },
  { key: 'sleep', label: 'Sleeping' },
  { key: 'sleep2', label: 'Sleeping 2' },
  { key: 'look_r', label: 'Look right' },
  { key: 'look_l', label: 'Look left' },
  { key: 'look_r_happy', label: 'Look right happy' },
  { key: 'look_l_happy', label: 'Look left happy' },
  { key: 'friend', label: 'Friend nearby' },
  { key: 'broken', label: 'Broken' },
  { key: 'debug', label: 'Debug' }
]

export default function FacesEditor({ configVersion, onApplied, onBusyChange }: Props): React.JSX.Element {
  const [faces, setFaces] = useState<Record<string, string> | null>(null)
  const [baseline, setBaseline] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<ConfigChange[]>([])
  const [diff, setDiff] = useState<ConfigDiffEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [presets, setPresets] = useState<AppearancePreset[]>([])
  const [presetId, setPresetId] = useState('')
  const [presetName, setPresetName] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      const config: ConfigTree = await window.api.getConfig()
      const tree = getPath(config, 'ui.faces')
      const result: Record<string, string> = { ...DEFAULT_FACES }
      if (tree && typeof tree === 'object' && !Array.isArray(tree)) {
        for (const slot of FACE_SLOTS) {
          const v = (tree as ConfigTree)[slot.key]
          if (typeof v === 'string') result[slot.key] = v
        }
      }
      setFaces(result)
      setBaseline(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load, configVersion])
  useEffect(() => { window.api.listPresets().then(setPresets).catch((err: unknown) =>
    setError(err instanceof Error ? err.message : String(err))) }, [])

  if (!faces) return <p className={error ? 'error-box' : 'muted'}>{error ?? 'Loading faces…'}</p>

  const changes = (): ConfigChange[] =>
    changedValues(
      Object.entries(faces).map(([key, value]) => ({ path: `ui.faces.${key}`, value })),
      Object.entries(baseline).map(([key, value]) => ({ path: `ui.faces.${key}`, value }))
    )

  const preview = async (): Promise<void> => {
    setError(null)
    try {
      const edits = changes()
      setDiff(await window.api.previewChanges(edits))
      setPending(edits)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const apply = async (): Promise<void> => {
    setBusy(true)
    onBusyChange(true)
    setError(null)
    try {
      const result = await window.api.applyChanges(pending)
      if (result.ok) {
        setMessage(`Applied. Backup ${result.backupId} created; service restarted.`)
        setDiff(null)
        onApplied()
        await load()
      } else {
        setDiff(null)
        setError(result.error ?? 'Apply failed')
      }
    } catch (err) {
      setDiff(null)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      onBusyChange(false)
    }
  }

  return (
    <div>
      <h2>Faces</h2>
      <p className="muted">
        Customize the expressions shown on the display. Keep them short so they fit.
        Unset faces show built-in defaults; only edited faces are saved.
      </p>
      <section className="panel">
        <h3>Appearance presets</h3>
        <select value={presetId} onChange={(e) => {
          setPresetId(e.target.value)
          const preset = presets.find((item) => item.id === e.target.value)
          setPresetName(preset?.name ?? '')
        }}><option value="">New preset</option>
          {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
        </select>
        <div className="field"><label>Preset name</label><input value={presetName} onChange={(e) => setPresetName(e.target.value)} /></div>
        <div className="row">
          <button className="btn btn-secondary" disabled={!presetId} onClick={() => {
            const preset = presets.find((item) => item.id === presetId)
            if (preset) { setFaces({ ...faces, ...preset.faces }); setMessage('Preset loaded into form only. Review & apply to save on the Pi.') }
          }}>Load into form</button>
          <button className="btn btn-secondary" onClick={async () => {
            try {
              const preset = await window.api.savePreset({ ...(presetId ? { id: presetId } : {}), name: presetName, faces })
              setPresetId(preset.id); setPresets(await window.api.listPresets()); setMessage('Preset saved locally.')
            } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
          }}>Save preset</button>
          <button className="btn btn-secondary" disabled={!presetId} onClick={async () => {
            try { await window.api.deletePreset(presetId); setPresets(await window.api.listPresets()); setPresetId(''); setPresetName('') }
            catch (err) { setError(err instanceof Error ? err.message : String(err)) }
          }}>Delete preset</button>
        </div>
      </section>

      <div className="faces-grid">
        {FACE_SLOTS.filter((slot) => slot.key in faces).map((slot) => (
          <div className="face-card" key={slot.key}>
            <div className="face-preview">{faces[slot.key] || '·'}</div>
            <label>{slot.label}</label>
            <input
              value={faces[slot.key]}
              onChange={(e) => {
                setMessage(null)
                setFaces({ ...faces, [slot.key]: e.target.value })
              }}
            />
          </div>
        ))}
      </div>

      {error && <div className="error-box">{error}</div>}
      {message && <div className="success-box">{message}</div>}

      <div className="actions">
        <button className="btn btn-secondary" onClick={load}>
          Discard changes
        </button>
        <button className="btn btn-primary" onClick={preview}>
          Review & apply…
        </button>
      </div>

      {diff && (
        <DiffModal diff={diff} busy={busy} onConfirm={apply} onCancel={() => setDiff(null)} />
      )}
    </div>
  )
}
