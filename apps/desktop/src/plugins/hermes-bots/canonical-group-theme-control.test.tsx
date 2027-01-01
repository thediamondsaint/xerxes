import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { defaultCanonicalGroupTheme } from './canonical-group-theme'
import { CanonicalGroupThemeControl } from './canonical-group-theme-control'

const members = [
  { member_id: 'agent-a', profile: 'programmer', handle: 'programmer', display_name: 'Programmer' },
  { member_id: 'agent-b', profile: 'reviewer', handle: 'reviewer', display_name: 'Reviewer' }
]

function StatefulThemeControl({ onChange }: { onChange: (theme: typeof defaultCanonicalGroupTheme) => void }) {
  const [appearance, setAppearance] = useState(defaultCanonicalGroupTheme)

  return <CanonicalGroupThemeControl appearance={appearance} members={members} onChange={next => { setAppearance(next); onChange(next) }} />
}

function chooseSelect(label: string, option: string) {
  const trigger = screen.getByRole('combobox', { name: label })

  fireEvent.keyDown(trigger, { key: 'Enter' })
  fireEvent.click(screen.getByRole('option', { name: option }))
}

afterEach(cleanup)

it('opens a room appearance panel and applies a dark background preset', () => {
  const changed = vi.fn()
  render(<CanonicalGroupThemeControl appearance={defaultCanonicalGroupTheme} members={members} onChange={changed} />)

  fireEvent.click(screen.getByRole('button', { name: 'Group appearance' }))
  const dialog = screen.getByRole('dialog', { name: 'Group appearance' })
  expect(dialog.getAttribute('data-slot')).toBe('dialog-content')
  const overlay = window.document.querySelector('[data-slot="dialog-overlay"]')
  expect(overlay?.className).toContain('backdrop-blur')
  expect(overlay?.className).toContain('bg-black/45')
  expect(dialog.querySelector('.dt-portal-scrollbar')).toBeTruthy()
  expect(screen.getAllByRole('combobox').every(control => control.getAttribute('data-slot') === 'select-trigger')).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: 'Ocean' }))

  expect(changed).toHaveBeenCalledWith({ ...defaultCanonicalGroupTheme, background: 'ocean' })
})

it('returns focus to the Theme trigger when Escape dismisses the dialog', async () => {
  render(<CanonicalGroupThemeControl appearance={defaultCanonicalGroupTheme} members={members} onChange={vi.fn()} />)
  const trigger = screen.getByRole('button', { name: 'Group appearance' })
  trigger.focus()
  fireEvent.click(trigger)
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Group appearance' }), { key: 'Escape' })

  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Group appearance' })).toBeNull())
  await waitFor(() => expect(window.document.activeElement).toBe(trigger))
})

it('supports a custom canvas color and per-agent color plus message format', () => {
  const changed = vi.fn()
  render(<StatefulThemeControl onChange={changed} />)
  fireEvent.click(screen.getByRole('button', { name: 'Group appearance' }))
  fireEvent.change(screen.getByLabelText('Custom background color'), { target: { value: '#123456' } })

  expect(changed).toHaveBeenLastCalledWith({
    ...defaultCanonicalGroupTheme, background: 'custom', customBackground: '#123456'
  })
  chooseSelect('Color for Programmer', 'Rose')
  expect(changed).toHaveBeenLastCalledWith({
    ...defaultCanonicalGroupTheme, background: 'custom', customBackground: '#123456', agentColors: { 'agent-a': 'rose' }
  })
  chooseSelect('Message style for Programmer', 'Tinted bubble')
  expect(changed).toHaveBeenLastCalledWith({
    ...defaultCanonicalGroupTheme, background: 'custom', customBackground: '#123456',
    agentColors: { 'agent-a': 'rose' }, agentStyles: { 'agent-a': 'bubble' }
  })
})
