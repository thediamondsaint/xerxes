import { Codicon } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'

import type { CanonicalGroupMessages } from './canonical-group-locales'
import type { CanonicalGroupTheme } from './canonical-group-theme'
import { CanonicalGroupThemeControl } from './canonical-group-theme-control'
import { canonicalGroupRequest } from './canonical-groups'
import type { CanonicalGroupBinding, CanonicalRoomMember } from './canonical-groups'
import { RoomBotAvatar } from './group-room-avatar'
import type { MemberStatus } from './group-room-status'

export type CanonicalGroupView = 'agents' | 'chat' | 'subagents' | 'usage'

const VIEWS: readonly CanonicalGroupView[] = ['chat', 'agents', 'subagents', 'usage']

const viewLabel = (view: CanonicalGroupView, labels: CanonicalGroupMessages) => ({
  chat: labels.chatView,
  agents: labels.agentsView,
  subagents: labels.subagentsView,
  usage: labels.usageView
})[view]

export function CanonicalGroupToolbar({ active, appearance, canObserveMembers, labels, members = [], onAppearanceChange, onChange }: {
  active: CanonicalGroupView
  appearance?: CanonicalGroupTheme
  canObserveMembers: boolean
  labels: CanonicalGroupMessages
  members?: CanonicalRoomMember[]
  onAppearanceChange?: (next: CanonicalGroupTheme) => void
  onChange: (view: CanonicalGroupView) => void
}) {
  const views = canObserveMembers ? VIEWS : VIEWS.filter(view => view === 'chat' || view === 'agents')

  return <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-(--ui-stroke-tertiary) px-3">
    <nav aria-label={labels.optionsLabel} aria-orientation="horizontal" className="min-w-0 flex-1" data-group-options="" role="tablist">
      {views.map(view => {
        const selected = active === view
        const icon = { chat: 'comment-discussion', agents: 'organization', subagents: 'account', usage: 'graph' }[view]

        return <button aria-controls="canonical-group-view-panel" aria-selected={selected} className={`inline-flex min-h-10 items-center gap-1.5 border-b-2 px-3 text-xs font-medium transition-colors ${selected ? 'border-(--accent) text-foreground' : 'border-transparent text-(--ui-text-secondary) hover:text-foreground'}`}
          data-group-view={view} id={`canonical-group-tab-${view}`} key={view} onClick={() => onChange(view)} onKeyDown={event => {
            const index = views.indexOf(view)
            const nextIndex = event.key === 'ArrowRight'
              ? (index + 1) % views.length
              : event.key === 'ArrowLeft'
                ? (index - 1 + views.length) % views.length
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End' ? views.length - 1 : -1

            if (nextIndex < 0) {return}
            event.preventDefault()
            const next = views[nextIndex]
            onChange(next)
            event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`button[data-group-view="${next}"]`)?.focus()
          }} role="tab" tabIndex={selected ? 0 : -1} type="button">
          <Codicon name={icon} />{viewLabel(view, labels)}
        </button>
      })}
    </nav>
    {appearance && onAppearanceChange && <CanonicalGroupThemeControl appearance={appearance} members={members} onChange={onAppearanceChange} />}
  </div>
}

interface MemberObservation {
  member_id: string
  supported: boolean
  session_exists: boolean
  subagents?: Array<{
    accepting_steer?: boolean
    goal?: string
    model?: string
    status?: string
    subagent_id: string
  }>
  usage?: null | Record<string, unknown>
  cost?: null | Record<string, unknown>
  failed?: boolean
  /** Epoch ms of the last successful read a failed poll is still showing; absent once one succeeds. */
  stale_at?: number
}

const OBSERVATION_POLL_MS = 5000

/** A failed poll never erases what a member last reported: its last good snapshot is kept and marked
 *  stale (aged from ``stale_at``) until a later poll answers again. A member with no good snapshot
 *  yet keeps the failure as-is, so it stays "unavailable" rather than looking like a stale reading. */
function mergeObservations(current: Record<string, MemberObservation>,
  results: ReadonlyArray<readonly [string, MemberObservation]>, now: number): Record<string, MemberObservation> {
  const next: Record<string, MemberObservation> = {}

  for (const [memberId, value] of results) {
    const previous = current[memberId]

    // While a member has a good reading, a failed poll keeps it — and keeps its original age, so
    // repeated failures age the snapshot instead of resetting it — until a poll answers again.
    next[memberId] = value.failed && previous?.supported && previous.session_exists
      ? { ...previous, failed: true, stale_at: previous.stale_at ?? now }
      : value
  }

  return next
}

