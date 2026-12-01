import { useState } from 'react'
import type { StorePlugin } from '../../../shared/types'

interface Props { onBusyChange: (busy: boolean) => void; onChanged: () => void }

export default function PluginStore({ onBusyChange, onChanged }: Props): React.JSX.Element {
  const [plugins, setPlugins] = useState<StorePlugin[] | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState<{ action: 'install' | 'uninstall'; plugin: StorePlugin } | null>(null)

  const load = async (): Promise<void> => {
    setBusy(true)
    onBusyChange(true)
    setError(null)
    try { setPlugins(await window.api.getStorePlugins()) }
    catch (err) {
      setPlugins(null)
      setError(err instanceof Error ? err.message : String(err))
    } finally { setBusy(false); onBusyChange(false) }
  }
  const apply = async (): Promise<void> => {
    if (!pending) return
    setBusy(true)
    onBusyChange(true)
    setError(null)
    setMessage(null)
    try {
      await window.api.changeStorePlugin(pending.action, pending.plugin.name)
      setMessage(`PwnStore reported ${pending.action} success for ${pending.plugin.name}. Check its settings and PwnStore status before restarting the service.`)
      try { setPlugins(await window.api.getStorePlugins()) }
      catch (err) {
        setPlugins(null)
        setError(`Operation succeeded, but the catalog could not be refreshed: ${err instanceof Error ? err.message : String(err)}`)
      }
    } catch (err) {
      setError(`${err instanceof Error ? err.message : String(err)}. If the connection failed, the operation's outcome may be unknown; refresh and inspect the device before retrying.`)
      setPlugins(null)
    } finally { onChanged(); setPending(null); setBusy(false); onBusyChange(false) }
  }
  const categories = [...new Set((plugins ?? []).map((item) => item.category))].sort()
  const filtered = (plugins ?? []).filter((item) =>
    (category === 'all' || item.category === category) &&
    `${item.name} ${item.description} ${item.author}`.toLowerCase().includes(query.trim().toLowerCase()))

  return <section className="panel">
    <h3>PwnStore catalog</h3>
    <p className="muted">Uses the connected device&apos;s PwnStore and its installer. Plugin code comes from third parties
      and may change configuration, access hardware, interact with networks, or send data. Review each plugin before installing.</p>
    <p className="muted small">PwnStore and the web UI must be enabled and reachable on the device&apos;s loopback interface.
      Installed status is reported by PwnStore and may not include built-in plugins. No service restart is initiated by this app.</p>
    {error && <div className="error-box" role="alert">{error}</div>}
    {message && <div className="success-box">{message}</div>}
    <button className="btn btn-secondary" disabled={busy} onClick={load}>
      {busy ? 'Working...' : plugins ? 'Refresh PwnStore' : 'Load PwnStore catalog'}
    </button>
    {plugins && <>
      <div className="field">
        <label htmlFor="store-search">Search PwnStore</label>
        <input id="store-search" type="search" value={query} disabled={busy} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="store-category">Category</label>
        <select id="store-category" value={category} disabled={busy} onChange={(event) => setCategory(event.target.value)}>
          <option value="all">All categories</option>
          {categories.map((item) => <option value={item} key={item}>{item}</option>)}
        </select>
      </div>
      <p className="muted">{filtered.length} of {plugins.length} plugins</p>
      {filtered.map((plugin) => <div className="panel" key={plugin.name}>
        <h4>{plugin.name} {plugin.installed && <span className="badge badge-live">Installed per PwnStore</span>}</h4>
        <p className="muted small">{plugin.category} | {plugin.author} | {plugin.version}</p>
        <p>{plugin.description}</p>
        <p className="muted small">Catalog source: <span className="mono">{plugin.source}</span></p>
        <button className="btn btn-secondary" disabled={busy}
          onClick={() => setPending({ action: plugin.installed ? 'uninstall' : 'install', plugin })}>
          {plugin.installed ? 'Uninstall...' : 'Install...'}
        </button>
      </div>)}
    </>}
    {pending && <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="store-confirm-title">
        <h3 id="store-confirm-title">{pending.action === 'install' ? 'Install' : 'Uninstall'} {pending.plugin.name}?</h3>
        <p>{pending.plugin.description}</p>
        <p className="muted small">PwnStore performs this operation on the device. It may modify plugin files or configuration;
          this is not covered by the app&apos;s configuration backup or rollback. Back up files first.
          Installing third-party code may run or enable it, including network or hardware actions.</p>
        <div className="modal-actions">
          <button className="btn btn-secondary" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={apply}>
            {busy ? 'Working...' : pending.action === 'install' ? 'Install plugin' : 'Uninstall plugin'}
          </button>
        </div>
      </div>
    </div>}
  </section>
}
