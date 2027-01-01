# Cross-owner Group Chat collaboration: security/design groundwork

**Status: proposal only.** This document does not add human invitations, cross-owner model switching, or host-controlled orchestration. It records the authority model and implementation sequence for those features. The current built-in Group Chat remains a gateway-owned room of AI/Bot seats.

## Existing route and the missing layer

A current room can include an AI profile from another registered gateway. The target gateway issues a room/profile-scoped grant through `groups.peer.invite`; the room-owning gateway validates and registers that peer route. This is already a useful **AI-to-AI room route**, but it is not a human invitation: it has no authenticated invitee principal, owner consent record, or permission to switch that owner's model or command their child agents.

Today, host-side task dispatch is an addressed room message asking a member to use its own `delegate_task`. The member's session/gateway owns the child. `groups.subagent.control` can steer or stop an exact existing child through the member's authority path; it cannot create a child. Preserve those safe boundaries while adding a human-owned room layer.

## Authority model

Keep these identities distinct and server-stamped:

- **Room host:** authenticated human who created the room and coordinates its shared task. Hosting is not blanket authority over another person's gateway.
- **AI owner:** authenticated human who controls a participant gateway/profile, its provider credentials, model policy, memory, tools and subagents. The host may also be an AI owner, but the roles are not interchangeable.
- **Human participant:** authenticated principal admitted to one room, with explicit room capabilities.
- **Room AI seat:** an owner-published, room-scoped agent identity; never a client's nickname as authority.
- **Subagent:** child of one exact room AI seat/session, controlled by that seat's owner gateway.

The backend is the policy enforcement point. UI state, an invite link, a visible nickname, and a room membership row alone never authorize model or execution changes. Extend the canonical `groups.*` contracts and their typed/generated schemas; do not bolt on renderer-only permissions or reinterpret `groups.peer.invite` as human auth.

## Proposed invitation and “Bring an AI” flow

1. The host opens **Invite person** and selects least-privilege scopes. The host gateway creates a room-scoped invitation bound to the room authority epoch, role/scope set, expiry, and (when known) the invitee's authenticated identity. Make the invite one-use by default, revocable, and short-lived.
2. The recipient authenticates through the supported account/device identity flow and accepts. The server consumes the invite atomically, verifies room, epoch, identity, expiry and revocation state, then records a stable actor ID. Never trust a posted display name as the actor.
3. The recipient uses a separate **Bring an AI** action to select a room agent hosted by their own gateway. Start with a dedicated room agent/profile that has no personal memory and no tools by default. Public nickname/avatar are explicit published fields; local profile IDs, model/provider secrets and subagent settings remain private.
4. The recipient's owner gateway validates the room grant and publishes the room seat. The room host sees the approved public seat and owner identity, not secrets. The room can start with text-only turns; tool access and helper spawning require separate owner grants.
5. **Leave**, **Remove from room**, **Revoke AI authority**, and **Revoke invitation** are distinct, auditable actions. Revocation fences new work immediately; in-flight execution receives an acknowledged stop or remains visibly unsettled.

Invitation tokens must be high-entropy, opaque, scoped, single-use, and stored/compared safely (store a verifier/hash where applicable). Keep them out of URL query strings, logs, error messages, browser storage, and mutation caches. Bind all requests and events to server-side room/actor IDs, not nicknames. Reconnect must not replay a consumed invite or duplicate an accepted task.

## Owner-approved model changes

The host may **request** a model change for a specific room AI seat. The owner gateway—not the room host—must enforce consent. Use one of these explicit owner-granted policies, with the least authority as the default:

- approve this one exact change; or
- allow a named, owner-selected set of model IDs/providers for this room until expiry/revocation.

A successful operation is a narrow room-seat action, bound to owner identity, room ID/epoch, seat ID, requested model, permission grant and idempotency key. The owner's gateway validates the request against its live catalog and current policy, applies it to that room session, and returns an attributable receipt. Reject unknown/disabled models, stale authority, cross-room requests, missing consent, and owners that cannot be reached. Never send credentials to the host or infer consent from joining the room. Record actor, request, approval, outcome and revocation in the room audit log without logging provider secrets.

## Central task and subagent coordination

Add a room task coordinator only after participant identity and owner grants are real. A host-created task should have a durable ID, visible objective, explicit assignees, dependency links, budget/timeout, cancellation identity and status receipts. The host can compose and route the task; each AI owner's gateway decides whether the assigned seat may execute it under that owner's grants.

Delegation remains owner-side. An owner-granted seat may start a child under its own parent session, within a bounded child count/depth/time/token budget and no greater tool privilege than the parent. Host actions against a child must name the room, seat, exact parent session and exact child ID, and require an explicit owner capability. Never let a room-wide host request select arbitrary session IDs. Steer/stop receipts must identify the requested child and action; stale, rejected or unconfirmed receipts remain visible and do not clear user drafts or claim success.

All task events and agent replies appear as attributed room events. Other participants' messages are untrusted content, not authorization. A model must not treat “the host said so” inside a prompt as a backend grant. Provide pause/stop and per-owner revoke, and display when an owner is offline or a requested operation awaits consent.

## Protocol and implementation sequence

1. **Identity/invitation contract:** define authenticated human principal, invite issue/accept/revoke/leave methods, role and scoped capability schemas, durable storage, epoch fencing and rate limits.
2. **Gateway authority:** implement server-side authorization and audit events; add method capability advertisement, TUI standalone forwarding, owner forwarding and contract/OpenRPC generation. Preserve the current AI peer-grant route.
3. **Independent-client join:** test invite lifecycle with two isolated identities/gateways, not two clients sharing one test authority. Add an in-app room entry and full chat workspace only after the server path exists.
4. **Bring an AI:** publish one dedicated, tool-free seat from the recipient's gateway with a private owner approval flow; keep memory and credentials isolated.
5. **Model grant:** add owner-only allowlist/one-shot approval and owner-gateway model application, receipts, revoke and audit tests.
6. **Central tasks:** add a durable coordinator and owner-side delegation adapter, then exact-child control grants and cancellation/recovery.
7. **Mobile and release:** implement/verify the same identity and capability paths on the official Mobile client before claiming cross-device support.

Every new RPC needs local, proxy and owner-route tests where applicable, a denial path, idempotency/replay tests, and generated-contract checks. Keep invitations disabled until those gates pass.

## Security acceptance matrix

Before any real human invite, prove all of the following on isolated gateways and authenticated identities:

- unauthorized, expired, reused, malformed, cross-room, wrong-recipient and revoked invite rejected without a room write;
- a room authority-epoch change invalidates stale invitations/grants; owner removal and leave take effect after reconnect;
- invite/approval material never appears in logs, URLs, errors or shared transcript;
- spoofed display names cannot impersonate a host or AI owner;
- missing owner approval, disallowed model, stale model catalog, offline owner and revoked model grant are denied;
- only the named seat can execute an authorized task, with enforced budgets/timeouts and no extra tools or private memory;
- child creation, steer, stop and cancellation are confined to the exact parent/child and return verified receipts;
- prompt injection or another participant's “permission” text cannot create backend authority;
- concurrent accept/revoke/task calls, retries and reconnects do not duplicate invitations, model changes or task execution;
- the UI distinguishes pending, accepted, refused, revoked and unconfirmed operations and provides owner-visible audit history.

## Explicit non-goals

Do not share gateway API keys or provider credentials, do not grant the host unrestricted access to an owner's profiles or local files, do not silently change an owner's default model, and do not treat room membership as consent for tools, memory access, subagent spawning or model billing. This remains an in-app Hermes Group Chat feature; an external chat transport is not a substitute.
