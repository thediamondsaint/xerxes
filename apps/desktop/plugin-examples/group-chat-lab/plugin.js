import { ROUTES_AREA, SIDEBAR_NAV_AREA, host } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'group-chat-lab'
const PATH = '/group-chats'
const panel = { border: '1px solid var(--ui-stroke-secondary)', borderRadius: 10, minWidth: 0 }
const button = { border: '1px solid var(--ui-stroke-secondary)', borderRadius: 7, padding: '7px 10px', background: 'transparent', color: 'var(--ui-text-primary)', cursor: 'pointer' }
const selectedButton = { ...button, border: '1px solid var(--ui-accent)' }
const muted = { color: 'var(--ui-text-secondary)' }
const array = value => Array.isArray(value) ? value : []
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const count = (usage, primary, alternate) => finite(usage?.[primary] ?? (alternate ? usage?.[alternate] : undefined))
const activeStatus = value => ['queued', 'running', 'started', 'working'].includes(String(value ?? '').toLowerCase())

export function formatUsage(usage = {}, cost = {}) {
  const inputTokens = count(usage, 'input_tokens', 'prompt_tokens')
  const outputTokens = count(usage, 'output_tokens', 'completion_tokens')
  const totalTokens = count(usage, 'total_tokens') ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null)
  const hasTokenData = inputTokens !== null || outputTokens !== null || totalTokens !== null
  const actual = finite(cost?.actual_cost_usd)
  const estimate = hasTokenData ? finite(cost?.estimated_cost_usd) : null
  const amount = actual ?? estimate
  return {
    inputTokens, outputTokens, totalTokens,
    cost: amount === null ? { kind: 'unknown', usd: null } : { kind: actual === null ? 'estimated' : 'actual', usd: amount }
  }
}

export function subagentControlParams(roomId, memberId, subagentId, action, text) {
  if (![roomId, memberId, subagentId].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('A room, seated member, and exact subagent ID are required')
  }
  if (action !== 'steer' && action !== 'stop') {throw new Error('Unsupported subagent action')}
  if (action === 'steer' && (typeof text !== 'string' || !text.trim())) {
    throw new Error('A non-empty direction is required to steer a subagent')
  }
  if (action === 'stop' && text !== undefined) {throw new Error('Stop does not accept direction text')}
  return { room_id: roomId, member_id: memberId, subagent_id: subagentId, action,
    ...(action === 'steer' ? { text: text.trim() } : {}) }
}

async function listRooms(methods, scope) {
  const method = methods.includes('groups.list_all') ? 'groups.list_all' : 'groups.list'
  const rooms = []
  let offset = 0
  for (let pageNumber = 0; pageNumber < 100; pageNumber++) {
    const page = await scopeRequest(scope, method, { limit: 100, offset })
    rooms.push(...array(page?.rooms))
    if (page?.next_offset == null) {break}
    if (!Number.isSafeInteger(page.next_offset) || page.next_offset <= offset) {throw new Error('Invalid room cursor')}
    offset = page.next_offset
  }
  return rooms
}

function Metric({ label, value }) {
  return jsxs('div', { style: { ...panel, padding: '10px 12px' }, children: [
    jsx('div', { style: { ...muted, fontSize: 12 }, children: label }),
    jsx('strong', { style: { display: 'block', marginTop: 3 }, children: value })
  ] })
}

const displayCount = value => value === null ? 'Not reported' : Math.round(value).toLocaleString()
function displayCost(cost) {
  if (cost.kind === 'unknown') {return 'Cost not reported'}
  const amount = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 6 }).format(cost.usd)
  return `${cost.kind === 'actual' ? 'Provider-reported' : 'Estimated'} · ${amount}`
}

const atomValue = value => typeof value?.get === 'function' ? value.get() : undefined
function bindingIsFocused(binding) {
  return atomValue(host.state?.connectionId) === binding.connectionId
}

function captureScope() {
  const state = host.state
  const connectionId = atomValue(state?.connectionId)
  const profile = atomValue(state?.gatewayProfile)
  return typeof connectionId === 'string' && connectionId && typeof profile === 'string' && profile
    ? { connectionId, profile }
    : null
}

function profileRoute(scope) {
  return {
    connectionId: scope.connectionId,
    profile: scope.profile,
    targetProfile: scope.profile,
    mode: scope.connectionId === 'local' ? 'local' : 'remote'
  }
}

