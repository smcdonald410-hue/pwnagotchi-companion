import { useEffect, useState } from 'react'
import type { ConfigDiffEntry, PluginInfo } from '../../../shared/types'
import { setPluginBoolean } from '../../../shared/pluginSettings'
import DiffModal from './DiffModal'
import PluginStore from './PluginStore'

interface Props { configVersion: number; onApplied: () => void; onBusyChange: (busy: boolean) => void }

export default function PluginsPanel({ configVersion, onApplied, onBusyChange }: Props): React.JSX.Element {
  const [catalog, setCatalog] = useState<PluginInfo[] | null>(null)
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [query, setQuery] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [diff, setDiff] = useState<ConfigDiffEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setCatalog(null)
    setRevealed(false)
    setError(null)
    window.api.getPlugins().then((plugins) => {
      if (!active) return
      setCatalog(plugins)
      setSelected('')
      setDraft('')
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : String(err))
    })
    return () => { active = false }
  }, [configVersion, refresh])

  const plugin = catalog?.find((item) => item.name === selected)
  const dirty = plugin !== undefined && draft !== plugin.configuration
  const filtered = catalog?.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const choose = (name: string): void => {
    setSelected(name)
    setDraft(catalog?.find((item) => item.name === name)?.configuration ?? '')
    setRevealed(false)
    setError(null)
    setMessage(null)
  }
  const preview = async (text: string = draft): Promise<void> => {
    if (!plugin) return
    setBusy(true)
    onBusyChange(true)
    setError(null)
    setMessage(null)
    try { setDiff(await window.api.previewPlugin(plugin.name, text)) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false); onBusyChange(false) }
  }
  const apply = async (): Promise<void> => {
    setBusy(true)
    onBusyChange(true)
    setError(null)
    try {
      const result = await window.api.applyImport()
      if (!result.ok) throw new Error(result.error ?? 'Plugin update failed')
      setMessage(`Plugin settings saved. Backup: ${result.backupId}`)
      onApplied()
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false); onBusyChange(false); setDiff(null) }
  }
  const changeBoolean = async (key: 'enabled' | 'download_results', value: boolean): Promise<void> => {
    try {
      const next = setPluginBoolean(draft, key, value)
      setDraft(next)
      await preview(next)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  return <div>
    <PluginStore onBusyChange={onBusyChange} onChanged={() => setRefresh((value) => value + 1)} />
    <h2>Plugin settings</h2>
    <p className="muted">All installed built-in and custom plugins, plus configured plugins.
      Edit any option using TOML, including nested tables and arrays. This does not install plugin code.
      Review and apply changes to one plugin at a time; other plugins and device settings are preserved.</p>
    <p className="muted small">Settings may contain API keys or passwords. Keep them private.
      Enabling a plugin may upload data or interact with networks; only proceed where authorized.</p>
    {error && <div className="error-box" role="alert">{error}</div>}
    {message && <div className="success-box">{message}</div>}
    {!catalog ? !error && <p className="muted">Discovering installed plugins...</p> : <>
      <div className="field">
        <label htmlFor="plugin-search">Search plugins</label>
        <input id="plugin-search" type="search" value={query} disabled={dirty || busy}
          onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="plugin-select">Plugin ({filtered.length} of {catalog.length})</label>
        <select id="plugin-select" value={selected} disabled={dirty || busy} onChange={(event) => choose(event.target.value)}>
          <option value="">Select a plugin...</option>
          {filtered.map((item) => <option key={item.name} value={item.name}>
            {item.name}{item.installed ? '' : ' (configured; not installed)'}
          </option>)}
        </select>
      </div>
      {!catalog.length && <p className="muted">No plugins found.</p>}
      {plugin && <section className="panel">
        <h3>{plugin.name}</h3>
        {!plugin.installed && <p className="muted">This plugin is configured but its code was not found. Editing settings does not install it.</p>}
        {!plugin.configuration.trim() && <p className="muted">No configuration overrides yet. Packaged defaults may still apply.</p>}
        <div className="row">
          <button className="btn btn-secondary" disabled={busy || !plugin.installed}
            onClick={() => changeBoolean('enabled', true)}>Enable plugin...</button>
          <button className="btn btn-secondary" disabled={busy}
            onClick={() => changeBoolean('enabled', false)}>Disable plugin...</button>
        </div>
        {plugin.name === 'wpa-sec' && <>
          <button className="btn btn-secondary" disabled={busy}
            onClick={() => changeBoolean('download_results', true)}>Enable downloaded WPA-sec results...</button>
          <p className="muted small">Opens a review of download_results = true. Confirm Back up & apply to save it on the device.
            This does not enable the plugin, set an API key, or fetch results immediately.
            The plugin needs to be enabled, configured, and online to download results.</p>
        </>}
        <p className="muted small">These buttons open a review. Confirm Back up & apply to save settings and restart the device service.
          Any unsaved edits to this plugin are included in the review.</p>
        <details>
          <summary>Packaged default options (reference only)</summary>
          <pre className="plugin-defaults mono">{plugin.defaults.trim() || 'No packaged defaults available. Consult this plugin documentation for supported options.'}</pre>
        </details>
        <label className="check">
          <input type="checkbox" checked={revealed} onChange={(event) => setRevealed(event.target.checked)} />
          Show editable settings (may contain credentials)
        </label>
        {revealed && <div className="field">
          <label htmlFor="plugin-toml">Configuration overrides (TOML, without a main.plugins header)</label>
          <textarea id="plugin-toml" className="mono plugin-editor" rows={16} value={draft}
            disabled={busy} spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
        </div>}
        {dirty && <p className="muted small">Apply or discard your changes before switching plugins or refreshing.
          Removing an override resets that option to the device/plugin default.</p>}
        <div className="actions">
          <button className="btn btn-secondary" disabled={busy || !dirty}
            onClick={() => { setDraft(plugin.configuration); setError(null) }}>Discard changes</button>
          <button className="btn btn-primary" disabled={busy || !dirty} onClick={() => preview()}>Review & apply...</button>
        </div>
      </section>}
      <button className="btn btn-secondary" disabled={busy || dirty}
        onClick={() => setRefresh((value) => value + 1)}>Refresh plugin catalog</button>
    </>}
    {diff && <DiffModal diff={diff} busy={busy} onConfirm={apply} onCancel={() => setDiff(null)} />}
  </div>
}
