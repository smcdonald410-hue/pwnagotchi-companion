import type { WpaSecStatus } from '../../shared/types'
import { devicePythonCommand } from './devicePython'

const STATUS_SCRIPT = `
import json, os, pathlib, sqlite3, sys
path = sys.argv[1]
if not os.path.lexists(path):
    print(json.dumps(dict(counts=None, message="Local WPA-sec database is absent. This fork may use a different status store, or the plugin has not initialized it.")))
else:
    if os.path.islink(path) or not os.path.isfile(path):
        raise ValueError("Local WPA-sec database must be a regular file, not a symlink")
    connection = sqlite3.connect(pathlib.Path(path).as_uri() + "?mode=ro", uri=True, timeout=5)
    try:
        connection.execute("PRAGMA query_only = ON")
        connection.set_progress_handler(lambda: 1, 10000000)
        rows = connection.execute("SELECT status, COUNT(*) FROM handshakes GROUP BY status").fetchall()
        counts = dict(pending=0, uploaded=0, invalid=0)
        names = {0: "pending", 1: "invalid", 2: "uploaded"}
        for status, count in rows:
            if type(status) is not int or status not in names:
                raise ValueError("Unsupported status value in local WPA-sec database")
            counts[names[status]] = count
        print(json.dumps(dict(counts=counts, message="Read from the local WPA-sec plugin database; not a live service lookup.")))
    finally:
        connection.close()
`

export function wpaSecStatusCommand(sudo: string): string {
  return devicePythonCommand(sudo, STATUS_SCRIPT, ['/etc/pwnagotchi/.wpa_sec_db'])
}

export function parseWpaUploadStatus(text: string): Pick<WpaSecStatus, 'uploads' | 'uploadsMessage'> {
  if (Buffer.byteLength(text) > 20_000) throw new Error('WPA-sec status response is too large')
  let value: unknown
  try { value = JSON.parse(text) }
  catch { throw new Error('Invalid local WPA-sec status response') }
  if (typeof value !== 'object' || value === null || !('counts' in value) ||
    !('message' in value) || typeof value.message !== 'string' || !value.message.trim()) {
    throw new Error('Invalid local WPA-sec status response')
  }
  if (value.counts === null) return { uploads: null, uploadsMessage: value.message }
  const counts = value.counts
  if (typeof counts !== 'object' || counts === null || !('pending' in counts) || !('uploaded' in counts) || !('invalid' in counts)) {
    throw new Error('Invalid local WPA-sec upload counts')
  }
  const count = (number: unknown): number is number => typeof number === 'number' && Number.isSafeInteger(number) && number >= 0
  if (!count(counts.pending) || !count(counts.uploaded) || !count(counts.invalid)) throw new Error('Invalid local WPA-sec upload counts')
  return { uploads: { pending: counts.pending, uploaded: counts.uploaded, invalid: counts.invalid }, uploadsMessage: value.message }
}
