import type { ConfigTree, PluginInfo } from '../../shared/types'
import { getPath } from '../../shared/configPath'
import { parseToml, serializeToml } from './toml'
import { devicePythonCommand } from './devicePython'

// Locate the package without importing plugins (imports can enable hardware/network behavior).
const DISCOVER = `
import importlib.util, json, os, sys
spec = importlib.util.find_spec("pwnagotchi")
if spec is None or not spec.submodule_search_locations:
    raise RuntimeError("Cannot locate Pwnagotchi in its Python environment")
package = list(spec.submodule_search_locations)[0]
paths = [os.path.join(package, "plugins", "default")]
if sys.argv[1]:
    paths.append(sys.argv[1])
names = set()
for path in paths:
    with os.scandir(path) as entries:
        for entry in entries:
            if entry.is_file() and entry.name.endswith(".py") and entry.name != "__init__.py":
                names.add(entry.name[:-3])
                if len(names) > 2000:
                    raise RuntimeError("Plugin catalog exceeds 2000 entries")
defaults_path = os.path.join(package, "defaults.toml")
defaults = ""
if os.path.exists(defaults_path):
    with open(defaults_path, "rb") as source:
        data = source.read(2000001)
    if len(data) > 2000000:
        raise RuntimeError("Packaged defaults exceed 2 MB")
    defaults = data.decode("utf-8")
print(json.dumps(dict(names=sorted(names), defaults=defaults)))
`

export function pluginDiscoveryCommand(sudo: string, customPath: string): string {
  return devicePythonCommand(sudo, DISCOVER, [customPath])
}

export function parsePluginDiscovery(text: string): { names: string[]; defaults: ConfigTree } {
  if (Buffer.byteLength(text) > 4_000_000) throw new Error('Plugin catalog response is too large')
  let value: unknown
  try { value = JSON.parse(text) }
  catch { throw new Error('Invalid plugin discovery response') }
  if (typeof value !== 'object' || value === null || !('names' in value) || !('defaults' in value) ||
    !Array.isArray(value.names) || value.names.length > 2000 ||
    !value.names.every((name: unknown) => typeof name === 'string' && validName(name)) ||
    typeof value.defaults !== 'string') throw new Error('Invalid plugin discovery response')
  return { names: value.names, defaults: parseToml(value.defaults) }
}

function validName(name: string): boolean {
  return Boolean(name) && !name.includes('\0') && !['__proto__', 'prototype', 'constructor'].includes(name)
}

function table(value: unknown): value is ConfigTree {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

function pluginTable(config: ConfigTree): ConfigTree {
  const plugins = getPath(config, 'main.plugins')
  if (plugins === undefined) return {}
  if (!table(plugins)) throw new Error('main.plugins must be a TOML table')
  return plugins
}

export function pluginCatalog(config: ConfigTree, installed: string[], defaults: ConfigTree): PluginInfo[] {
  const configured = pluginTable(config)
  const defaultPlugins = pluginTable(defaults)
  return [...new Set([...installed, ...Object.keys(configured)])].sort().map((name) => {
    if (!validName(name)) throw new Error('Unsupported plugin name')
    const options = configured[name]
    const defaultOptions = defaultPlugins[name]
    if (options !== undefined && !table(options) || defaultOptions !== undefined && !table(defaultOptions)) {
      throw new Error(`Plugin ${name} settings must be a TOML table`)
    }
    return { name, installed: installed.includes(name),
      configuration: serializeToml(options ?? {}),
      defaults: serializeToml(defaultOptions ?? {}) }
  })
}

export function replacePlugin(config: ConfigTree, name: string, text: string): string {
  if (typeof name !== 'string' || !validName(name)) throw new Error('Invalid plugin name')
  if (typeof text !== 'string' || Buffer.byteLength(text) > 2_000_000) throw new Error('Plugin settings exceed 2 MB')
  const options = parseToml(text)
  if (config.main !== undefined && !table(config.main)) throw new Error('main must be a TOML table')
  const plugins = pluginTable(config)
  const next = parseToml(serializeToml(config))
  if (!table(next.main)) next.main = {}
  next.main.plugins = { ...plugins, [name]: options }
  return serializeToml(next)
}
