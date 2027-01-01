import { describe, expect, it } from 'vitest'

import {
  canonicalGroupAccent,
  canonicalGroupThemeStorageKey,
  defaultCanonicalGroupTheme,
  normalizeCanonicalGroupTheme,
  readCanonicalGroupTheme,
  writeCanonicalGroupTheme
} from './canonical-group-theme'

const binding = { connectionId: 'local', profile: 'default', roomId: 'room-a' }
const memoryStorage = () => {
  const values = new Map<string, string>()

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) }
  }
}
const members = [
  { member_id: 'agent-b', profile: 'builder', handle: 'builder' },
  { member_id: 'agent-a', profile: 'reviewer', handle: 'reviewer' }
]

describe('canonical group chat appearance', () => {
  it('keeps appearance preferences isolated to the exact connection, profile and room', () => {
    const roomKey = canonicalGroupThemeStorageKey(binding)
    const otherRoomKey = canonicalGroupThemeStorageKey({ ...binding, roomId: 'room-b' })
    const otherProfileKey = canonicalGroupThemeStorageKey({ ...binding, profile: 'other' })

    expect(new Set([roomKey, otherRoomKey, otherProfileKey]).size).toBe(3)
  })

  it('round-trips the selected dark canvas, effect, agent colors and formats', () => {
    const storage = memoryStorage()
    const selected = {
      ...defaultCanonicalGroupTheme,
      background: 'custom' as const,
      customBackground: '#16304a',
      effect: 'grid' as const,
      agentColors: { 'agent-a': 'rose' as const },
      agentStyles: { 'agent-a': 'bubble' as const }
    }

    writeCanonicalGroupTheme(storage, binding, selected)

    expect(readCanonicalGroupTheme(storage, binding)).toEqual(selected)
  })

  it('sanitizes invalid persisted values instead of accepting arbitrary CSS or style names', () => {
    const value = normalizeCanonicalGroupTheme({
      background: 'custom', customBackground: 'url(https://tracking.invalid/image)', effect: 'url',
      agentColors: { 'agent-a': 'url(https://tracking.invalid/color)' },
      agentStyles: { 'agent-a': 'script' }
    })

    expect(value).toEqual({
      ...defaultCanonicalGroupTheme,
      background: 'custom',
      agentColors: {},
      agentStyles: {}
    })
  })

  it('assigns different stable colors to room members and honors a selected override', () => {
    const builder = canonicalGroupAccent('agent-b', members, {})
    const reviewer = canonicalGroupAccent('agent-a', members, {})

    expect(builder).not.toBe(reviewer)
    expect(canonicalGroupAccent('agent-b', members, {})).toBe(builder)
    expect(canonicalGroupAccent('agent-b', members, { 'agent-b': 'rose' })).toBe('#fb7185')
  })
})
