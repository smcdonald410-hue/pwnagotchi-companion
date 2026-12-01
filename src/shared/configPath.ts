import type { ConfigChange, ConfigTree, ConfigValue } from './types'

/**
 * Helpers for reading and writing nested config values by dotted path.
 * Setting a value never removes or reorders sibling keys, which is how
 * the app guarantees unrecognized settings are preserved.
 */

export function getPath(tree: ConfigTree, path: string): ConfigValue | undefined {
  const parts = path.split('.')
  let node: ConfigValue | undefined = tree
  for (const part of parts) {
    if (node === undefined || typeof node !== 'object' || Array.isArray(node)) return undefined
    node = (node as ConfigTree)[part]
  }
  return node
}

export function setPath(tree: ConfigTree, path: string, value: ConfigValue): void {
  const parts = path.split('.')
  if (parts.some((part) => !part || ['__proto__', 'prototype', 'constructor'].includes(part))) {
    throw new Error('Invalid configuration path')
  }
  let node: ConfigTree = tree
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]
    const next = node[part]
    if (typeof next !== 'object' || next === null || Array.isArray(next)) {
      node[part] = {}
    }
    node = node[part] as ConfigTree
  }
  node[parts[parts.length - 1]] = value
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function formatValue(value: ConfigValue | undefined): string {
  if (value === undefined) return '(unset)'
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return `[${value.map((v) => JSON.stringify(v)).join(', ')}]`
  if (typeof value === 'object') return JSON.stringify(value)
  return JSON.stringify(value)
}

export function changedValues(changes: ConfigChange[], baseline: ConfigChange[]): ConfigChange[] {
  const values = new Map(baseline.map((change) => [change.path, formatValue(change.value)]))
  return changes.filter((change) => values.get(change.path) !== formatValue(change.value))
}
