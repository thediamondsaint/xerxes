import type { CSSProperties } from 'react'

import type { CanonicalGroupBinding, CanonicalRoomMember } from './canonical-groups'

export const CANONICAL_GROUP_ACCENTS = {
  blue: '#60a5fa',
  teal: '#2dd4bf',
  violet: '#a78bfa',
  amber: '#fbbf24',
  rose: '#fb7185',
  lime: '#a3e635'
} as const

export type CanonicalGroupAccent = keyof typeof CANONICAL_GROUP_ACCENTS
export type CanonicalGroupBackground = 'midnight' | 'ocean' | 'ember' | 'forest' | 'custom'
export type CanonicalGroupEffect = 'none' | 'aurora' | 'grid'
export type CanonicalGroupAgentStyle = 'stripe' | 'bubble' | 'name'

export interface CanonicalGroupTheme {
  background: CanonicalGroupBackground
  customBackground: string
  effect: CanonicalGroupEffect
  agentColors: Record<string, CanonicalGroupAccent>
  agentStyles: Record<string, CanonicalGroupAgentStyle>
}

export const defaultCanonicalGroupTheme: CanonicalGroupTheme = {
  background: 'midnight',
  customBackground: '#101723',
  effect: 'aurora',
  agentColors: {},
  agentStyles: {}
}

const STORAGE_PREFIX = 'hermes-group-chat-appearance-v1:'
const backgroundOptions = new Set<CanonicalGroupBackground>(['midnight', 'ocean', 'ember', 'forest', 'custom'])
const effectOptions = new Set<CanonicalGroupEffect>(['none', 'aurora', 'grid'])
const agentStyleOptions = new Set<CanonicalGroupAgentStyle>(['stripe', 'bubble', 'name'])
const accentOptions = new Set<CanonicalGroupAccent>(Object.keys(CANONICAL_GROUP_ACCENTS) as CanonicalGroupAccent[])

export function canonicalGroupThemeStorageKey(binding: CanonicalGroupBinding): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(JSON.stringify([binding.connectionId, binding.profile, binding.roomId]))}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
}

export function normalizeCanonicalGroupTheme(value: unknown): CanonicalGroupTheme {
  if (!isRecord(value)) {return { ...defaultCanonicalGroupTheme, agentColors: {}, agentStyles: {} }}

  const colors = isRecord(value.agentColors) ? value.agentColors : {}
  const styles = isRecord(value.agentStyles) ? value.agentStyles : {}
  const agentColors = Object.fromEntries(Object.entries(colors).filter(([, color]) => accentOptions.has(color as CanonicalGroupAccent))) as Record<string, CanonicalGroupAccent>
  const normalizedStyles = Object.fromEntries(Object.entries(styles).filter(([, style]) => agentStyleOptions.has(style as CanonicalGroupAgentStyle))) as Record<string, CanonicalGroupAgentStyle>

  return {
    background: backgroundOptions.has(value.background as CanonicalGroupBackground)
      ? value.background as CanonicalGroupBackground
      : defaultCanonicalGroupTheme.background,
    customBackground: validHexColor(value.customBackground) ? value.customBackground.toLowerCase() : defaultCanonicalGroupTheme.customBackground,
    effect: effectOptions.has(value.effect as CanonicalGroupEffect) ? value.effect as CanonicalGroupEffect : defaultCanonicalGroupTheme.effect,
    agentColors,
    agentStyles: normalizedStyles
  }
}

export interface CanonicalGroupThemeStorage {
  getItem: (key: string) => null | string
  setItem: (key: string, value: string) => void
}

export function readCanonicalGroupTheme(storage: CanonicalGroupThemeStorage, binding: CanonicalGroupBinding): CanonicalGroupTheme {
  try {
    return normalizeCanonicalGroupTheme(JSON.parse(storage.getItem(canonicalGroupThemeStorageKey(binding)) ?? 'null'))
  } catch {
    return { ...defaultCanonicalGroupTheme, agentColors: {}, agentStyles: {} }
  }
}

export function writeCanonicalGroupTheme(storage: CanonicalGroupThemeStorage, binding: CanonicalGroupBinding, theme: CanonicalGroupTheme): void {
  try {
    storage.setItem(canonicalGroupThemeStorageKey(binding), JSON.stringify(normalizeCanonicalGroupTheme(theme)))
  } catch {
    // A full/blocked preference store should not break group chat.
  }
}

export function readBrowserCanonicalGroupTheme(binding: CanonicalGroupBinding): CanonicalGroupTheme {
  try {
    return typeof window === 'undefined'
      ? normalizeCanonicalGroupTheme(null)
      : readCanonicalGroupTheme(window.localStorage, binding)
  } catch {
    return normalizeCanonicalGroupTheme(null)
  }
}

export function writeBrowserCanonicalGroupTheme(binding: CanonicalGroupBinding, theme: CanonicalGroupTheme): void {
  try {
    if (typeof window !== 'undefined') {writeCanonicalGroupTheme(window.localStorage, binding, theme)}
  } catch {
    // A blocked browser preference store should not affect the room.
  }
}

export function canonicalGroupAccent(
  memberId: string,
  members: readonly CanonicalRoomMember[],
  overrides: Readonly<Record<string, CanonicalGroupAccent>>
): string {
  const selected = overrides[memberId]

  if (selected && accentOptions.has(selected)) {return CANONICAL_GROUP_ACCENTS[selected]}

  const ordered = [...new Set(members.map(member => member.member_id))].sort()
  const palette = Object.keys(CANONICAL_GROUP_ACCENTS) as CanonicalGroupAccent[]
  const index = ordered.indexOf(memberId)

  return CANONICAL_GROUP_ACCENTS[palette[(index < 0 ? 0 : index) % palette.length]]
}

export function canonicalGroupAgentStyle(memberId: string, styles: Readonly<Record<string, CanonicalGroupAgentStyle>>): CanonicalGroupAgentStyle {
  const value = styles[memberId]

  return value && agentStyleOptions.has(value) ? value : 'stripe'
}

const BACKGROUND_COLORS: Record<Exclude<CanonicalGroupBackground, 'custom'>, string> = {
  midnight: '#0b1020',
  ocean: '#071923',
  ember: '#1b1111',
  forest: '#0d1b17'
}

export function canonicalGroupBackgroundStyle(theme: CanonicalGroupTheme): CSSProperties {
  const color = theme.background === 'custom' ? theme.customBackground : BACKGROUND_COLORS[theme.background]
  const gradient = theme.effect === 'aurora'
    ? 'radial-gradient(ellipse at 12% 0%, rgba(91, 113, 255, .16), transparent 42%), radial-gradient(ellipse at 88% 15%, rgba(45, 212, 191, .09), transparent 38%)'
    : theme.effect === 'grid'
      ? 'linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)'
      : undefined

  return {
    backgroundColor: color,
    ...(gradient ? { backgroundImage: gradient } : {}),
    ...(theme.effect === 'grid' ? { backgroundSize: '32px 32px' } : {})
  }
}
