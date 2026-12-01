import type { DeviceHealth, DeviceServiceState } from '../../shared/types'

export function systemHealthCommand(): string {
  return [
    "printf 'temperature_milli_c='; if [ -r /sys/class/thermal/thermal_zone0/temp ]; then cat /sys/class/thermal/thermal_zone0/temp; else printf 'unavailable\\n'; fi",
    "awk '/^MemTotal:/ { total=$2*1024 } /^MemAvailable:/ { available=$2*1024 } END { if (total > 0 && available >= 0) printf \"memory_bytes=%.0f %.0f\\n\", total, available; else print \"memory_bytes=unavailable\" }' /proc/meminfo",
    "df -P -B1 / 2>/dev/null | awk 'NR==2 { printf \"disk_bytes=%s %s %s\\n\", $2, $3, $4 }' || printf 'disk_bytes=unavailable\\n'",
    "printf 'pwnagotchi_service='; systemctl is-active pwnagotchi 2>/dev/null || true; printf '\\n'",
    "printf 'bettercap_service='; systemctl is-active bettercap 2>/dev/null || true; printf '\\n'"
  ].join('; ')
}

function serviceState(value: string | undefined): DeviceServiceState {
  const state = value?.trim()
  switch (state) {
    case 'active':
    case 'inactive':
    case 'failed':
    case 'activating':
    case 'deactivating':
      return state
    default:
      return 'unknown'
  }
}

export function parseSystemHealth(output: string, checkedAt = new Date().toISOString()): DeviceHealth {
  const values = new Map(output.split(/\r?\n/).flatMap((line) => {
    const separator = line.indexOf('=')
    return separator < 0 ? [] : [[line.slice(0, separator), line.slice(separator + 1)] as const]
  }))
  const number = (value: string | undefined): number | null => {
    if (!value || value === 'unavailable') return null
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
  }
  const pair = (key: string): [number | null, number | null] => {
    const parts = values.get(key)?.trim().split(/\s+/) ?? []
    return [number(parts[0]), number(parts[1])]
  }
  const [memoryTotalBytes, memoryAvailableBytes] = pair('memory_bytes')
  const [diskTotalBytes, diskUsedBytes, diskAvailableBytes] = (() => {
    const parts = values.get('disk_bytes')?.trim().split(/\s+/) ?? []
    return [number(parts[0]), number(parts[1]), number(parts[2])]
  })()
  const temperatureMilliC = number(values.get('temperature_milli_c'))
  const usableTemperature = temperatureMilliC !== null && temperatureMilliC <= 150_000

  return {
    checkedAt,
    temperatureC: usableTemperature ? Math.round((temperatureMilliC / 1000) * 10) / 10 : null,
    memoryTotalBytes,
    memoryAvailableBytes: memoryTotalBytes !== null && memoryAvailableBytes !== null && memoryAvailableBytes <= memoryTotalBytes
      ? memoryAvailableBytes : null,
    diskTotalBytes,
    diskUsedBytes,
    diskAvailableBytes,
    pwnagotchiService: serviceState(values.get('pwnagotchi_service')),
    bettercapService: serviceState(values.get('bettercap_service'))
  }
}
