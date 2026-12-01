import type { ConfigTree, ConfigValue } from './types'
import { formatValue } from './configPath'

export function changedPaths(before: ConfigTree, after: ConfigTree): string[] {
  const paths: string[] = []
  const table = (value: ConfigValue | undefined): value is ConfigTree =>
    typeof value === 'object' && value !== null && !(value instanceof Date) && !Array.isArray(value)
  const visit = (a: ConfigTree, b: ConfigTree, prefix: string): void => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const path = prefix ? `${prefix}.${key}` : key
      if (table(a[key]) && table(b[key])) visit(a[key], b[key], path)
      else if (formatValue(a[key]) !== formatValue(b[key])) paths.push(path)
    }
  }
  visit(before, after, '')
  return paths.sort()
}
