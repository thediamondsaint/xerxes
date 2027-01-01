import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@hermes/plugin-sdk'
import { useId, useState } from 'react'

import {
  CANONICAL_GROUP_ACCENTS,
  type CanonicalGroupAccent,
  type CanonicalGroupAgentStyle,
  type CanonicalGroupBackground,
  canonicalGroupBackgroundStyle,
  type CanonicalGroupEffect,
  type CanonicalGroupTheme,
  defaultCanonicalGroupTheme
} from './canonical-group-theme'
import type { CanonicalRoomMember } from './canonical-groups'

const BACKGROUNDS: Array<{ id: CanonicalGroupBackground; label: string; color: string }> = [
  { id: 'midnight', label: 'Midnight', color: '#0b1020' },
  { id: 'ocean', label: 'Ocean', color: '#071923' },
  { id: 'ember', label: 'Ember', color: '#1b1111' },
  { id: 'forest', label: 'Forest', color: '#0d1b17' }
]
const EFFECTS: Array<{ id: CanonicalGroupEffect; label: string }> = [
  { id: 'aurora', label: 'Aurora glow' },
  { id: 'grid', label: 'Subtle grid' },
  { id: 'none', label: 'None' }
]
const STYLES: Array<{ id: CanonicalGroupAgentStyle; label: string }> = [
  { id: 'stripe', label: 'Accent stripe' },
  { id: 'bubble', label: 'Tinted bubble' },
  { id: 'name', label: 'Name color only' }
]

export function CanonicalGroupThemeControl({ appearance, members, onChange }: {
  appearance: CanonicalGroupTheme
  members: readonly CanonicalRoomMember[]
  onChange: (next: CanonicalGroupTheme) => void
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()

  const update = (patch: Partial<CanonicalGroupTheme>) => onChange({ ...appearance, ...patch })

  const setAgentColor = (memberId: string, color: string) => {
    const agentColors = { ...appearance.agentColors }

    if (color === 'auto') {delete agentColors[memberId]} else {agentColors[memberId] = color as CanonicalGroupAccent}
    update({ agentColors })
  }

  const setAgentStyle = (memberId: string, style: string) => {
    const agentStyles = { ...appearance.agentStyles }

    if (style === 'default') {delete agentStyles[memberId]} else {agentStyles[memberId] = style as CanonicalGroupAgentStyle}
    update({ agentStyles })
  }

  return <Dialog onOpenChange={setOpen} open={open}>
    <DialogTrigger asChild>
      <Button aria-label="Group appearance" className="inline-flex min-h-9 shrink-0 items-center gap-1.5 border border-(--ui-stroke-tertiary) px-2.5 text-xs font-medium text-(--ui-text-secondary) transition-colors hover:bg-(--chrome-action-hover) hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--accent)" size="sm" variant="outline">
        <span aria-hidden="true" className="size-2.5 rounded-full ring-1 ring-white/30" style={canonicalGroupBackgroundStyle(appearance)} />
        Theme
      </Button>
    </DialogTrigger>
    <DialogContent bodyClassName="dt-portal-scrollbar gap-4" className="max-w-lg" id={panelId} overlayClassName="bg-black/45">
      <DialogHeader className="pr-8 text-left">
        <DialogTitle>Group appearance</DialogTitle>
        <DialogDescription>Customize this room without changing other chats.</DialogDescription>
      </DialogHeader>

      <fieldset className="grid gap-2">
        <legend className="text-xs font-semibold text-(--ui-text-secondary)">Chat background</legend>
        <div className="grid grid-cols-4 gap-2">
          {BACKGROUNDS.map(option => <button aria-checked={appearance.background === option.id} className="grid min-w-0 gap-1 rounded-lg border border-(--ui-stroke-tertiary) p-1.5 text-left text-[0.6875rem] text-(--ui-text-secondary) aria-checked:border-(--accent) aria-checked:text-foreground" key={option.id} onClick={() => update({ background: option.id })} role="radio" type="button">
            <span aria-hidden="true" className="h-7 w-full rounded-md border border-white/10" style={{ backgroundColor: option.color }} />
            <span className="truncate">{option.label}</span>
          </button>)}
        </div>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-(--ui-stroke-tertiary) px-2.5 py-2 text-xs text-(--ui-text-secondary)">
          Custom background color
          <input aria-label="Custom background color" className="h-7 w-10 cursor-pointer rounded border-0 bg-transparent p-0" onChange={event => update({ background: 'custom', customBackground: event.target.value })} type="color" value={appearance.customBackground} />
        </label>
      </fieldset>

      <label className="grid gap-1.5 text-xs font-semibold text-(--ui-text-secondary)">
        Background effect
        <Select onValueChange={value => update({ effect: value as CanonicalGroupEffect })} value={appearance.effect}>
          <SelectTrigger aria-label="Background effect" className="w-full font-normal">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EFFECTS.map(effect => <SelectItem key={effect.id} value={effect.id}>{effect.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </label>

      <fieldset className="grid gap-2">
        <legend className="text-xs font-semibold text-(--ui-text-secondary)">Agent colors and message styles</legend>
        <div className="dt-portal-scrollbar max-h-[min(18rem,40dvh)] space-y-2 overflow-y-auto overscroll-contain pr-1" data-testid="group-appearance-list">
          {members.map(member => {
            const memberId = member.member_id
            const name = member.display_name || member.handle || member.member_id

            return <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-lg border border-(--ui-stroke-tertiary) p-2" key={memberId}>
              <span className="truncate text-xs font-medium" title={name}>{name}</span>
              <Select onValueChange={value => setAgentColor(memberId, value)} value={appearance.agentColors[memberId] ?? 'auto'}>
                <SelectTrigger aria-label={`Color for ${name}`} className="max-w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto</SelectItem>
                  {Object.keys(CANONICAL_GROUP_ACCENTS).map(id => <SelectItem key={id} value={id}>{id[0].toUpperCase() + id.slice(1)}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="col-span-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-[0.6875rem] text-(--ui-text-tertiary)">
                Message style
                <Select onValueChange={value => setAgentStyle(memberId, value)} value={appearance.agentStyles[memberId] ?? 'stripe'}>
                  <SelectTrigger aria-label={`Message style for ${name}`} className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STYLES.map(style => <SelectItem key={style.id} value={style.id}>{style.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>
            </div>
          })}
          {members.length === 0 && <p className="text-xs text-(--ui-text-tertiary)">Add agents to customize their message appearance.</p>}
        </div>
      </fieldset>

      <footer className="flex justify-end border-t border-(--ui-stroke-tertiary) pt-3">
        <button className="rounded-md px-2.5 py-1.5 text-xs text-(--ui-text-secondary) hover:bg-(--chrome-action-hover) hover:text-foreground" onClick={() => onChange({ ...defaultCanonicalGroupTheme, agentColors: {}, agentStyles: {} })} type="button">Reset room appearance</button>
      </footer>
    </DialogContent>
  </Dialog>
}
