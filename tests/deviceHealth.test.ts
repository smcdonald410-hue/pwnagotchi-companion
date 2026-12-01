import { describe, expect, it } from 'vitest'
import { parseSystemHealth, systemHealthCommand } from '../src/main/device/deviceHealth'

describe('device health parsing', () => {
  it('parses supported Linux health metrics and service state', () => {
    const health = parseSystemHealth([
      'temperature_milli_c=42125',
      'memory_bytes=536870912 318767104',
      'disk_bytes=8589934592 2147483648 6442450944',
      'pwnagotchi_service=active',
      'bettercap_service=inactive'
    ].join('\n'), '2026-01-01T00:00:00.000Z')

    expect(health).toMatchObject({
      temperatureC: 42.1,
      memoryTotalBytes: 536870912,
      memoryAvailableBytes: 318767104,
      diskTotalBytes: 8589934592,
      diskUsedBytes: 2147483648,
      diskAvailableBytes: 6442450944,
      pwnagotchiService: 'active',
      bettercapService: 'inactive',
      checkedAt: '2026-01-01T00:00:00.000Z'
    })
  })

  it('represents unavailable and malformed metrics explicitly', () => {
    const health = parseSystemHealth([
      'temperature_milli_c=unavailable',
      'memory_bytes=bad 500',
      'disk_bytes=unavailable',
      'pwnagotchi_service=',
      'bettercap_service=failed'
    ].join('\n'))

    expect(health.temperatureC).toBeNull()
    expect(health.memoryTotalBytes).toBeNull()
    expect(health.diskTotalBytes).toBeNull()
    expect(health.pwnagotchiService).toBe('unknown')
    expect(health.bettercapService).toBe('failed')
  })

  it('limits the remote check to read-only system metrics', () => {
    const command = systemHealthCommand()
    expect(command).toContain('/proc/meminfo')
    expect(command).toContain('df -P -B1 /')
    expect(command).toContain('systemctl is-active')
    expect(command).not.toMatch(/restart|stop|start|sudo|curl|wget/)
  })
})
