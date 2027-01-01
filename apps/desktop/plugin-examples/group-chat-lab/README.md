# Group Chats (Desktop plugin)

This is the working room entry point—not an inspector-only Lab. The **Group Chats** sidebar page lists rooms; **Open chat** opens a native Desktop workspace tab with the room transcript, composer, top options, and member nicklist. The in-page workspace fallback is used only when the installed Desktop build lacks `host.openWorkspace`.

The **Subagents** view lists existing child agents for seated local members. Ask the room agent in the conversation to delegate using its normal Hermes subagent tool; this plugin does not invent a separate spawn API. **Steer** targets one exact child, and **Stop** requires a second confirmation. The gateway verifies that the member is seated and locally owned. Controls and usage are hidden unless the active gateway advertises `groups.member.observe` / `groups.subagent.control`; legacy gateways will therefore show only what they can actually perform.

Usage is shown per member. Missing token counters stay “Not reported”; cost is labeled provider-reported, estimated, or unavailable, never fabricated.

## Install

Copy `plugin.js` to `$HERMES_HOME/desktop-plugins/group-chat-lab/plugin.js`. Standalone Desktop plugins are watched and hot-reloaded. This UI-only plugin needs no gateway restart, but the gateway must already implement and advertise the member observation/control methods before those views can work.

## API requirements

The room page uses `groups.capabilities`, `groups.list[_all]`, `groups.state`, `groups.log`, and `groups.send`. Usage/subagents require `groups.member.observe`; exact-child control requires `groups.subagent.control`. The gateway implementation scopes both methods to the seated local member’s exact session, then delegates to existing session usage/subagent APIs. Missing capability is shown as unavailable instead of being guessed or emulated.