async function scopeRequest(scope, method, params = {}) {
  if (!bindingIsFocused(scope)) {throw new Error('This group belongs to another active gateway. Reopen it from that connection.')}
  if (typeof host.requestProfile !== 'function') {throw new Error('This Desktop build cannot route a group request to its owning profile.')}
  return host.requestProfile(profileRoute(scope), method, { ...params, profile: scope.profile })
}

async function roomRequest(binding, method, params = {}) {
  return scopeRequest(binding, method, params)
}

function isLocalMember(member) {
  const target = member?.target
  return target == null || (typeof target === 'object' && target.kind === 'local')
}

function memberScope(binding, member) {
  return { ...binding, profile: typeof member?.profile === 'string' && member.profile ? member.profile : binding.profile }
}

async function observeLocalMember(binding, roomId, member) {
  if (!isLocalMember(member)) {
    return { member_id: member.member_id, supported: false, remote: true, session_exists: false,
      subagents_available: false, usage_available: false, subagents: [] }
  }
  const scope = memberScope(binding, member)
  const title = `Group: ${roomId}`
  const lookup = await scopeRequest(scope, 'session.list', { title, include_hidden: true })
  const rows = array(lookup?.sessions)
  const row = rows.length === 1 ? rows[0] : null
  const sessionId = row?.resolved_id || row?.id
  if (!row || row.title !== title || row.source !== 'bot_room' || typeof sessionId !== 'string' || !sessionId) {
    return { member_id: member.member_id, supported: false, session_exists: false,
      subagents_available: false, usage_available: false, subagents: [] }
  }
  const [usageResult, agentsResult] = await Promise.allSettled([
    scopeRequest(scope, 'session.stats', { session_id: sessionId }),
    scopeRequest(scope, 'subagent.list', { session_id: sessionId })
  ])
  return {
    member_id: member.member_id,
    supported: true,
    session_exists: true,
    session_id: sessionId,
    usage: usageResult.status === 'fulfilled' ? usageResult.value : null,
    usage_available: usageResult.status === 'fulfilled',
    cost: null,
    subagents: agentsResult.status === 'fulfilled' ? array(agentsResult.value?.subagents) : [],
    subagents_available: agentsResult.status === 'fulfilled'
  }
}

export function openGroupChat(binding, room) {
  if (typeof host.openWorkspace !== 'function') {return false}
  const ownerBinding = { ...binding, profile: room.profile || binding.profile }
  const id = `group-chat:${ownerBinding.connectionId}:${ownerBinding.profile}:${room.room_id}`
  host.openWorkspace(id, {
    title: room.name || room.room_id,
    render: () => jsx(GroupRoomWorkspace, { binding: ownerBinding, room })
  })
  return true
}

