import type { DeviceInfo } from '../../shared/types'

export const CONFIG_PATH = '/etc/pwnagotchi/config.toml'

export function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

export function atomicReplaceCommand(sudo: string, source: string, expectedCurrent: string, expectedSource: string): string {
  const script = [
    'set -eu',
    `test ! -L ${CONFIG_PATH} || { echo "Refusing to replace a symlink" >&2; exit 1; }`,
    `test "$(sha256sum ${CONFIG_PATH} | cut -d " " -f1)" = ${shellQuote(expectedCurrent)} || { echo "Configuration changed; review again" >&2; exit 1; }`,
    `test "$(sha256sum ${shellQuote(source)} | cut -d " " -f1)" = ${shellQuote(expectedSource)} || { echo "Source verification failed" >&2; exit 1; }`,
    'tmp=$(mktemp /etc/pwnagotchi/.companion-XXXXXXXX)',
    `trap 'rm -f "$tmp"' EXIT`,
    `cp --preserve=mode,ownership ${CONFIG_PATH} "$tmp"`,
    `cat ${shellQuote(source)} > "$tmp"`,
    `cmp -s ${shellQuote(source)} "$tmp"`,
    `mv -fT "$tmp" ${CONFIG_PATH}`,
    `cmp -s ${shellQuote(source)} ${CONFIG_PATH}`
  ].join('; ')
  return `${sudo}flock -n /run/pwnagotchi-companion.lock sh -c ${shellQuote(script)}`
}

// Some Pi kernels omit /proc/.../children. Use ps parent IDs, restricted
// to the service tree, rather than pgrep (which can match its own query).
export function modeFromProcesses(mainPid: string, table: string): DeviceInfo['mode'] {
  const root = Number(mainPid.trim())
  if (!Number.isInteger(root) || root <= 0) return 'UNKNOWN'
  const rows = table.split('\n').flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)
    return match ? [{ pid: Number(match[1]), parent: Number(match[2]), args: match[3].split(/\s+/) }] : []
  })
  const pending = [root]
  const visited = new Set<number>()
  while (pending.length) {
    const pid = pending.pop()!
    if (visited.has(pid)) continue
    visited.add(pid)
    const process = rows.find((row) => row.pid === pid)
    if (process?.args.some((arg) => arg.endsWith('/pwnagotchi') || arg === 'pwnagotchi')) {
      return process.args.includes('--manual') ? 'MANU' : 'AUTO'
    }
    pending.push(...rows.filter((row) => row.parent === pid).map((row) => row.pid))
  }
  return 'UNKNOWN'
}
