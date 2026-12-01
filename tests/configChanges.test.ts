import { describe, expect, it } from 'vitest'
import { changedValues } from '../src/shared/configPath'

describe('edited settings', () => {
  it('sends only changed fields, not unchanged form defaults or other faces', () => {
    const baseline = [
      { path: 'ui.faces.happy', value: '(happy)' },
      { path: 'ui.faces.awake', value: '(awake)' },
      { path: 'main.plugins.gps.enabled', value: false }
    ]
    const edited = baseline.map((change) =>
      change.path === 'ui.faces.happy' ? { ...change, value: '(^_^)' } : change
    )
    expect(changedValues(edited, baseline)).toEqual([{ path: 'ui.faces.happy', value: '(^_^)' }])
    expect(changedValues(baseline, baseline)).toEqual([])
  })
})
