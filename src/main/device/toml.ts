import { parse, stringify } from 'smol-toml'
import type { ConfigChange, ConfigTree } from '../../shared/types'
import { setPath } from '../../shared/configPath'

/**
 * TOML round-trip helpers for /etc/pwnagotchi/config.toml.
 *
 * The whole file is parsed, changed paths are set on the parsed tree, and the
 * tree is re-serialized — so keys the app does not know about are preserved.
 * Comments and key order are not preserved (a backup is always taken first).
 */

export function parseToml(text: string): ConfigTree {
  return parse(text, { integersAsBigInt: false })
}

export function serializeToml(tree: ConfigTree): string {
  return stringify(tree) + '\n'
}

/** Returns a new tree with the changes applied; the input is not mutated. */
export function applyChangesToTree(tree: ConfigTree, changes: ConfigChange[]): ConfigTree {
  const next = parseToml(serializeToml(tree))
  for (const change of changes) {
    setPath(next, change.path, change.value)
  }
  return next
}
