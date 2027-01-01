/** Hand one seated member a goal to run as a delegated subagent task.
 *
 *  A room can only ask a member to delegate: spawning a child is the member's own ``delegate_task``
 *  call, and no gateway method starts one on a member's behalf (``groups.subagent.control`` steers or
 *  stops a child that already exists). So a dispatch is a room message that names the member, names
 *  the tool, and carries the goal — after which the member's child shows up in the Subagents view,
 *  where it can be steered or stopped.
 */

/** The member's handle as the room addresses it: one ``@``, whether or not the stored handle has one. */
export function dispatchHandle(handle: string): string {
  const trimmed = handle.trim().replace(/^@+/, '')

  return trimmed ? `@${trimmed}` : ''
}

/** The room text a dispatch posts: empty when the goal is blank, so a caller can refuse it. */
export function dispatchDirective(handle: string, goal: string): string {
  const task = goal.trim()

  if (!task) {return ''}

  const address = dispatchHandle(handle)

  return `${address ? `${address} ` : ''}Run this as a subagent task with delegate_task, then report the result in the room:\n\n${task}`
}