const numOrNull = (value: unknown): null | number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const usageCount = (usage: null | Record<string, unknown> | undefined, primary: string, alternate?: string) =>
  numOrNull(usage?.[primary] ?? (alternate ? usage?.[alternate] : undefined))
const TOKEN_FIELDS = ['input_tokens', 'output_tokens', 'prompt_tokens', 'completion_tokens', 'total_tokens', 'reasoning_tokens', 'cache_read_tokens', 'cache_write_tokens'] as const
const hasReportedTokens = (usage: null | Record<string, unknown> | undefined) =>
  TOKEN_FIELDS.some(key => (numOrNull(usage?.[key]) ?? 0) > 0)
const tokenUsageCount = (usage: null | Record<string, unknown> | undefined, primary: string, alternate?: string) =>
  hasReportedTokens(usage) ? usageCount(usage, primary, alternate) : null
const tokenCount = (value: null | number, labels: CanonicalGroupMessages) =>
  value === null ? labels.usageNotReported : Math.round(value).toLocaleString()
const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, value), template)
const activeChild = (status?: string) => ['queued', 'running', 'started', 'working'].includes(String(status).toLowerCase())

/** The badge a member's row shows while its observation is failed: "unavailable" with nothing to
 *  fall back on, or the age of the last good reading a failed poll kept (``stale_at``). */
function unavailableLabel(observation: MemberObservation, labels: CanonicalGroupMessages): string {
  if (observation.stale_at === undefined) {return labels.memberDataUnavailable}

  return fill(labels.memberDataStale ?? labels.memberDataUnavailable,
    { age: `${Math.max(0, Math.round((Date.now() - observation.stale_at) / 1000))}` })
}

function displayCost(observation: MemberObservation, labels: CanonicalGroupMessages): string {
  const actual = numOrNull(observation.cost?.actual_cost_usd)
  const estimate = hasReportedTokens(observation.usage) ? numOrNull(observation.cost?.estimated_cost_usd) : null
  const amount = actual ?? estimate

  if (amount === null) {return labels.costNotReported}

  const formatted = new Intl.NumberFormat(undefined, {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6
  }).format(amount)

  return fill(actual === null ? labels.estimatedCost : labels.actualCost, { amount: formatted })
}

function aggregate(values: Array<null | number>): null | number {
  return values.some(value => value === null) ? null : values.reduce<number>((total, value) => total + (value ?? 0), 0)
}

function aggregateCost(members: CanonicalRoomMember[], observations: Record<string, MemberObservation>, labels: CanonicalGroupMessages): string {
  const amounts = members.map(member => {
    const observation = observations[member.member_id]
    if (!observation?.supported || !observation.session_exists) {return null}
    const actual = numOrNull(observation.cost?.actual_cost_usd)
    const estimated = hasReportedTokens(observation.usage) ? numOrNull(observation.cost?.estimated_cost_usd) : null
    const amount = actual ?? estimated
    return amount === null ? null : { amount, actual: actual !== null }
  })

  if (amounts.length === 0 || amounts.some(value => value === null)) {return labels.costNotReported}

  const complete = amounts.filter((value): value is { amount: number; actual: boolean } => value !== null)
  const total = complete.reduce((sum, value) => sum + value.amount, 0)
  const formatted = new Intl.NumberFormat(undefined, {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6
  }).format(total)

  return fill(complete.every(value => value.actual) ? labels.actualCost : labels.estimatedCost, { amount: formatted })
}

