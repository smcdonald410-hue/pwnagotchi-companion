import { parse, stringify } from 'smol-toml'

export function setPluginBoolean(text: string, key: 'enabled' | 'download_results', value: boolean): string {
  let options: ReturnType<typeof parse>
  try { options = parse(text, { integersAsBigInt: false }) }
  catch { throw new Error('Fix the TOML syntax before changing plugin settings.') }
  options[key] = value
  return stringify(options) + '\n'
}
