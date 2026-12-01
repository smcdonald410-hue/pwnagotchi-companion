import { describe, expect, it } from 'vitest'
import { modeFromProcesses } from '../src/main/device/remoteCommands'

describe('process-tree mode detection', () => {
  it('detects Manual from a launcher and virtualenv process without /proc children files', () => {
    const table = [
      '1684 1640 /usr/local/bin/bettercap -caplet pwnagotchi-manual',
      '7475 1 bash /usr/bin/pwnagotchi-launcher',
      '7481 7475 /home/pi/.pwn/bin/python3 /home/pi/.pwn/bin/pwnagotchi --manual'
    ].join('\n')
    expect(modeFromProcesses('7475\n', table)).toBe('MANU')
  })

  it('detects Auto through an intermediate shell and ignores unrelated Manual processes', () => {
    const table = [
      '10 1 bash /usr/bin/pwnagotchi-launcher',
      '11 10 sh launcher-child',
      '12 11 /home/pi/.pwn/bin/python3 /home/pi/.pwn/bin/pwnagotchi',
      '99 1 python3 /other/pwnagotchi --manual'
    ].join('\n')
    expect(modeFromProcesses('10', table)).toBe('AUTO')
  })

  it('reports unknown when only the launcher exists or the service is stopped', () => {
    expect(modeFromProcesses('10', '10 1 bash /usr/bin/pwnagotchi-launcher')).toBe('UNKNOWN')
    expect(modeFromProcesses('0', '99 1 /home/pi/.pwn/bin/pwnagotchi')).toBe('UNKNOWN')
  })
})