/** Alternate room views share the same exact member/profile route as the transcript. */
export function CanonicalGroupToolPanel({ active, binding, canControlSubagents, canDispatch, connectionId, labels, members, onDispatch, statuses }: {
  active: Exclude<CanonicalGroupView, 'chat'>
  binding: CanonicalGroupBinding
  canControlSubagents: boolean
  canDispatch: boolean
  connectionId: string
  labels: CanonicalGroupMessages
  members: CanonicalRoomMember[]
  onDispatch: (memberId: string, goal: string) => void
  statuses: ReadonlyMap<string, MemberStatus>
}) {
  const [observations, setObservations] = useState<Record<string, MemberObservation>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [goals, setGoals] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [controlError, setControlError] = useState('')
  useEffect(() => {
    if (active === 'agents') {return}
    let cancelled = false
    let inFlight = false
    let generation = 0
    let timer: ReturnType<typeof setInterval> | undefined

    const refresh = async () => {
      if (inFlight) {return}  // the 5 s tick never opens a second batch before the first settles
      inFlight = true
      const read = ++generation

      try {
        const results = await Promise.all(members.map(async member => {
          try {
            const value = await canonicalGroupRequest<MemberObservation>(binding, 'groups.member.observe', {
              room_id: binding.roomId, member_id: member.member_id
            })

            return [member.member_id, value] as const
          } catch {
            return [member.member_id, { member_id: member.member_id, supported: false, session_exists: false, failed: true }] as const
          }
        }))

        if (!cancelled && read === generation) {
          const now = Date.now()
          setObservations(current => mergeObservations(current, results, now))
        }
      } finally {
        inFlight = false
      }
    }

    void refresh()
    timer = setInterval(() => { void refresh() }, OBSERVATION_POLL_MS)

    return () => {
      cancelled = true
      generation++
      if (timer) {clearInterval(timer)}
    }
  }, [active, binding, members])

  const control = async (memberId: string, subagentId: string, action: 'steer' | 'stop') => {
    const key = `${memberId}:${subagentId}`
    const text = drafts[key]?.trim()

    if (action === 'steer' && !text) {return}
    setPending(current => ({ ...current, [key]: true }))
    setControlError('')

    try {
      const result = await canonicalGroupRequest<{ found?: boolean; status?: string }>(binding, 'groups.subagent.control', {
        room_id: binding.roomId, member_id: memberId, subagent_id: subagentId, action,
        ...(action === 'steer' ? { text } : {})
      })
      const confirmed = action === 'steer' ? result.status === 'queued' : result.found === true

      if (!confirmed) {throw new Error('Subagent control was not confirmed')}
      if (action === 'steer') {setDrafts(current => ({ ...current, [key]: '' }))}
    } catch {
      setControlError(labels.pendingActionUnconfirmed)
    } finally {
      setPending(current => ({ ...current, [key]: false }))
    }
  }

  const heading = active === 'agents' ? labels.agentsView : active === 'subagents' ? labels.subagentsView : labels.usageView
  const tokenTotals = {
    input: aggregate(members.map(member => tokenUsageCount(observations[member.member_id]?.usage, 'input_tokens', 'prompt_tokens'))),
    output: aggregate(members.map(member => tokenUsageCount(observations[member.member_id]?.usage, 'output_tokens', 'completion_tokens'))),
    total: aggregate(members.map(member => totalUsageCount(observations[member.member_id]?.usage)))
  }
  const groupCost = aggregateCost(members, observations, labels)

  return <section aria-labelledby={`canonical-group-tab-${active}`} className="dt-portal-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4" id="canonical-group-view-panel" role="tabpanel" tabIndex={0}>
    <div className="mx-auto grid w-full max-w-[var(--portal-conversation-column,48rem)] gap-3">
      <h2 className="text-sm font-semibold text-foreground">{heading}</h2>
      {active === 'agents' && <ul className="grid gap-2" data-group-agent-directory="">
        {members.map(member => {
          const status = statuses.get(member.member_id) ?? { kind: 'idle' as const }
          const phase = memberPhase(status, labels)

          return <li className="flex items-center gap-3 rounded-xl border border-(--ui-stroke-tertiary) bg-(--ui-bg-secondary) p-3" key={member.member_id}>
            <RoomBotAvatar connectionId={connectionId} member={member} name={member.profile || member.handle || member.member_id} size={38} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-foreground">{member.display_name || member.handle || member.member_id}</div>
              <div className="truncate text-xs text-(--ui-text-tertiary)">{member.profile} · @{member.handle}</div>
            </div>
            <span className="rounded-full bg-(--ui-bg-quaternary) px-2 py-1 text-xs text-(--ui-text-secondary)">{phase}</span>
          </li>
        })}
      </ul>}
      {active !== 'agents' && <>
        {controlError && <p className="rounded-lg border border-(--ui-red) px-3 py-2 text-xs text-(--ui-red)" role="alert">{controlError}</p>}
        {active === 'usage' && <div aria-label={labels.usageView} className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-group-token-meter="" role="region">
          <Metric label={labels.inputTokens} value={tokenCount(tokenTotals.input, labels)} />
          <Metric label={labels.outputTokens} value={tokenCount(tokenTotals.output, labels)} />
          <Metric label={labels.totalTokens} value={tokenCount(tokenTotals.total, labels)} />
          <Metric label={labels.totalCost} value={groupCost} />
        </div>}
        <ul className="grid gap-2">
          {members.map(member => {
            const observation = observations[member.member_id]
            const usage = observation?.usage
            const children = observation?.subagents ?? []
            const name = member.display_name || member.handle || member.member_id
            const goal = goals[member.member_id] ?? ''

            return <li className="grid gap-2 border-b border-(--ui-stroke-tertiary) py-3 last:border-0" key={member.member_id}>
              <header className="flex min-w-0 items-center gap-2">
                <RoomBotAvatar connectionId={connectionId} member={member} name={member.profile || member.handle || member.member_id} size={28} />
                <div className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">{member.display_name || member.handle || member.member_id}</div>
                {observation?.failed && <span className="text-xs text-(--ui-status-warning)">{unavailableLabel(observation, labels)}</span>}
              </header>
              {!observation && <p className="text-xs text-(--ui-text-tertiary)">{labels.loadingGroup}</p>}
              {observation && !observation.failed && !observation.supported && <p className="text-xs text-(--ui-text-tertiary)">{labels.remoteUsageUnavailable}</p>}
              {observation?.supported && !observation.session_exists && <p className="text-xs text-(--ui-text-tertiary)">{labels.noGroupSession}</p>}
              {active === 'subagents' && observation?.supported && observation.session_exists && children.length === 0 &&
                <p className="text-xs text-(--ui-text-tertiary)">{labels.noSubagents}</p>}
              {active === 'subagents' && canDispatch && observation?.supported && observation.session_exists && <div className="grid gap-1.5" data-group-dispatch="">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input aria-label={`${labels.taskGoal} — ${name}`} className="min-w-0 flex-1 rounded-md border border-(--ui-stroke-tertiary) bg-(--ui-bg-primary) px-2 py-1.5 text-xs text-foreground" onChange={event => setGoals(current => ({ ...current, [member.member_id]: event.target.value }))} placeholder={labels.taskGoal} value={goal} />
                  <button aria-label={`${labels.dispatchTask} — ${name}`} className="rounded-md bg-(--accent) px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50" disabled={!goal.trim()} onClick={() => {
                    onDispatch(member.member_id, goal)
                    setGoals(current => ({ ...current, [member.member_id]: '' }))
                  }} type="button">{labels.dispatchTask}</button>
                </div>
                <p className="text-[0.6875rem] text-(--ui-text-tertiary)">{labels.dispatchHint}</p>
              </div>}
              {active === 'subagents' && children.map(child => {
                const key = `${member.member_id}:${child.subagent_id}`
                const busy = !!pending[key]
                const draft = drafts[key] ?? ''

                return <article className="grid gap-2 border-t border-(--ui-stroke-tertiary) pt-3" key={key}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground">{child.goal || child.subagent_id}</div>
                      <div className="mt-0.5 text-[0.6875rem] text-(--ui-text-tertiary)">{[child.model, child.status].filter(Boolean).join(' · ')}</div>
                    </div>
                    {canControlSubagents && activeChild(child.status) && <button aria-label={fill(labels.stopSubagent, { id: child.subagent_id })} className="rounded-md border border-(--ui-stroke-tertiary) px-2 py-1 text-xs hover:bg-(--chrome-action-hover) disabled:opacity-50" disabled={busy} onClick={() => void control(member.member_id, child.subagent_id, 'stop')} type="button">{labels.stopShort}</button>}
                  </div>
                  {canControlSubagents && child.accepting_steer && <div className="flex flex-col gap-2 sm:flex-row">
                    <input aria-label={fill(labels.steerSubagent, { id: child.subagent_id })} className="min-w-0 flex-1 rounded-md border border-(--ui-stroke-tertiary) bg-(--ui-bg-primary) px-2 py-1.5 text-xs text-foreground" disabled={busy} onChange={event => setDrafts(current => ({ ...current, [key]: event.target.value }))} placeholder={labels.sendDirection} value={draft} />
                    <button aria-label={fill(labels.sendDirectionTo, { id: child.subagent_id })} className="rounded-md bg-(--accent) px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50" disabled={busy || !draft.trim()} onClick={() => void control(member.member_id, child.subagent_id, 'steer')} type="button">{labels.sendDirection}</button>
                  </div>}
                </article>
              })}
              {active === 'usage' && observation?.supported && observation.session_exists && <div className="grid grid-cols-2 gap-2 text-xs">
                <Metric label={labels.inputTokens} value={tokenCount(tokenUsageCount(usage, 'input_tokens', 'prompt_tokens'), labels)} />
                <Metric label={labels.outputTokens} value={tokenCount(tokenUsageCount(usage, 'output_tokens', 'completion_tokens'), labels)} />
                <Metric label={labels.totalTokens} value={tokenCount(totalUsageCount(usage), labels)} />
                <Metric label={labels.apiCalls} value={tokenCount(usageCount(usage, 'api_calls'), labels)} />
                <div className="col-span-2 rounded-lg bg-(--ui-bg-quaternary) px-3 py-2 text-xs text-(--ui-text-secondary)">{displayCost(observation, labels)}</div>
              </div>}
            </li>
          })}
        </ul>
      </>}
    </div>
  </section>
}

