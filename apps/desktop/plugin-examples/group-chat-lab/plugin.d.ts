type UsageCount = number | null

type UsageSummary = {
  inputTokens: UsageCount
  outputTokens: UsageCount
  totalTokens: UsageCount
  cost: { kind: 'unknown'; usd: null } | { kind: 'estimated' | 'actual'; usd: number }
}

export function formatUsage(
  usage?: Record<string, unknown>,
  cost?: Record<string, unknown>,
): UsageSummary

export function subagentControlParams(
  roomId: string,
  memberId: string,
  subagentId: string,
  action: 'steer' | 'stop',
  text?: string,
): Record<string, unknown>

export function openGroupChat(
  binding: { connectionId: string; profile: string; roomId: string },
  room: { room_id: string; name?: string; members?: unknown[] },
): boolean

declare const groupChatLab: {
  readonly id: string
  readonly name: string
  readonly openGroupChat: typeof openGroupChat
  register(ctx: { register(contribution: Record<string, unknown>): void }): void
}

export default groupChatLab
