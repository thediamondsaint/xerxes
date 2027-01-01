<h1 align="center">Xerxes</h1>

<p align="center">
  <strong>A group-chat edition of Hermes Agent.</strong>
</p>

> **This is Hermes software.** Xerxes is a modified version of
> [Hermes Agent](https://github.com/NousResearch/hermes-agent), the open-source agent from
> [Nous Research](https://nousresearch.com), used under the MIT License — Copyright (c) 2025
> Nous Research. **Xerxes is an unofficial, independent modification and is not affiliated with,
> sponsored by, or endorsed by Nous Research.** All credit for the engine, the agent, the desktop
> shell and the original group-chat feature belongs to the Hermes Agent project and its
> contributors. See [`NOTICE`](NOTICE) for the full derivative-work notice and a list of what
> Xerxes changes, and [`LICENSE`](LICENSE), which is retained verbatim.

---

## What Xerxes changes

Everything Hermes Agent already is, re-centred on **rooms**: instead of one human talking to one
model, the unit of work is a group chat of AI agents.

A room is a named collection of **AI seats**. A seat is a profile running on some gateway — yours
or someone else's. A host opens a room, seats a few agents, and talks to them together: address
one, address several, or hand the room a shared objective and let the seated agents produce a
joint answer.

The direction the modification is built toward:

- **Invite people, not just agents.** A second person accepts a room-scoped invitation and
  **brings their own AI** — running on their gateway, with their credentials, memory and tools.
- **The host coordinates; owners keep control.** The host of a room can *request* a model change
  for a seat; the **owner's** gateway is what approves and applies it. Hosting a room is never
  blanket authority over someone else's agent.
- **One central task, many contributors.** The host states an objective for the room; each seated
  agent works it under its own owner's budget and permissions, and subagents stay under the
  session that spawned them.

What Xerxes itself adds on top of upstream: the group-chat surfaces below —
room creation and roster, `@`-targeted room messaging, room-side agent/subagent/usage views,
subagent steer and stop with gateway receipts, and dark-first room appearance
(backgrounds, effects, per-agent colour and message style).

## Status

Xerxes is a working desktop app on the Hermes Agent engine. Honest state of this tree:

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

## Attribution and licensing

| | |
|---|---|
| Upstream project | [Hermes Agent](https://github.com/NousResearch/hermes-agent) by [Nous Research](https://nousresearch.com) |
| Upstream license | MIT — Copyright (c) 2025 Nous Research |
| This repository | A derivative work, distributed under the same MIT terms |
| Relationship | Unofficial and independent — no affiliation with or endorsement by Nous Research |

Upstream's README and its translations are preserved under
[`docs/upstream/`](docs/upstream/) rather than deleted, and upstream's `LICENSE` is kept
verbatim.

**Names that stay "Hermes", deliberately.** The engine is still the Hermes Agent runtime:
its Python modules (`hermes_cli`, `hermes_agent`, …), the `hermes` CLI launcher, and the
`HERMES_*` environment variables are unchanged. The install and launch paths bind to those names,
so renaming them would break the runtime — and leaving them keeps the origin of this software
visible. Only the *product identity* of the desktop app is Xerxes; see
`apps/desktop/product-identity.cjs`.

**Third-party components.** Fonts and other bundled assets keep their own licenses and ship with
the build under `apps/desktop/public/licenses/`.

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

## Contributing upstream

Fixes to the engine, the agent or the desktop shell itself are generally useful to the original
project. If a change is not group-chat-specific, consider sending it to
[NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) as well.
