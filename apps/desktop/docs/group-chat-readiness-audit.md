# Group Chat readiness audit

**Scope:** built-in, gateway-owned Desktop Group Chats in this fork. This is a source-tree and isolated-Electron audit, not a release certification. The official installed app and daily gateway were not touched.

## Verified

| Area | Evidence | Result |
|---|---|---|
| Room creation and roster | `e2e/core/group-chat-desktop-smoke.spec.ts` creates a room with two sibling profiles on a disposable loopback gateway. | Pass |
| Room messaging | The same Electron test submits a routed `@programmer` turn through a scripted provider and observes its reply in the rendered transcript. | Pass (scripted, non-billable) |
| Tabs and member/usage views | The smoke test verifies Chat, Agents, Subagents and Usage tabs, member roster, and usage output. | Pass |
| Subagents | The member makes a real `delegate_task` call to create a held child. The UI sends `groups.subagent.control` steer and stop requests; the gateway returns queued/found receipts. | Pass on isolated gateway |
| Appearance dialog | Electron interaction verifies the modal fits the viewport, its computed background is opaque, the overlay is not blurred, a dark shared Select menu opens, and choosing Aurora glow updates the transcript. A captured live Electron screenshot was visually inspected. | Pass |
| Scroll treatment | Group-room roster/transcript and group-creation roster use the portal scrollbar style; the smoke checks the actual scrolling elements. | Pass |
| Cold interactive startup | Three disposable cold-start observations are mixed: one diagnostic reached `waitForInteractive` after 56.8s; one full manual launch timed out after ~178s with setup visible; the latest full manual room launch failed after ~1.3m when the Electron context closed during `ensureRuntime` (`failedStage: prerequisites`). Setup reported it stopped during “System prerequisites” with “cancelled by user”; the actual cause is not established. | Fails repeatability gate; not release-ready |
| Usage honesty | The scripted response reports no provider cost. The UI displays “Not reported” / “Cost not reported,” not invented zeroes. | Pass |
| Dark-first startup | The fresh-profile, forced-light-OS probe previously passed in this fork; explicit Light/Auto choices remain supported. | Pass (prior regression probe) |

The current verification runs are recorded precisely:

- Hermes-bots Desktop UI lane: **92 files / 933 tests passed**.
- Hermes-bots `ui-node` lane: **89 files / 780 tests total; 769 passed, 11 failed** in two untouched localization suites (`canonical-group-locales.test.ts` and `group-surface-locales.test.ts`). Those failures concern existing locale wording/coverage; this change did not modify locale files and does not claim that lane is green.
- Focused pure theme test: **1 file / 4 passed**.
- Desktop typecheck, oxlint and `git diff --check`: passed; oxlint reports 0 new warnings in the diff and 795 pre-existing warnings outside it.
- Production renderer/Electron build: passed (17,522 Vite modules; non-blocking dependency/dynamic-import warnings). Isolated core Electron group-chat smoke: **1/1 passed in 41.5s**, including dialog/Select appearance, keyboard focus, room messaging, usage honesty, and exact subagent steer/stop receipts. A separate cold-start diagnostic passed the interactive gate in 56.8s; see the mixed startup result above.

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