function GroupRoomWorkspace({ binding, room, onBack }) {
  const [methods, setMethods] = useState([])
  const [capabilitiesLoaded, setCapabilitiesLoaded] = useState(false)
  const [roomState, setRoomState] = useState(null)
  const [events, setEvents] = useState([])
  const [view, setView] = useState('chat')
  const [observations, setObservations] = useState({})
  const [drafts, setDrafts] = useState({})
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState('')
  const [confirmStop, setConfirmStop] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const members = array(roomState?.room?.members)
  const hasGroupObservation = methods.includes('groups.member.observe')
  const hasGroupControl = methods.includes('groups.subagent.control')
  const hasLocalMember = members.some(isLocalMember)
  const canObserve = hasGroupObservation || hasLocalMember
  const canControl = hasGroupControl || hasLocalMember

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    const refresh = async () => {
      if (inFlight) {return}
      inFlight = true
      try {
        const [caps, snapshot] = await Promise.all([
          roomRequest(binding, 'groups.capabilities'),
          roomRequest(binding, 'groups.state', { room_id: room.room_id })
        ])
        const latest = Number(snapshot?.room?.latest_seq) || 0
        const page = await roomRequest(binding, 'groups.log', {
          room_id: room.room_id, since_seq: Math.max(0, latest - 100), limit: 100
        })
        if (!cancelled) {
          setMethods(array(caps?.methods))
          setCapabilitiesLoaded(true)
          setRoomState(snapshot)
          setEvents(array(page?.events))
          setError('')
        }
      } catch (cause) {
        if (!cancelled) {setError(cause instanceof Error ? cause.message : 'Could not read this group chat.')}
      } finally { inFlight = false }
    }
    void refresh()
    const timer = setInterval(() => { void refresh() }, 2500)
    const stopListening = typeof host.onEvent === 'function' ? host.onEvent('groups.changed', event => {
      const roomIds = event?.payload?.room_ids
      if (!Array.isArray(roomIds) || roomIds.includes(room.room_id)) {void refresh()}
    }) : undefined
    return () => { cancelled = true; clearInterval(timer); stopListening?.() }
  }, [binding.connectionId, binding.profile, room.room_id, refreshVersion])

  useEffect(() => {
    let cancelled = false
    setObservations({})
    if (!canObserve || !['subagents', 'usage'].includes(view)) {return () => { cancelled = true }}
    Promise.all(members.map(async member => {
      try {
        if (!isLocalMember(member)) {
          return [member.member_id, { member_id: member.member_id, supported: false, remote: true,
            session_exists: false, subagents_available: false, usage_available: false, subagents: [] }]
        }
        if (hasGroupObservation) {
          return [member.member_id, await roomRequest(binding, 'groups.member.observe', {
            room_id: room.room_id, member_id: member.member_id
          })]
        }
        return [member.member_id, await observeLocalMember(binding, room.room_id, member)]
      } catch {
        return [member.member_id, { member_id: member.member_id, failed: true, supported: false,
          session_exists: false, subagents_available: false, usage_available: false, subagents: [] }]
      }
    })).then(rows => { if (!cancelled) {setObservations(Object.fromEntries(rows))} })
    return () => { cancelled = true }
  }, [binding.connectionId, binding.profile, canObserve, hasGroupObservation,
    members.map(member => `${member.member_id}:${member.profile || ''}:${member.target?.kind || ''}`).join('|'),
    room.room_id, view, refreshVersion])

  const send = async event => {
    event.preventDefault()
    const text = draft.trim()
    if (!text || sending) {return}
    setSending(true)
    setError('')
    const eventId = crypto.randomUUID()
    try {
      const receipt = await roomRequest(binding, 'groups.send', {
        room_id: room.room_id, event_id: eventId, payload: { text, thread_id: eventId }
      })
      if (receipt?.accepted !== true || receipt?.client_event_id !== eventId) {
        throw new Error('The gateway did not confirm this room message. Keep the text and retry explicitly.')
      }
      setDraft('')
      setRefreshVersion(value => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The room message was not confirmed.')
    } finally {setSending(false)}
  }

  const control = async (member, child, action) => {
    const key = `${member.member_id}:${child.subagent_id}`
    const text = drafts[key]?.trim()
    if (!canControl || pending || (action === 'steer' && !text)) {return}
    setPending(key)
    setError('')
    try {
      let result
      if (hasGroupControl) {
        result = await roomRequest(binding, 'groups.subagent.control', {
          room_id: room.room_id, member_id: member.member_id, subagent_id: child.subagent_id, action,
          ...(action === 'steer' ? { text } : {})
        })
      } else {
        const sessionId = observations[member.member_id]?.session_id
        if (!isLocalMember(member) || typeof sessionId !== 'string' || !sessionId) {
          throw new Error('This local room member has no verified live session for subagent control.')
        }
        result = await scopeRequest(memberScope(binding, member), action === 'steer' ? 'subagent.steer' : 'subagent.interrupt', {
          session_id: sessionId, subagent_id: child.subagent_id,
          ...(action === 'steer' ? { text } : {})
        })
      }
      if (action === 'steer' && result?.status !== 'queued') {
        throw new Error('The gateway did not accept this direction. The text is still here; retry or edit it.')
      }
      if (action === 'stop' && result?.found !== true) {
        throw new Error('The gateway did not confirm stopping this subagent. Refresh before retrying.')
      }
      if (action === 'steer') {setDrafts(current => ({ ...current, [key]: '' }))}
      setConfirmStop('')
      setRefreshVersion(value => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Subagent action was not confirmed. Refresh before retrying.')
    } finally {setPending('')}
  }

  const tabs = canObserve ? ['chat', 'agents', 'subagents', 'usage'] : ['chat', 'agents']
  const driver = roomState?.driver_status
  const memberName = member => member.display_name || member.handle || member.member_id
  const messageText = event => {
    const payload = event?.payload
    return [payload?.text, payload?.content, payload?.message].find(value => typeof value === 'string') || ''
  }
  const visibleEvents = events.filter(item => messageText(item).trim())

  return jsxs('main', { 'aria-label': `Group chat ${room.name || room.room_id}`, style: { height: '100%', minHeight: 0, display: 'grid', gridTemplateRows: 'auto auto minmax(0, 1fr) auto', color: 'var(--ui-text-primary)' }, children: [
    jsxs('header', { style: { boxSizing: 'border-box', height: 'auto', minHeight: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--ui-stroke-secondary)' }, children: [
      onBack ? jsx('button', { type: 'button', style: button, onClick: onBack, children: 'Back to groups' }) : null,
      jsxs('div', { style: { minWidth: 0, flex: 1 }, children: [
        jsx('h1', { style: { margin: 0, fontSize: 16 }, children: room.name || room.room_id }),
        jsx('div', { style: { ...muted, fontSize: 11 }, children: `${members.length} members · ${driver?.working ? 'Working' : 'Idle'}` }),
        capabilitiesLoaded && !canObserve ? jsx('div', {
          role: 'status', 'aria-label': 'Gateway capabilities',
          style: { ...muted, fontSize: 11, marginTop: 3 },
          children: 'This gateway does not advertise safe in-room subagent controls or usage.'
        }) : null
      ] }),
      jsx('button', { type: 'button', style: button, onClick: () => setRefreshVersion(value => value + 1), children: 'Refresh' })
    ] }),
    jsx('nav', { 'aria-label': 'Group chat options', role: 'tablist', style: { display: 'flex', gap: 4, padding: '0 12px', borderBottom: '1px solid var(--ui-stroke-secondary)' }, children: tabs.map(tab => jsx('button', {
      type: 'button', role: 'tab', 'aria-selected': view === tab, onClick: () => setView(tab),
      style: { ...(view === tab ? selectedButton : button), borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
      children: tab[0].toUpperCase() + tab.slice(1)
    }, tab)) }),
    jsxs('div', { style: { minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(180px, 230px)' }, children: [
      jsxs('section', { style: { minWidth: 0, minHeight: 0, display: 'grid', gridTemplateRows: error ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)' }, children: [
        error ? jsx('p', { role: 'alert', style: { ...panel, margin: 10, padding: 10 }, children: error }) : null,
        view === 'chat' ? jsx('div', { role: 'log', 'aria-label': 'Group conversation', style: { overflowY: 'auto', padding: 14 }, children: visibleEvents.length ? visibleEvents.map((item, index) => jsxs('article', { style: { ...panel, padding: '9px 11px', marginBottom: 8 }, children: [
          jsxs('div', { style: { ...muted, fontSize: 11, marginBottom: 4 }, children: [item.actor?.display_name || item.actor?.id || item.kind || 'Message', ` · #${item.seq ?? index + 1}`] }),
          jsx('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }, children: messageText(item) })
        ] }, item.event_id || `${item.seq}:${index}`)) : jsx('p', { role: 'status', style: muted, children: 'No readable messages in this room yet.' }) }) : null,
        view === 'agents' ? jsxs('section', { 'aria-label': 'Agents', style: { overflowY: 'auto', padding: 14 }, children: [
          jsx('h2', { style: { marginTop: 0, fontSize: 14 }, children: 'Agents in this room' }),
          members.length ? members.map(member => jsxs('div', { style: { ...panel, display: 'flex', justifyContent: 'space-between', padding: 10, marginBottom: 7 }, children: [
            jsxs('span', { children: [jsx('strong', { children: memberName(member) }), jsx('small', { style: { ...muted, display: 'block' }, children: `@${member.handle || member.member_id} · ${member.profile || 'unknown profile'}` })] }),
            jsx('span', { style: muted, children: driver?.member_activity?.find(row => row.member_id === member.member_id)?.status || 'seated' })
          ] }, member.member_id)) : jsx('p', { style: muted, children: 'No members in this room.' })
        ] }) : null,
        view === 'subagents' ? jsxs('section', { 'aria-label': 'Subagents', style: { overflowY: 'auto', padding: 14 }, children: [
          jsx('h2', { style: { marginTop: 0, fontSize: 14 }, children: 'Subagent controls' }),
          members.map(member => {
            const observation = observations[member.member_id]
            const children = array(observation?.subagents)
            return jsxs('article', { style: { ...panel, padding: 11, marginBottom: 8 }, children: [
              jsx('strong', { children: memberName(member) }),
              observation?.remote ? jsx('p', { style: muted, children: 'Remote member — controls stay with that member’s gateway.' }) : null,
              observation?.failed ? jsx('p', { style: muted, children: 'Member data unavailable; refresh or check the gateway.' }) : null,
              observation && !observation.failed && !observation.remote && !observation.session_exists
                ? jsx('p', { style: muted, children: 'No verified group session found for this member.' }) : null,
              observation?.session_exists && !observation.subagents_available
                ? jsx('p', { style: muted, children: 'Subagent list unavailable for this member session.' }) : null,
              observation?.subagents_available && !children.length
                ? jsx('p', { style: muted, children: 'No active subagents.' }) : null,
              children.map(child => {
                const key = `${member.member_id}:${child.subagent_id}`
                const busy = pending === key
                const confirming = confirmStop === key
                const active = activeStatus(child.status)
                return jsxs('section', { style: { borderTop: '1px solid var(--ui-stroke-secondary)', marginTop: 8, paddingTop: 8 }, children: [
                  jsx('strong', { children: child.goal || child.subagent_id }),
                  jsx('div', { style: { ...muted, fontSize: 11 }, children: `${child.subagent_id} · ${child.status || 'unknown'}${child.model ? ` · ${child.model}` : ''}` }),
                  canControl && child.accepting_steer ? jsxs('div', { style: { display: 'flex', gap: 7, marginTop: 7 }, children: [
                    jsx('input', { 'aria-label': `Direction for ${child.subagent_id}`, value: drafts[key] ?? '', disabled: !!pending, onChange: event => setDrafts(current => ({ ...current, [key]: event.target.value })), placeholder: 'Give direction', style: { ...button, minWidth: 0, flex: 1 } }),
                    jsx('button', { type: 'button', style: button, disabled: !!pending || !(drafts[key] ?? '').trim(), onClick: () => void control(member, child, 'steer'), children: busy ? 'Sending…' : 'Steer' })
                  ] }) : null,
                  canControl && active ? jsx('button', { type: 'button', style: confirming ? selectedButton : button, disabled: !!pending, onClick: () => confirming ? void control(member, child, 'stop') : setConfirmStop(key), children: busy ? 'Stopping…' : confirming ? 'Confirm stop' : 'Stop' }) : null
                ] }, key)
              })
            ] }, member.member_id)
          }),
          !canControl ? jsx('p', { role: 'status', style: muted, children: 'This gateway does not advertise safe subagent controls.' }) : null
        ] }) : null,
        view === 'usage' ? jsxs('section', { 'aria-label': 'Usage', style: { overflowY: 'auto', padding: 14 }, children: [
          jsx('h2', { style: { marginTop: 0, fontSize: 14 }, children: 'Usage reported by the gateway' }),
          members.map(member => {
            const observation = observations[member.member_id]
            const usage = formatUsage(observation?.usage, observation?.cost)
            return jsxs('article', { style: { ...panel, padding: 11, marginBottom: 8 }, children: [
              jsx('strong', { children: memberName(member) }),
              jsx('div', { style: { ...muted, fontSize: 12, marginTop: 5 }, children: `Input ${displayCount(usage.inputTokens)} · Output ${displayCount(usage.outputTokens)} · Total ${displayCount(usage.totalTokens)}` }),
              jsx('div', { style: { fontSize: 12, marginTop: 4 }, children: observation?.remote
                ? 'Remote usage unavailable from this gateway.'
                : observation?.usage_available === false ? 'Usage unavailable from this gateway.' : displayCost(usage.cost) })
            ] }, member.member_id)
          })
        ] }) : null
      ] }),
      jsxs('aside', { 'aria-label': 'Agents', style: { ...panel, borderTop: 0, borderRight: 0, borderBottom: 0, borderRadius: 0, overflowY: 'auto', padding: 12 }, children: [
        jsxs('header', { style: { display: 'flex', justifyContent: 'space-between', marginBottom: 8 }, children: [jsx('strong', { children: 'NICKLIST' }), jsx('span', { style: muted, children: members.length })] }),
        members.map(member => jsxs('div', { style: { padding: '8px 4px', borderTop: '1px solid var(--ui-stroke-secondary)' }, children: [jsx('strong', { children: memberName(member) }), jsx('small', { style: { ...muted, display: 'block' }, children: `@${member.handle || member.member_id}` })] }, member.member_id))
      ] })
    ] }),
    view === 'chat' ? jsxs('form', { onSubmit: send, style: { display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--ui-stroke-secondary)' }, children: [
      jsx('textarea', { 'aria-label': 'Message group', value: draft, disabled: sending, onChange: event => setDraft(event.target.value), rows: 2, placeholder: 'Message this group…', style: { ...button, flex: 1, resize: 'vertical', textAlign: 'left' } }),
      jsx('button', { type: 'submit', disabled: sending || !draft.trim(), style: button, children: sending ? 'Sending…' : 'Send' })
    ] }) : jsx('div', { style: { padding: 6 }, children: '' })
  ] })
}

