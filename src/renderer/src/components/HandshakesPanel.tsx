import { useEffect, useState } from 'react'
import type { CaptureDownloadResult, HandshakeDetails, HandshakeInfo } from '../../../shared/types'
import WpaSecStatusPanel from './WpaSecStatusPanel'

const PAGE_SIZE = 50

export default function HandshakesPanel({ simulated }: { simulated: boolean }): React.JSX.Element {
  const [captures, setCaptures] = useState<HandshakeInfo[]>([])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('newest')
  const [page, setPage] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [reading, setReading] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [details, setDetails] = useState<HandshakeDetails | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [downloadResult, setDownloadResult] = useState<CaptureDownloadResult | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setCaptures([])
    setError(null)
    window.api.listHandshakes().then((items) => {
      if (active) setCaptures(items)
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : String(err))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [refresh])

  useEffect(() => {
    if (selected === null) return
    let active = true
    setReading(true)
    window.api.readHandshake(selected).then((value) => {
      if (active) setDetails(value)
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : String(err))
    }).finally(() => {
      if (active) setReading(false)
    })
    return () => { active = false }
  }, [selected])

  const select = (id: string | null): void => {
    setDetails(null)
    setRevealed(false)
    setError(null)
    setReading(id !== null)
    setSelected(id)
  }
  const reload = (): void => {
    select(null)
    setPage(0)
    setRefresh((value) => value + 1)
  }
  const download = async (ids: string[]): Promise<void> => {
    setError(null)
    setDownloadResult(null)
    setDownloading(true)
    try { setDownloadResult(await window.api.downloadHandshakes(ids)) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setDownloading(false) }
  }

  const term = query.trim().toLowerCase()
  const filtered = captures.filter((item) =>
    [item.network, item.bssid ?? '', item.fileName, item.id].some((value) => value.toLowerCase().includes(term)))
    .sort((a, b) => {
      if (sort === 'network') return a.network.localeCompare(b.network) || a.id.localeCompare(b.id)
      if (sort === 'size') return b.sizeBytes - a.sizeBytes || a.id.localeCompare(b.id)
      const difference = Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt)
      return (sort === 'oldest' ? -difference : difference) || a.id.localeCompare(b.id)
    })
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages - 1)
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)

  return (
    <div>
      <h2>Handshakes</h2>
      {simulated && <p className="badge badge-sim">SIMULATED CAPTURES AND KEYS</p>}
      <p className="muted">Browse captures and read keys already downloaded by the device's WPA-sec plugin.
        No uploads or password cracking are performed. Only inspect networks you are authorized to access.</p>
      <p className="muted">Download captures over SFTP into a folder on this computer. Existing files are never overwritten.
        Captures may contain sensitive network data; keep them private.</p>
      <WpaSecStatusPanel refreshVersion={refresh} />
      <div className="handshake-controls">
        <div className="field">
          <label htmlFor="capture-search">Search network, BSSID, or filename</label>
          <input id="capture-search" type="search" value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(0) }} />
        </div>
        <div className="field">
          <label htmlFor="capture-sort">Sort captures</label>
          <select id="capture-sort" value={sort} onChange={(event) => { setSort(event.target.value); setPage(0) }}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="network">Network name</option>
            <option value="size">Largest first</option>
          </select>
        </div>
        <button className="btn btn-secondary" disabled={loading} onClick={reload}>Refresh</button>
        <button className="btn btn-secondary" disabled={simulated || loading || downloading || filtered.length === 0}
          onClick={() => void download(filtered.map((item) => item.id))}>
          {downloading ? 'Downloading...' : `Download all matching (${filtered.length})`}
        </button>
      </div>
      {error && <div className="error-box" role="alert">{error}</div>}
      {downloadResult && <div role="status">
        <p>Downloaded {downloadResult.downloaded} capture(s). {downloadResult.failures.length} failed.</p>
        {downloadResult.failures.length > 0 && <ul>{downloadResult.failures.map((failure) =>
          <li key={failure.id}>{failure.id}: {failure.error}</li>)}</ul>}
      </div>}
      {loading ? <p className="muted">Loading captures...</p> : (captures.length > 0 || !error) && <>
        <p className="muted small">{filtered.length} of {captures.length} captures.
          Network names below are inferred from filenames; WPA-sec results contain the original SSID.</p>
        {filtered.length === 0 ? <p className="muted">{captures.length ? 'No captures match your search.' : 'No capture files found.'}</p> :
          <div className="handshake-table-wrap">
            <table className="backup-table">
              <thead><tr><th>Network / file</th><th>BSSID</th><th>Modified (local time)</th><th>Size</th><th>Actions</th></tr></thead>
              <tbody>{visible.map((item) => <tr key={item.id}>
                <td><strong>{item.network}</strong><div className="muted small mono">{item.id}</div></td>
                <td className="mono">{item.bssid ?? 'Unknown'}</td>
                <td>{new Date(item.modifiedAt).toLocaleString()}</td>
                <td>{item.sizeBytes.toLocaleString()} bytes</td>
                <td><button className="btn btn-secondary" disabled={selected === item.id}
                  onClick={() => select(item.id)}>Read WPA keys</button>{' '}
                  <button className="btn btn-secondary" disabled={simulated || downloading}
                    onClick={() => void download([item.id])}>Download</button></td>
              </tr>)}</tbody>
            </table>
          </div>}
        {pages > 1 && <div className="row handshake-pagination">
          <button className="btn btn-secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span>Page {currentPage + 1} of {pages}</span>
          <button className="btn btn-secondary" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</button>
        </div>}
      </>}
      {selected && <section className="panel handshake-details">
        <div className="row">
          <h3>WPA-sec results</h3>
          <button className="btn btn-secondary" onClick={() => select(null)}>Close / hide keys</button>
        </div>
        {reading && <p className="muted">Reading downloaded results...</p>}
        {details && <>
          <p className="mono">{details.capture.id}</p>
          <p>{details.resultsMessage}</p>
          {details.resultsModifiedAt && <p className="muted small">
            Results file last updated: {new Date(details.resultsModifiedAt).toLocaleString()}. These are cached results, not a live WPA-sec lookup.
          </p>}
          {details.keys.length > 0 && <>
            <label className="check">
              <input type="checkbox" checked={revealed} onChange={(event) => setRevealed(event.target.checked)} />
              Reveal WPA keys (keep them private)
            </label>
            {details.keys.map((key, index) => <div className="card" key={index}>
              <strong>{key.network}</strong>
              <p className="muted small mono">BSSID {key.bssid} / Station {key.station}</p>
              <div className="mono wpa-key">{revealed ? key.password : 'Hidden'}</div>
            </div>)}
          </>}
        </>}
      </section>}
    </div>
  )
}
