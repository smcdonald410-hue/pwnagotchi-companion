import type { ConfigTree } from '../../shared/types'
import { DEFAULT_FACES } from '../../shared/faces'

/**
 * Default configuration for the simulated device, modeled on a real
 * /etc/pwnagotchi/config.toml. Includes keys the UI does not expose
 * (e.g. bettercap, fs) so preservation of unknown settings is exercised.
 */
export function defaultMockConfig(): ConfigTree {
  return {
    main: {
      name: 'pwnagotchi',
      lang: 'en',
      whitelist: ['MyHomeNetwork'],
      confd: '/etc/pwnagotchi/conf.d/',
      custom_plugin_repos: [],
      plugins: {
        grid: { enabled: true, report: true },
        'auto-update': { enabled: true, install: true, interval: 1 },
        webcfg: { enabled: false },
        bt_tether: { enabled: false, phone: '', ip: '' },
        gps: { enabled: false, device: '/dev/ttyUSB0', speed: 9600 },
        memtemp: { enabled: false, scale: 'celsius', orientation: 'horizontal' }
      }
    },
    personality: {
      advertise: true,
      deauth: true,
      associate: true,
      channels: [],
      min_rssi: -200,
      recon_time: 30,
      max_inactive_scale: 2,
      bored_num_epochs: 15,
      sad_num_epochs: 25,
      excited_num_epochs: 10
    },
    ui: {
      fps: 0.0,
      invert: false,
      cursor: true,
      faces: { ...DEFAULT_FACES },
      display: {
        enabled: true,
        type: 'waveshare_2',
        rotation: 180
      },
      web: {
        enabled: true,
        address: '0.0.0.0',
        port: 8080,
        username: 'changeme',
        password: 'changeme'
      }
    },
    bettercap: {
      handshakes: '/root/handshakes',
      silence: [
        'ble.device.new',
        'ble.device.lost',
        'wifi.client.new',
        'wifi.client.lost'
      ]
    },
    fs: {
      memory: {
        enabled: true,
        mounts: {
          log: { enabled: true, mount: '/var/log', size: '50M' }
        }
      }
    }
  }
}