function GroupChatLab() {
  const [scope] = useState(captureScope)
  const [fallbackRoom, setFallbackRoom] = useState(null)
  const [capabilities, setCapabilities] = useState(null)
  const [rooms, setRooms] = useState([])
  const [roomId, setRoomId] = useState('')
  const [roomState, setRoomState] = useState(null)
  const [observations, setObservations] = useState({})
  const [view, setView] = useState('agents')
  const [drafts, setDrafts] = useState({})
  const [pending, setPending] = useState('')
  const [confirmStop, setConfirmStop] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    if (!scope) {
      setError('No focused gateway/profile is available. Open the normal Hermes chat first, then reopen Group Chats.')
      setLoading(false)
      return () => { cancelled = true }
    }
    scopeRequest(scope, 'groups.capabilities').then(async caps => {
      const rows = await listRooms(array(caps?.methods), scope)
      if (!cancelled) {
        setCapabilities(caps)
        setRooms(rows)
        setRoomId(current => rows.some(room => room.room_id === current) ? current : rows[0]?.room_id ?? '')
      }
    }).catch(() => {
      if (!cancelled) {setError('Could not read Group Chat capabilities. Check the active gateway connection.')}
    }).finally(() => { if (!cancelled) {setLoading(false)} })
    return () => { cancelled = true }
  }, [revision])

  useEffect(() => {
    let cancelled = false
    setRoomState(null)
    setObservations({})
    if (!roomId) {return () => { cancelled = true }}
    const room = rooms.find(item => item.room_id === roomId)
    const ownerScope = room?.profile ? { ...scope, profile: room.profile } : scope
    roomRequest(ownerScope, 'groups.state', { room_id: roomId }).then(result => {
      if (!cancelled && result?.room?.room_id === roomId) {setRoomState(result)}
    }).catch(() => {
      if (!cancelled) {setError('Could not read this room. Its details are hidden until access is confirmed.')}
    })
    return () => { cancelled = true }
  }, [roomId, revision, rooms])

  const resolvedState = roomState?.room?.room_id === roomId ? roomState : null
  const members = array(resolvedState?.room?.members)
  const canObserve = array(capabilities?.methods).includes('groups.member.observe')
  const canControl = array(capabilities?.methods).includes('groups.subagent.control')

  useEffect(() => {
    let cancelled = false
    setObservations({})
    if (!roomId || !canObserve || !['subagents', 'usage'].includes(view) || members.length === 0) {
      return () => { cancelled = true }
    }
    Promise.all(members.map(async member => {
      try {
        return [member.member_id, await roomRequest(scope, 'groups.member.observe', { room_id: roomId, member_id: member.member_id })]
      } catch {
        return [member.member_id, { member_id: member.member_id, supported: false, session_exists: false, failed: true }]
      }
    })).then(rows => { if (!cancelled) {setObservations(Object.fromEntries(rows))} })
    return () => { cancelled = true }
  }, [roomId, canObserve, view, members.map(member => member.member_id).join('|'), revision])

  const control = async (member, child, action) => {
    const key = `${member.member_id}:${child.subagent_id}`
    const text = drafts[key]?.trim()
    if (!canControl || pending || (action === 'steer' && !text)) {return}
    setPending(key)
    setError('')
    try {
      await roomRequest(scope, 'groups.subagent.control', subagentControlParams(
        roomId, member.member_id, child.subagent_id, action, action === 'steer' ? text : undefined))
      if (action === 'steer') {setDrafts(current => ({ ...current, [key]: '' }))}
      setConfirmStop('')
      setRevision(value => value + 1)
    } catch {
      setError('The subagent action was not confirmed. No success is assumed; refresh before retrying.')
    } finally { setPending('') }
  }

  const selectedRoom = rooms.find(room => room.room_id === roomId)
  const tabs = canObserve ? ['agents', 'subagents', 'usage'] : ['agents']
  const memberName = member => member.display_name || member.handle || member.member_id
  const roomStatus = resolvedState?.driver_status?.running ? 'Running' : 'Idle / unavailable'
  const openSelectedRoom = () => {
    if (!selectedRoom || !scope) {return}
    const binding = { ...scope, profile: selectedRoom.profile || scope.profile, roomId: selectedRoom.room_id }
    if (!openGroupChat(binding, selectedRoom)) {setFallbackRoom({ binding, room: selectedRoom })}
  }

  if (fallbackRoom) {
    return jsx(GroupRoomWorkspace, { binding: fallbackRoom.binding, room: fallbackRoom.room,
      onBack: () => setFallbackRoom(null) })
  }

  return jsxs('main', { 'aria-label': 'Group Chats', style: { height: '100%', minHeight: 0, minWidth: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', color: 'var(--ui-text-primary)' }, children: [
    jsxs('header', { style: { boxSizing: 'border-box', height: 'auto', minHeight: 0, display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, padding: '14px 18px', borderBottom: '1px solid var(--ui-stroke-secondary)' }, children: [
      jsxs('div', { style: { marginRight: 'auto', minWidth: 0 }, children: [
        jsx('h1', { style: { margin: 0, fontSize: 18 }, children: 'Group Chats' }),
        jsx('div', { style: { ...muted, marginTop: 3, fontSize: 12 }, children: 'Open a room for its conversation, roster, subagents, and usage' })
      ] }),
      loading ? jsx('span', { role: 'status', style: { ...muted, fontSize: 12 }, children: 'Refreshing…' }) : null,
      jsx('button', { type: 'button', style: button, onClick: () => setRevision(value => value + 1), children: 'Refresh' })
    ] }),
    jsxs('div', { style: { minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(190px, 260px) minmax(0, 1fr)' }, children: [
      jsxs('aside', { 'aria-label': 'Group chats', style: { ...panel, borderTop: 0, borderBottom: 0, borderLeft: 0, borderRadius: 0, overflowY: 'auto', padding: 12 }, children: [
        jsxs('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }, children: [
          jsx('strong', { style: { fontSize: 12 }, children: 'GROUP CHATS' }),
          jsx('span', { style: { ...muted, fontSize: 11 }, children: `${rooms.length}` })
        ] }),
        rooms.length ? rooms.map(room => jsx('button', { type: 'button', 'aria-current': room.room_id === roomId ? 'true' : undefined,
          onClick: () => { setRoomId(room.room_id); setView('agents'); setConfirmStop(''); setError('') },
          style: { ...(room.room_id === roomId ? selectedButton : button), width: '100%', display: 'block', textAlign: 'left', marginTop: 6 },
          children: jsxs('span', { style: { display: 'grid', gap: 3 }, children: [
            jsx('span', { style: { fontWeight: 600 }, children: room.name || room.room_id }),
            jsx('span', { style: { ...muted, fontSize: 11 }, children: `${array(room.members).length} members` })
          ] })
        }, room.room_id)) : jsx('p', { style: { ...muted, fontSize: 12 }, children: loading ? 'Loading rooms…' : 'No visible group chats.' })
      ] }),
      selectedRoom ? jsxs('section', { style: { minWidth: 0, minHeight: 0, display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)' }, children: [
        jsxs('div', { style: { borderBottom: '1px solid var(--ui-stroke-secondary)' }, children: [
          jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px 8px' }, children: [
            jsx('h2', { style: { margin: 0, fontSize: 16, marginRight: 'auto' }, children: selectedRoom.name || selectedRoom.room_id }),
            jsx('button', { type: 'button', style: selectedButton, onClick: openSelectedRoom, children: 'Open chat' }),
            jsx('span', { style: { ...muted, fontSize: 12 }, children: roomStatus })
          ] }),
          jsx('nav', { 'aria-label': 'Room options', role: 'tablist', style: { display: 'flex', gap: 4, padding: '0 12px' }, children: tabs.map(tab => jsx('button', {
            type: 'button', role: 'tab', 'aria-selected': view === tab, onClick: () => setView(tab),
            style: { ...(view === tab ? selectedButton : button), borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
            children: tab === 'agents' ? 'Agents' : tab === 'subagents' ? 'Subagents' : 'Usage'
          }, tab)) })
        ] }),
        jsxs('div', { style: { minHeight: 0, overflowY: 'auto', padding: 16 }, children: [
          error ? jsx('p', { role: 'alert', style: { ...panel, padding: 10 }, children: error }) : null,
          view === 'agents' ? jsxs('section', { 'aria-label': 'Room nicklist', children: [
            jsx('h3', { style: { marginTop: 0, fontSize: 13 }, children: `Nicklist · ${members.length}` }),
            members.length ? jsx('ul', { style: { padding: 0, margin: 0, listStyle: 'none', display: 'grid', gap: 6 }, children: members.map(member => jsx('li', {
              style: { ...panel, padding: '9px 11px', display: 'flex', alignItems: 'center', gap: 10 },
              children: jsxs('span', { style: { minWidth: 0, display: 'grid' }, children: [
                jsx('strong', { children: memberName(member) }),
                jsx('span', { style: { ...muted, fontSize: 11 }, children: `@${member.handle || member.member_id} · ${member.profile || 'unknown profile'}` })
              ] })
            }, member.member_id)) }) : jsx('p', { style: muted, children: resolvedState ? 'No members in this room.' : 'Loading room roster…' })
          ] }) : null,
          view === 'usage' ? jsxs('section', { 'aria-label': 'Usage meter', children: [
            jsx('p', { style: { ...muted, fontSize: 12 }, children: 'Token totals require a reported counter from every seated member. Missing data stays unknown.' }),
            jsx('ul', { style: { listStyle: 'none', padding: 0, margin: 0 }, children: members.map(member => {
              const observation = observations[member.member_id]
              const usage = formatUsage(observation?.usage, observation?.cost)
              return jsxs('li', { style: { ...panel, marginTop: 8, padding: 11 }, children: [
                jsx('strong', { children: memberName(member) }),
                jsx('div', { style: { ...muted, marginTop: 4, fontSize: 12 }, children: `Input ${displayCount(usage.inputTokens)} · Output ${displayCount(usage.outputTokens)} · Total ${displayCount(usage.totalTokens)}` }),
                jsx('div', { style: { marginTop: 4, fontSize: 12 }, children: displayCost(usage.cost) })
              ] }, member.member_id)
            }) })
          ] }) : null,
          view === 'subagents' ? jsx('ul', { 'aria-label': 'Subagent list', style: { listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }, children: members.flatMap(member => {
            const observation = observations[member.member_id]
            const children = array(observation?.subagents)
            if (!children.length) {return [jsx('li', { style: { ...panel, padding: 11 }, children: `${memberName(member)}: ${observation?.failed ? 'member data unavailable' : observation?.supported ? 'no active subagents' : 'subagent observation unavailable'}` }, member.member_id)]}
            return children.map(child => {
              const key = `${member.member_id}:${child.subagent_id}`
              const confirming = confirmStop === key
              const busy = pending === key
              return jsxs('li', { style: { ...panel, padding: 12 }, children: [
                jsxs('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'start', gap: 10 }, children: [
                  jsxs('div', { style: { minWidth: 0, flex: 1 }, children: [
                    jsx('strong', { children: child.goal || child.subagent_id }),
                    jsx('div', { style: { ...muted, marginTop: 4, fontSize: 11 }, children: `${member.handle || member.member_id} · ${child.status || 'unknown'}${child.model ? ` · ${child.model}` : ''}` })
                  ] }),
                  canControl && activeStatus(child.status) ? jsx('button', { type: 'button', disabled: !!pending, style: confirming ? selectedButton : button,
                    onClick: () => confirming ? void control(member, child, 'stop') : setConfirmStop(key),
                    children: busy ? 'Stopping…' : confirming ? 'Confirm stop' : 'Stop' }) : null
                ] }),
                canControl && child.accepting_steer ? jsxs('div', { style: { display: 'flex', gap: 8, marginTop: 10 }, children: [
                  jsx('input', { 'aria-label': `Direction for ${child.subagent_id}`, value: drafts[key] ?? '', disabled: !!pending,
                    onChange: event => setDrafts(current => ({ ...current, [key]: event.target.value })),
                    placeholder: 'Give this subagent direction', style: { ...button, flex: 1, minWidth: 0, textAlign: 'left' } }),
                  jsx('button', { type: 'button', disabled: !!pending || !(drafts[key] ?? '').trim(), style: button,
                    onClick: () => void control(member, child, 'steer'), children: busy ? 'Sending…' : 'Steer' })
                ] }) : null
              ] }, key)
            })
          }) }) : null,
          view !== 'agents' && !canObserve ? jsx('p', { role: 'status', style: muted, children: 'This gateway does not advertise safe member observation yet.' }) : null,
          canObserve && ['usage', 'subagents'].includes(view) && Object.keys(observations).length === 0 ? jsx('p', { role: 'status', style: muted, children: 'Loading member data…' }) : null,
          canObserve && !canControl && view === 'subagents' ? jsx('p', { style: { ...muted, fontSize: 12 }, children: 'Controls are unavailable because this gateway does not advertise groups.subagent.control.' }) : null
        ] })
      ] }) : jsx('section', { role: 'status', style: { padding: 20, ...muted }, children: loading ? 'Loading Group Chats…' : 'Select a group chat from the list.' })
    ] })
  ] })
}

export default {
  id: ID,
  name: 'Group Chats',
  openGroupChat,
  register(ctx) {
    ctx.register({ id: `${ID}.page`, area: ROUTES_AREA, data: { path: PATH }, render: () => jsx(GroupChatLab, {}) })
    ctx.register({ id: `${ID}.nav`, area: SIDEBAR_NAV_AREA, data: { path: PATH, label: 'Group Chats', codicon: 'organization' } })
  }
}
