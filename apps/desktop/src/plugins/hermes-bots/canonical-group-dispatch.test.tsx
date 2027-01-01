import type * as HermesSdk from '@hermes/plugin-sdk'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { answerGroupRequests, localGatewaySdkMock } from './canonical-group-contract-test-utils'
import { CANONICAL_GROUP_LOCALES } from './canonical-group-locales'
import { CanonicalGroupToolPanel } from './canonical-group-toolbar'
import { translateBotsIn } from './i18n-test-helper'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@hermes/plugin-sdk', async importOriginal =>
  localGatewaySdkMock(await importOriginal<typeof HermesSdk>(), request, () => translateBotsIn('en')))

const labels = CANONICAL_GROUP_LOCALES.en
const binding = { connectionId: 'local', profile: 'default', roomId: 'r1' }
const members = [{ handle: 'programmer', member_id: 'm1', profile: 'programmer' }]
const observation = { cost: null, member_id: 'm1', session_exists: true, subagents: [], supported: true, usage: null }

afterEach(() => { cleanup(); request.mockReset() })

function panel(props: { canDispatch: boolean; onDispatch: (memberId: string, goal: string) => void }) {
  answerGroupRequests(request, { local: method => ({ 'groups.member.observe': observation } as Record<string, unknown>)[method] })

  return render(<CanonicalGroupToolPanel active="subagents" binding={binding} canControlSubagents
    canDispatch={props.canDispatch} connectionId="local" labels={labels} members={members}
    onDispatch={props.onDispatch} statuses={new Map()} />)
}

it('dispatches the typed goal to the member and clears the box', async () => {
  const onDispatch = vi.fn()
  panel({ canDispatch: true, onDispatch })

  const goal = await screen.findByLabelText(`${labels.taskGoal} — programmer`)
  const dispatch = screen.getByLabelText(`${labels.dispatchTask} — programmer`)

  expect(screen.getByText(labels.dispatchHint)).toBeTruthy()
  expect(dispatch.hasAttribute('disabled')).toBe(true)

  fireEvent.change(goal, { target: { value: 'write the failing test first' } })
  expect(dispatch.hasAttribute('disabled')).toBe(false)
  fireEvent.click(dispatch)

  expect(onDispatch).toHaveBeenCalledWith('m1', 'write the failing test first')
  await waitFor(() => { expect((goal as HTMLInputElement).value).toBe('') })
})

it('offers no dispatch without the room’s send capability', async () => {
  panel({ canDispatch: false, onDispatch: vi.fn() })

  await screen.findByText(labels.noSubagents)
  expect(screen.queryByText(labels.dispatchHint)).toBeNull()
})
