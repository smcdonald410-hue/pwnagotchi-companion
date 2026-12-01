import { useCallback, useEffect, useState } from 'react'
import type { ConfigChange, ConfigDiffEntry, ConfigTree } from '../../../shared/types'
import { changedValues, getPath } from '../../../shared/configPath'
import DiffModal from './DiffModal'

interface Props {
  configVersion: number
  onApplied: () => void
  onBusyChange: (busy: boolean) => void
}

const DISPLAY_TYPES = [
  'waveshare_1',
  'waveshare_2',
  'waveshare_3',
  'waveshare_4',
  'waveshare144lcd',
  'waveshare27inch',
  'inky',
  'displayhatmini',
  'spotpear24inch'
]

const LANGS = ['en', 'de', 'el', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ru']

interface FormState {
  name: string
  lang: string
  whitelist: string
  advertise: boolean
  deauth: boolean
  associate: boolean
  displayType: string
  rotation: number
  invert: boolean
  webPort: number
}

function formFromConfig(config: ConfigTree): FormState {
  const whitelist = getPath(config, 'main.whitelist')
  return {
    name: String(getPath(config, 'main.name') ?? ''),
    lang: String(getPath(config, 'main.lang') ?? 'en'),
    whitelist: Array.isArray(whitelist) ? whitelist.map(String).join('\n') : '',
    advertise: Boolean(getPath(config, 'personality.advertise')),
    deauth: Boolean(getPath(config, 'personality.deauth')),
    associate: Boolean(getPath(config, 'personality.associate')),
    displayType: String(getPath(config, 'ui.display.type') ?? 'waveshare_2'),
    rotation: Number(getPath(config, 'ui.display.rotation') ?? 0),
    invert: Boolean(getPath(config, 'ui.invert')),
    webPort: Number(getPath(config, 'ui.web.port') ?? 8080)
  }
}

function changesFromForm(form: FormState): ConfigChange[] {
  const changes: ConfigChange[] = [
    { path: 'main.name', value: form.name.trim() },
    { path: 'main.lang', value: form.lang },
    {
      path: 'main.whitelist',
      value: form.whitelist
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
    },
    { path: 'personality.advertise', value: form.advertise },
    { path: 'personality.deauth', value: form.deauth },
    { path: 'personality.associate', value: form.associate },
    { path: 'ui.display.type', value: form.displayType },
    { path: 'ui.display.rotation', value: form.rotation },
    { path: 'ui.invert', value: form.invert },
    { path: 'ui.web.port', value: form.webPort }
  ]
  return changes
}

export default function ConfigEditor({ configVersion, onApplied, onBusyChange }: Props): React.JSX.Element {
  const [form, setForm] = useState<FormState | null>(null)
  const [baseline, setBaseline] = useState<FormState | null>(null)
  const [pending, setPending] = useState<ConfigChange[]>([])
  const [diff, setDiff] = useState<ConfigDiffEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const loaded = formFromConfig(await window.api.getConfig())
      setForm(loaded)
      setBaseline(loaded)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load, configVersion])

  if (!form || !baseline) return <p className={error ? 'error-box' : 'muted'}>{error ?? 'Loading configuration…'}</p>

  const update = (patch: Partial<FormState>): void => {
    setMessage(null)
    setForm({ ...form, ...patch })
  }

  const preview = async (): Promise<void> => {
    setError(null)
    try {
      const changes = changedValues(changesFromForm(form), changesFromForm(baseline))
      if (changes.some((change) => change.path === 'main.name') && !/^[a-zA-Z0-9-]{2,25}$/.test(form.name.trim())) {
        throw new Error('Device name must be 2-25 letters, numbers, or hyphens')
      }
      if (changes.some((change) => change.path === 'ui.web.port') &&
          (!Number.isInteger(form.webPort) || form.webPort < 1 || form.webPort > 65535)) {
        throw new Error('Web UI port must be an integer from 1 to 65535')
      }
      setDiff(await window.api.previewChanges(changes))
      setPending(changes)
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
      <h2>Configuration</h2>

      <section className="panel">
        <h3>General</h3>
        <div className="field">
          <label>Device name</label>
          <input value={form.name} onChange={(e) => update({ name: e.target.value })} />
        </div>
        <div className="field">
          <label>Language</label>
          <select value={form.lang} onChange={(e) => update({ lang: e.target.value })}>
            {!LANGS.includes(form.lang) && <option>{form.lang}</option>}
            {LANGS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Whitelisted networks (one per line — never attacked)</label>
          <textarea
            rows={3}
            value={form.whitelist}
            onChange={(e) => update({ whitelist: e.target.value })}
          />
        </div>
      </section>

      <section className="panel">
        <h3>Personality</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={form.advertise}
            onChange={(e) => update({ advertise: e.target.checked })}
          />
          Advertise to nearby pwnagotchis
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={form.deauth}
            onChange={(e) => update({ deauth: e.target.checked })}
          />
          Deauth clients to capture handshakes
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={form.associate}
            onChange={(e) => update({ associate: e.target.checked })}
          />
          Associate with access points
        </label>
      </section>

      <section className="panel">
        <h3>Display</h3>
        <div className="field">
          <label>Display type</label>
          <select
            value={form.displayType}
            onChange={(e) => update({ displayType: e.target.value })}
          >
            {!DISPLAY_TYPES.includes(form.displayType) && <option>{form.displayType}</option>}
            {DISPLAY_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Rotation</label>
          <select
            value={form.rotation}
            onChange={(e) => update({ rotation: Number(e.target.value) })}
          >
            {![0, 90, 180, 270].includes(form.rotation) && <option value={form.rotation}>{form.rotation}°</option>}
            {[0, 90, 180, 270].map((r) => (
              <option key={r} value={r}>
                {r}°
              </option>
            ))}
          </select>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={form.invert}
            onChange={(e) => update({ invert: e.target.checked })}
          />
          Invert colors (black background)
        </label>
        <div className="field">
          <label>Web UI port</label>
          <input
            type="number"
            value={form.webPort}
            onChange={(e) => update({ webPort: Number(e.target.value) })}
          />
        </div>
      </section>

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
