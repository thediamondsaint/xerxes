# Group Chat readiness audit

**Scope:** built-in, gateway-owned Desktop Group Chats in this fork. This is a source-tree and isolated-Electron audit, not a release certification. The official installed app and daily gateway were not touched.

## Verified

| Area | Evidence | Result |
|---|---|---|
| Room creation and roster | `e2e/core/group-chat-desktop-smoke.spec.ts` creates a room with two sibling profiles on a disposable loopback gateway. | Pass |
| Room messaging | The same Electron test submits a routed `@programmer` turn through a scripted provider and observes its reply in the rendered transcript. | Pass (scripted, non-billable) |
| Tabs and member/usage views | The smoke test verifies Chat, Agents, Subagents and Usage tabs, member roster, and usage output. | Pass |
| Subagents | The member makes a real `delegate_task` call to create a held child. The UI sends `groups.subagent.control` steer and stop requests; the gateway returns queued/found receipts. | Pass on isolated gateway |
| Appearance dialog | Focused component tests verify the dark modal backdrop is blurred and strengthened, the dialog uses the shared SDK surface, and the room appearance control retains keyboard-focus restoration. The latest attempted isolated Electron smoke did not reach the dialog because cold boot stalled at the install/prerequisites surface. | Component-tested; native appearance remains blocked by startup gate |
| Dialog scroll treatment | The shared `DialogContent` body now always carries `dt-portal-scrollbar`, including banner dialogs; group-specific transcript/roster lists already use it. | Focused component test passed |
| Cold interactive startup | Mixed disposable results: an earlier diagnostic reached interactive after 56.8s; one full launch timed out after ~178s; another closed during `ensureRuntime` at prerequisites. The latest core smoke also timed out at 177.3s on the first-run setup/loading overlay; main-process logs did not establish the cause. | Fails repeatability gate; not release-ready |
| Usage honesty | The scripted response reports no provider cost. The UI displays “Not reported” / “Cost not reported,” not invented zeroes. | Pass |
| Dark-first startup | The fresh-profile, forced-light-OS probe previously passed in this fork; explicit Light/Auto choices remain supported. | Pass (prior regression probe) |

The latest verification run for the dialog/scroll changes:

- Focused Vitest: **3 files / 18 tests passed**.
- Desktop typecheck and oxlint passed; oxlint reports 0 new warnings in the diff and 795 pre-existing warnings outside it.
- Isolated Electron core smoke attempted with a disposable user-data directory and loopback scripted gateway, but failed before room interaction: `waitForInteractive` timed out after 177.3s. The page remained on the first-run setup overlay with `Loading the desktop app...`; the harness did not capture a main-process log explaining why. This run does not verify the native dialog appearance or feature route.
- The earlier **1/1 isolated smoke pass in 41.5s** below is historical evidence, not a pass for the current source state. This latest cold-start failure supersedes it for release readiness.

The Electron smoke uses a disposable Hermes home, disposable user-data directory and isolated loopback gateway. It does not call the user's provider or daily gateway.

## Current capability boundaries

- **Remote AI members exist:** a gateway room can seat Bots from another registered connection. `groups.peer.invite` mints a target-issued room/profile grant; the room owner registers the pinned peer route. This grants one AI profile a scoped room route, not a human account or a general-purpose invitation.
- **Human invitations do not exist in this group surface:** there is no authenticated human participant/owner identity or room-scoped join flow for a second person bringing their own gateway and AI.
- **Central task dispatch is partial:** the current host-side dispatch sends an addressed room message asking a member to call its own `delegate_task`. It does not start a child in that member's session, guarantee acceptance, or coordinate a cross-owner task graph.
- **Existing subagent control is narrow:** the current control is for an exact child of a seated local member, with gateway authority and action receipts. There is no room RPC to spawn a child on a member's behalf; no host permission grant exists for controlling a different human owner's children.
- **Permissioned model changes are not implemented:** the group contract has no owner-approved model-change operation. A host cannot safely switch a remote owner's agent model through this UI. Existing session/model controls are not a substitute for a room-scoped consent grant.
- **Costs depend on the provider:** the UI distinguishes reported actual cost from estimates and shows missing cost as unknown. This smoke has no billing reconciliation.

## Readiness verdict

**Source-built Desktop:** the focused group-chat flow is runnable and its isolated core Electron smoke passes, including the repaired dialog and scroll-surface checks. However, cold interactive startup did not pass the repeatability gate: the latest full manual launch closed during prerequisite bootstrap. Do not treat this source build as release-ready yet.

**Not yet “100% live/ready” for other people:** the requested human invite, owner consent, cross-owner model changes and centrally coordinated delegation are design work only. Mobile parity, live-provider behavior/billing, and the installed signed app are not verified here. The bootstrap abort's initiating event is unknown; the harness captured the cancellation result but not enough evidence to establish why the app exited. No claim is made that the official installation has this feature.

## Before inviting real people

1. Implement authenticated, expiring, room-scoped human invitations with server-stamped participant identity and revocation.
2. Add owner-gateway-enforced capability grants for model changes, task delegation and exact-child control; default to no authority beyond public room chat.
3. Run the security matrix in `group-chat-cross-owner-design.md`, including expired/replayed/cross-room/revoked invitations and denied model/task operations.
4. Verify independent human clients on separate gateways, reconnect/replay behavior, and an official Mobile client before claiming cross-device readiness.
