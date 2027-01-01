// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { host } = vi.hoisted(() => ({ host: { request: vi.fn(), requestProfile: vi.fn(), openWorkspace: vi.fn(), state: {} as Record<string, unknown> } }))
vi.mock('@hermes/plugin-sdk', () => ({
  ROUTES_AREA: 'routes',
  SIDEBAR_NAV_AREA: 'sidebar.nav',
  host
}))

import groupChatLab, { formatUsage, subagentControlParams } from '../../../plugin-examples/group-chat-lab/plugin.js'

describe('Group Chat Lab plugin contract', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    host.openWorkspace = vi.fn()
    host.requestProfile.mockImplementation((route: Record<string, unknown>, method: string, params: Record<string, unknown>) => host.request(method, { ...params, profile: route.profile }))
    host.state = {
      connectionId: { get: () => 'gateway-a' },
      gatewayProfile: { get: () => 'team' },
      focusedSessionProfile: { get: () => 'team' },
      profile: { get: () => 'team' }
    }
  })

  it('registers a native route and sidebar entry', () => {
    const contributions: Array<Record<string, unknown>> = []
    groupChatLab.register({ register: (value: Record<string, unknown>) => contributions.push(value) })

    expect(contributions.map(item => item.area)).toEqual(['routes', 'sidebar.nav'])
    expect(contributions[0]).toMatchObject({ id: 'group-chat-lab.page', data: { path: '/group-chats' } })
    expect(contributions[1]).toMatchObject({ id: 'group-chat-lab.nav', data: { path: '/group-chats', label: 'Group Chats' } })
  })

  it('routes room discovery through the gateway profile and room reads to the room owner', async () => {
    const room = { room_id: 'room-a', name: 'Planning room', profile: 'room-owner', members: [] }
    host.request.mockImplementation(async (method: string) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.list_all'] }}
      if (method === 'groups.list_all') {return { rooms: [room] }}
      return { room: { ...room, latest_seq: 0 }, events: [] }
    })
    const contributions: Array<Record<string, unknown>> = []
    groupChatLab.register({ register: (value: Record<string, unknown>) => contributions.push(value) })
    const route = contributions.find(item => item.area === 'routes') as { render: () => React.ReactNode }

    render(route.render())
    await screen.findByRole('button', { name: /Open chat/i })

    expect(host.requestProfile).toHaveBeenCalledWith(
      { connectionId: 'gateway-a', profile: 'team', targetProfile: 'team', mode: 'remote' },
      'groups.capabilities', { profile: 'team' }
    )
    await waitFor(() => expect(host.requestProfile).toHaveBeenCalledWith(
      { connectionId: 'gateway-a', profile: 'room-owner', targetProfile: 'room-owner', mode: 'remote' },
      'groups.state', { room_id: 'room-a', profile: 'room-owner' }
    ))
  })

  it('opens a selected room from the Group Chats page', async () => {
    const room = { room_id: 'room-a', name: 'Planning room', members: [] }
    host.request.mockImplementation(async (method: string) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.list_all'] }}
      if (method === 'groups.list_all') {return { rooms: [room] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 0 } }}
      return {}
    })
    const contributions: Array<Record<string, unknown>> = []
    groupChatLab.register({ register: (value: Record<string, unknown>) => contributions.push(value) })
    const route = contributions.find(item => item.area === 'routes') as { render: () => React.ReactNode }

    render(route.render())
    fireEvent.click(await screen.findByRole('button', { name: /Open chat/i }))

    expect(host.openWorkspace).toHaveBeenCalledWith('group-chat:gateway-a:team:room-a', expect.objectContaining({
      title: 'Planning room', render: expect.any(Function)
    }))
  })

  it('renders the full room workspace in-page when native workspace tabs are unavailable', async () => {
    host.openWorkspace = undefined as unknown as typeof host.openWorkspace
    const room = { room_id: 'room-a', name: 'Planning room', members: [] }
    host.request.mockImplementation(async (method: string) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.list_all'] }}
      if (method === 'groups.list_all') {return { rooms: [room] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 1 } }}
      if (method === 'groups.log') {return { events: [{ seq: 1, actor: { display_name: 'Saint' }, payload: { text: 'Room conversation loaded.' } }] }}
      return {}
    })
    const contributions: Array<Record<string, unknown>> = []
    groupChatLab.register({ register: (value: Record<string, unknown>) => contributions.push(value) })
    const route = contributions.find(item => item.area === 'routes') as { render: () => React.ReactNode }
    render(route.render())

    fireEvent.click(await screen.findByRole('button', { name: 'Open chat' }))

    expect((await screen.findByRole('log')).textContent).toContain('Room conversation loaded.')
    expect(screen.getByRole('textbox', { name: 'Message group' })).toBeTruthy()
  })

  it('explains when the active gateway does not support in-room subagent controls', async () => {
    const room = { room_id: 'room-a', name: 'Planning room', members: [] }
    host.request.mockImplementation(async (method: string) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.list_all'] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 0 } }}
      if (method === 'groups.log') {return { events: [] }}
      return {}
    })
    groupChatLab.openGroupChat({ connectionId: 'gateway-a', profile: 'team', roomId: room.room_id }, room)

    render(host.openWorkspace.mock.calls[0][1].render())

    const status = await screen.findByRole('status', { name: 'Gateway capabilities' })
    expect(status.textContent).toBe('This gateway does not advertise safe in-room subagent controls or usage.')
    expect(screen.queryByRole('tab', { name: 'Subagents' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Usage' })).toBeNull()
  })

  it('uses supported session APIs for local room member subagent controls when group-specific APIs are absent', async () => {
    const binding = { connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }
    const room = { room_id: 'room-a', name: 'Planning room', members: [
      { member_id: 'planner', profile: 'planner-profile', handle: 'planner', display_name: 'Planner', target: { kind: 'local' } },
      { member_id: 'remote-reviewer', profile: 'peer-profile', handle: 'reviewer', target: { kind: 'peer' } }
    ] }
    host.request.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.list_all'] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 0 }, driver_status: { working: false } }}
      if (method === 'groups.log') {return { events: [] }}
      if (method === 'session.list') {
        expect(params).toMatchObject({ profile: 'planner-profile', title: 'Group: room-a', include_hidden: true })
        return { sessions: [{ id: 'member-session', title: 'Group: room-a', source: 'bot_room' }] }
      }
      if (method === 'session.stats') {return { input_tokens: 120, output_tokens: 30, total_tokens: 150 }}
      if (method === 'subagent.list') {return { subagents: [
        { subagent_id: 'child-1', goal: 'Review test failure', status: 'running', accepting_steer: true }
      ] }}
      if (method === 'subagent.steer' || method === 'subagent.interrupt') {return { found: true, subagent_id: params.subagent_id }}
      return {}
    })

    groupChatLab.openGroupChat(binding, room)
    render(host.openWorkspace.mock.calls[0][1].render())
    fireEvent.click(await screen.findByRole('tab', { name: 'Subagents' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Direction for child-1' }), { target: { value: 'Check the focused failure' } })
    fireEvent.click(screen.getByRole('button', { name: 'Steer' }))
    await waitFor(() => expect(host.request.mock.calls.some(call => call[0] === 'subagent.steer')).toBe(true))
    expect(host.request.mock.calls.find(call => call[0] === 'subagent.steer')?.[1]).toMatchObject({
      profile: 'planner-profile', session_id: 'member-session', subagent_id: 'child-1', text: 'Check the focused failure'
    })
    const lookups = host.request.mock.calls.filter(call => call[0] === 'session.list')
    expect(lookups.length).toBeGreaterThan(0)
    expect(lookups.every(call => call[1]?.profile === 'planner-profile' && call[1]?.title === 'Group: room-a')).toBe(true)

    fireEvent.click(screen.getByRole('tab', { name: 'Usage' }))
    expect(await screen.findByText('Input 120 · Output 30 · Total 150')).toBeTruthy()
    expect(screen.getAllByText('Cost not reported')).toHaveLength(1)
    expect(screen.getByText('Remote usage unavailable from this gateway.')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Subagents' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm stop' }))
    await waitFor(() => expect(host.request.mock.calls.some(call => call[0] === 'subagent.interrupt')).toBe(true))
    expect(host.request.mock.calls.find(call => call[0] === 'subagent.interrupt')?.[1]).toMatchObject({
      profile: 'planner-profile', session_id: 'member-session', subagent_id: 'child-1'
    })
    expect(host.request.mock.calls.some(call => call[0] === 'session.list' && call[1]?.profile === 'peer-profile')).toBe(false)
  })

  it('keeps a subagent direction when the gateway rejects it', async () => {
    const room = { room_id: 'room-a', name: 'Planning room', members: [
      { member_id: 'planner', profile: 'team', target: { kind: 'local' } }
    ] }
    host.request.mockImplementation(async (method: string) => {
      if (method === 'groups.capabilities') {return { methods: [] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 0 } }}
      if (method === 'groups.log') {return { events: [] }}
      if (method === 'session.list') {return { sessions: [{ id: 'member-session', title: 'Group: room-a', source: 'bot_room' }] }}
      if (method === 'subagent.list') {return { subagents: [
        { subagent_id: 'child-1', goal: 'Review', status: 'running', accepting_steer: true }
      ] }}
      if (method === 'subagent.steer') {return { status: 'rejected', subagent_id: 'child-1' }}
      return {}
    })
    groupChatLab.openGroupChat({ connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }, room)
    render(host.openWorkspace.mock.calls[0][1].render())
    fireEvent.click(await screen.findByRole('tab', { name: 'Subagents' }))
    const direction = await screen.findByRole('textbox', { name: 'Direction for child-1' })
    fireEvent.change(direction, { target: { value: 'Keep the reproduction minimal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Steer' }))

    expect((await screen.findByRole('alert')).textContent).toContain('did not accept')
    expect((direction as HTMLInputElement).value).toBe('Keep the reproduction minimal')
  })

  it('does not inspect a session unless title and bot-room source match exactly', async () => {
    const binding = { connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }
    const room = { room_id: 'room-a', name: 'Planning room', members: [
      { member_id: 'planner', profile: 'team', target: { kind: 'local' } }
    ] }
    host.request.mockImplementation(async (method: string) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.list_all'] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 0 } }}
      if (method === 'groups.log') {return { events: [] }}
      if (method === 'session.list') {return { sessions: [{ id: 'wrong-session', title: 'Group: room-a', source: 'chat' }] }}
      return {}
    })

    groupChatLab.openGroupChat(binding, room)
    render(host.openWorkspace.mock.calls[0][1].render())
    fireEvent.click(await screen.findByRole('tab', { name: 'Subagents' }))

    expect(await screen.findByText('No verified group session found for this member.')).toBeTruthy()
    expect(host.request.mock.calls.some(call => call[0] === 'subagent.list')).toBe(false)
    expect(host.request.mock.calls.some(call => call[0] === 'session.stats')).toBe(false)
  })

  it('refuses room requests after the active gateway changes', async () => {
    const binding = { connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }
    groupChatLab.openGroupChat(binding, { room_id: 'room-a', name: 'Planning room', members: [] })
    host.state = {
      connectionId: { get: () => 'gateway-b' },
      gatewayProfile: { get: () => 'team' },
      focusedSessionProfile: { get: () => 'team' },
      profile: { get: () => 'team' }
    }

    render(host.openWorkspace.mock.calls[0][1].render())

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(host.request).not.toHaveBeenCalled()
  })

  it('refuses room requests when the active gateway identity is unavailable', async () => {
    groupChatLab.openGroupChat({ connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' },
      { room_id: 'room-a', name: 'Planning room', members: [] })
    host.state = {}

    render(host.openWorkspace.mock.calls[0][1].render())

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(host.request).not.toHaveBeenCalled()
  })

  it('opens a room in a native workspace tab instead of leaving the inspector', () => {
    host.openWorkspace.mockClear()
    const binding = { connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }
    const room = { room_id: 'room-a', name: 'Planning room', members: [] }

    groupChatLab.openGroupChat(binding, room)

    expect(host.openWorkspace).toHaveBeenCalledWith('group-chat:gateway-a:team:room-a', expect.objectContaining({
      title: 'Planning room',
      render: expect.any(Function)
    }))
  })

  it('renders a room transcript in the workspace and sends from that room composer', async () => {
    const binding = { connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }
    const room = { room_id: 'room-a', name: 'Planning room', members: [] }
    host.request.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.member.observe', 'groups.subagent.control'] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 1 }, driver_status: { working: false } }}
      if (method === 'groups.log') {return { events: [
        { seq: 1, kind: 'message.user', actor: { display_name: 'Saint' }, payload: { text: 'The room is alive.' } },
        { seq: 2, kind: 'discussion_event', payload: { task_id: 'internal-task', status: 'queued' } }
      ] }}
      if (method === 'groups.send') {return { accepted: true, client_event_id: params.event_id }}
      return {}
    })

    groupChatLab.openGroupChat(binding, room)
    render(host.openWorkspace.mock.calls[0][1].render())

    const log = await screen.findByRole('log')
    expect(log.textContent).toContain('The room is alive.')
    expect(log.textContent).not.toContain('internal-task')
    fireEvent.change(screen.getByRole('textbox', { name: 'Message group' }), { target: { value: 'Run the check' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(host.request.mock.calls.some(call => call[0] === 'groups.send')).toBe(true))
    expect(host.request.mock.calls.find(call => call[0] === 'groups.send')?.[1]).toMatchObject({
      profile: 'team', room_id: 'room-a', payload: { text: 'Run the check' }
    })
  })

  it('steers and confirms stop for one exact room member subagent only', async () => {
    const binding = { connectionId: 'gateway-a', profile: 'team', roomId: 'room-a' }
    const room = { room_id: 'room-a', name: 'Planning room', members: [
      { member_id: 'planner', profile: 'team', handle: 'planner', display_name: 'Planner' }
    ] }
    host.request.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'groups.capabilities') {return { methods: ['groups.member.observe', 'groups.subagent.control'] }}
      if (method === 'groups.state') {return { room: { ...room, latest_seq: 0 }, driver_status: { working: false } }}
      if (method === 'groups.log') {return { events: [] }}
      if (method === 'groups.member.observe') {
        return { member_id: 'planner', supported: true, session_exists: true,
          subagents: [{ subagent_id: 'child-1', goal: 'Review test failure', status: 'running', accepting_steer: true }] }
      }
      if (method === 'groups.subagent.control') {
        return params.action === 'stop' ? { found: true, subagent_id: params.subagent_id } : { status: 'queued', subagent_id: params.subagent_id }
      }
      return {}
    })

    groupChatLab.openGroupChat(binding, room)
    render(host.openWorkspace.mock.calls[0][1].render())
    fireEvent.click(await screen.findByRole('tab', { name: 'Subagents' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Direction for child-1' }), { target: { value: 'Check the focused failure' } })
    fireEvent.click(screen.getByRole('button', { name: 'Steer' }))
    await waitFor(() => expect(host.request.mock.calls.some(call => call[0] === 'groups.subagent.control' && call[1].action === 'steer')).toBe(true))
    expect(host.request.mock.calls.find(call => call[0] === 'groups.subagent.control' && call[1].action === 'steer')?.[1]).toMatchObject({
      profile: 'team', room_id: 'room-a', member_id: 'planner', subagent_id: 'child-1', text: 'Check the focused failure'
    })

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm stop' }))
    await waitFor(() => expect(host.request.mock.calls.some(call => call[0] === 'groups.subagent.control' && call[1].action === 'stop')).toBe(true))
    expect(host.request.mock.calls.find(call => call[0] === 'groups.subagent.control' && call[1].action === 'stop')?.[1]).toMatchObject({
      profile: 'team', room_id: 'room-a', member_id: 'planner', subagent_id: 'child-1'
    })
  })

  it('keeps missing token and cost data explicitly unknown', () => {
    expect(formatUsage({}, {})).toEqual({ inputTokens: null, outputTokens: null, totalTokens: null, cost: { kind: 'unknown', usd: null } })
  })

  it('prefers provider-reported cost and marks estimates separately', () => {
    expect(formatUsage({ input_tokens: 120, output_tokens: 30 }, { actual_cost_usd: 0.012, estimated_cost_usd: 0.02 }).cost)
      .toEqual({ kind: 'actual', usd: 0.012 })
    expect(formatUsage({ prompt_tokens: 120, completion_tokens: 30 }, { estimated_cost_usd: 0.02 }).cost)
      .toEqual({ kind: 'estimated', usd: 0.02 })
  })

  it('binds steering and stopping to an exact room member and child', () => {
    expect(subagentControlParams('room-a', 'member-a', 'child-a', 'steer', 'Focus on tests')).toEqual({
      room_id: 'room-a', member_id: 'member-a', subagent_id: 'child-a', action: 'steer', text: 'Focus on tests'
    })
    expect(subagentControlParams('room-a', 'member-a', 'child-a', 'stop')).toEqual({
      room_id: 'room-a', member_id: 'member-a', subagent_id: 'child-a', action: 'stop'
    })
    expect(() => subagentControlParams('room-a', 'member-a', 'child-a', 'steer', '  ')).toThrow(/direction/i)
  })
})