function totalUsageCount(usage: null | Record<string, unknown> | undefined): null | number {
  if (!hasReportedTokens(usage)) {return null}
  const total = usageCount(usage, 'total_tokens')

  if (total !== null && total > 0) {return total}

  const input = tokenUsageCount(usage, 'input_tokens', 'prompt_tokens')
  const output = tokenUsageCount(usage, 'output_tokens', 'completion_tokens')

  return input === null || output === null ? null : input + output
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-lg bg-(--ui-bg-quaternary) px-3 py-2">
    <div className="truncate text-[0.6875rem] text-(--ui-text-tertiary)">{label}</div>
    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">{value}</div>
  </div>
}

function memberPhase(status: MemberStatus, labels: CanonicalGroupMessages): string {
  switch (status.kind) {
    case 'working':
      return status.tool ? `${labels.statusWorking} · ${status.tool}` : labels.statusWorking
    case 'queued':
      return labels.memberQueued
    case 'unavailable':
      return labels.statusUnavailable
    case 'failed':
      return labels.statusFailed
    case 'cancelled':
      return labels.statusCancelled
    case 'passed':
    case 'replied':
      return labels.statusReplied
    default:
      return labels.statusIdle
  }
}

export function CanonicalGroupNicklist({ connectionId, labels, members = [], statuses }: {
  connectionId: string
  labels: CanonicalGroupMessages
  members?: CanonicalRoomMember[]
  statuses: ReadonlyMap<string, MemberStatus>
}) {
  return <aside aria-label={labels.agentsView} className="hidden w-64 shrink-0 flex-col border-l border-(--ui-stroke-tertiary) bg-(--ui-bg-secondary) md:flex" data-group-nicklist="">
    <header className="flex items-center justify-between border-b border-(--ui-stroke-tertiary) px-3 py-2.5">
      <h2 className="text-xs font-semibold text-foreground">{labels.members}</h2>
      <span className="rounded-full bg-(--ui-bg-quaternary) px-2 py-0.5 text-[0.6875rem] tabular-nums text-(--ui-text-secondary)">{members.length}</span>
    </header>
    <ul className="dt-portal-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
      {members.map(member => {
        const status = statuses.get(member.member_id) ?? { kind: 'idle' as const }
        const phase = status.kind === 'working' ? 'working' : status.kind === 'queued' ? 'queued' : status.kind === 'unavailable' ? 'unavailable' : 'idle'
        const identity = member.profile === member.handle ? `@${member.handle}` : `${member.profile} · @${member.handle}`

        return <li className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-2 hover:bg-(--chrome-action-hover)" data-member-status={status.kind} data-phase={phase} key={member.member_id}>
          <RoomBotAvatar connectionId={connectionId} member={member} name={member.profile || member.handle || member.member_id} size={28} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-foreground" title={member.display_name || member.handle || member.member_id}>{member.display_name || member.handle || member.member_id}</div>
            <div className="truncate text-[0.6875rem] text-(--ui-text-tertiary)" title={identity}>{identity}</div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[0.6875rem] text-(--ui-text-secondary)">
              <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${phase === 'working' ? 'bg-(--ui-status-success)' : phase === 'queued' ? 'bg-(--ui-status-warning)' : phase === 'unavailable' ? 'bg-(--ui-status-error)' : 'bg-(--ui-text-tertiary)'}`} />
              <span className="truncate">{memberPhase(status, labels)}</span>
            </div>
          </div>
        </li>
      })}
      {members.length === 0 && <li className="px-2 py-3 text-xs text-(--ui-text-tertiary)">{labels.membersFixed}</li>}
    </ul>
  </aside>
}
