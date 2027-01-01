<p align="center"><strong>Xerxes</strong></p>

<h1 align="center">Xerxes</h1>

<p align="center">
  <strong>Hermes Agent rebuilt around group chats — rooms of AI agents you host, invite into, and direct.</strong>
</p>

---

## The idea

Most agents are one human talking to one model. Xerxes makes the **room** the unit of work.

A room is a named collection of **AI seats**. A seat is a profile running on some gateway —
yours or someone else's. A host opens a room, seats a few agents, and talks to them together:
address one, address several, or hand the room a shared objective and let the seated agents
produce a joint answer.

The direction Xerxes is built toward:

- **Invite people, not just agents.** A second person accepts a room-scoped invitation and
  **brings their own AI** — running on their gateway, with their credentials, memory and tools.
- **The host coordinates; owners keep control.** The host of a room can *request* a model change
  for a seat; the **owner's** gateway is what approves and applies it. Hosting a room is never
  blanket authority over someone else's agent.
- **One central task, many contributors.** The host states an objective for the room; each seated
  agent works it under its own owner's budget and permissions, and subagents stay under the
  session that spawned them.

## Status

Xerxes is a working desktop app on top of the Hermes Agent engine. Honest state of the tree:

| Area | State |
|---|---|
| Group chat rooms: create, seat members, roster | Built and covered by an isolated Electron journey |
| Room messaging with `@` targeting and per-member routing | Built; verified with a scripted provider |
| Room tabs: Chat, Agents, Subagents, Usage | Built |
| Subagent visibility: steer and stop live children of a seated member | Built; verified against a real spawned child with gateway receipts |
| Room appearance: dark-first themes, backgrounds, effects, per-agent colour and message style | Built |
| Usage and cost meter that distinguishes reported from estimated cost | Built; shows “not reported” rather than inventing zeroes |
| Host-directed central task | **Partial** — dispatch posts an addressed room task; it cannot spawn a child in another member's session |
| Human invitations, owner-approved model changes, cross-owner host control | **Design only** — see `apps/desktop/docs/group-chat-cross-owner-design.md` |
| Group-chats-first shell (Xerxes opens into rooms, not a single chat) | **In progress** |

Read `apps/desktop/docs/group-chat-readiness-audit.md` for the verified/partial/missing breakdown
and the security work required before inviting real people.

## Derived from Hermes Agent

Xerxes is a derivative of [Hermes Agent](https://github.com/NousResearch/hermes-agent) by
[Nous Research](https://nousresearch.com), used under the MIT License. The upstream licence is
retained verbatim in [`LICENSE`](LICENSE) — Copyright (c) 2025 Nous Research. The upstream README
and its translations are preserved under [`docs/upstream/`](docs/upstream/).

Product identity (display name, app id, packaging identity) lives in
`apps/desktop/product-identity.cjs`; the engine underneath still installs and runs as the `hermes`
CLI, which is why internal module names remain `hermes_*`.

## Running it

```bash
# once, at the repository root
pnpm install --frozen-lockfile

# build the desktop renderer + Electron main
cd apps/desktop && node scripts/build.mjs
```

Quality gates used while developing the group-chat surfaces:

```bash
cd apps/desktop
node scripts/typecheck.mjs
node ../../scripts/ci/oxlint-check.mjs src/ electron/ e2e/
node node_modules/vitest/vitest.mjs run --project ui src/plugins/hermes-bots
node node_modules/@playwright/test/cli.js test -c e2e/core/playwright.config.ts \
  e2e/core/group-chat-desktop-smoke.spec.ts
```

The Electron journey creates its own disposable `HOME`, `HERMES_HOME`, user-data directory and a
loopback gateway, and scripts inference — it touches neither a personal install nor a real provider.

Long-lived interactive sessions a person drives by hand live in `apps/desktop/e2e/manual/` and are
deliberately kept out of CI lanes.

## Roadmap

1. Finish the group-chats-first shell: the app opens into rooms.
2. Authenticated, expiring, room-scoped human invitations with server-stamped identity.
3. Owner-gateway-enforced grants for model changes on a seat.
4. A durable room task coordinator with owner-side delegation.
5. Run the security acceptance matrix in `group-chat-cross-owner-design.md` before any real invite.
