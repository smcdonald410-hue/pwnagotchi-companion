import type { ConfigTree } from './types'
import { getPath } from './configPath'

export interface PluginField {
  path: string
  label: string
  fallback: string | number | boolean
  min?: number
  max?: number
}

export function pluginFields(config: ConfigTree): { name: string; fields: PluginField[] }[] {
  const field = (plugin: string, key: string, fallback: PluginField['fallback'], min?: number, max?: number): PluginField =>
    ({ path: `main.plugins.${plugin}.${key}`, label: key, fallback, min, max })
  const tether = getPath(config, 'main.plugins.bt_tether') && !getPath(config, 'main.plugins.bt-tether') ? 'bt_tether' : 'bt-tether'
  const devices = getPath(config, `main.plugins.${tether}.devices`)
  const names = devices && typeof devices === 'object' && !Array.isArray(devices)
    ? Object.keys(devices).filter((name) => /^[a-zA-Z0-9_-]+$/.test(name)) : ['android-phone', 'ios-phone']
  return [
    { name: 'PwnGRID', fields: [field('grid', 'enabled', true), field('grid', 'report', true)] },
    { name: 'Auto-update', fields: [field('auto-update', 'enabled', true), field('auto-update', 'install', true), field('auto-update', 'interval', 1, 1)] },
    { name: 'Web config', fields: [field('webcfg', 'enabled', true)] },
    { name: 'Bluetooth tether', fields: [field(tether, 'enabled', false),
      ...names.flatMap((name) => [
        field(tether, `devices.${name}.enabled`, false),
        field(tether, `devices.${name}.mac`, ''),
        field(tether, `devices.${name}.ip`, name === 'ios-phone' ? '172.20.10.6' : '192.168.44.44'),
        field(tether, `devices.${name}.netmask`, 24, 1, 32),
        field(tether, `devices.${name}.share_internet`, true)
      ])] },
    { name: 'GPS', fields: [field('gps', 'enabled', false), field('gps', 'device', '/dev/ttyUSB0'), field('gps', 'speed', 19200, 1)] },
    { name: 'Memory/temperature', fields: [field('memtemp', 'enabled', false), field('memtemp', 'scale', 'celsius'), field('memtemp', 'orientation', 'horizontal')] }
  ]
}
