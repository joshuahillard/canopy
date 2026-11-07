# Forest

Goal: a team or org runs one Forest. The host owner sets the team's instructions. Members join with an invite, see who is working on what, plan together, comment and share context. Every member's agents load the team context. Full multiplayer (shared chats, steering each other's agents) comes later on the same host.

Everything here is Canopy's own code. No Tailscale, no third-party relay, no new npm dependency.

## Shape

- Host: a separate Node process, `node server/forest/host.mjs`, default port 8791. Its own data folder (`CANOPY_FOREST_DATA`, default `<dataRoot>/forest`). It never runs agents and never reads a member's files.
- Member link: the member's own Canopy server talks to the host. The browser only talks to the local Canopy (`/api/forest/*`), so the member token never reaches the page.
- Network: members always connect outbound to the host over HTTP(S). The host needs one reachable address (LAN name for testing, a public address later). A Canopy relay for hosts behind NAT is a later phase.

## Host data (JSON files, atomic writes with a .bak, Node built-ins only)

- `org.json`: `{ id, name, instructions, createdAt, updatedAt }`. `instructions` is markdown the owner writes.
- `members.json`: `[{ id, name, role, tokenHash, joinedAt, lastSeen }]`. Roles: `owner`, `admin`, `member`, `viewer`. Tokens are 32 random bytes base64url; only a sha256 hash is stored.
- `invites.json`: `[{ id, codeHash, role, expiresAt, usesLeft, createdBy }]`. Default 7 days, 1 use.
- `plans.json`: `[{ id, title, body, status, ownerId, assignees, links, createdAt, updatedAt }]`. Status: `idea`, `planned`, `doing`, `blocked`, `done`. `links` are session refs `{ memberId, sessionId, title }`.
- `comments.jsonl`: `{ id, planId, authorId, text, ts }`, append only.
- Activity: each member's latest shared-session snapshot, kept in memory and in `activity.json` so a restart shows the last known state.

## Permissions

| Action | owner | admin | member | viewer |
|---|---|---|---|---|
| Edit org name and instructions | yes | yes | no | no |
| Create invites, change roles, remove members | yes | yes (not owners) | no | no |
| Create and edit plans, link sessions | yes | yes | yes | no |
| Comment and post ideas | yes | yes | yes | yes |
| Push own activity | yes | yes | yes | no |
| Read everything on the host | yes | yes | yes | yes |

## Host API (all JSON, `Authorization: Bearer <member token>` except join)

- `POST /v1/join` `{ code, name }` -> `{ member, token, org }`. Invalid or expired code: 403.
- `GET /v1/state` -> `{ org, me, members (no hashes), plans, comments, activity }`. ETag supported.
- `GET /v1/stream` SSE: `state` on connect, then `change` `{ kind, item }` on each write. 25 s comment ping.
- `PUT /v1/org` `{ name?, instructions? }`.
- `POST /v1/invites` `{ role, days?, uses? }` -> `{ code, joinUrl }`. `GET /v1/invites`, `DELETE /v1/invites/:id`.
- `PATCH /v1/members/:id` `{ role }`, `DELETE /v1/members/:id`.
- `POST /v1/plans`, `PATCH /v1/plans/:id`, `DELETE /v1/plans/:id` (owner of the plan, admin, owner).
- `POST /v1/plans/:id/comments` `{ text }`.
- `PUT /v1/activity` `{ sessions: [{ sessionId, project, title, status, tool, prompt, agent, updatedAt }] }` replaces the caller's snapshot. Max 50 sessions, strings clipped to 300 chars.
- `GET /v1/context` -> `text/markdown`: org instructions, then open plans with owners and status. This is what agents load.
- `GET /healthz` -> `{ ok: true }` with no auth.

Limits: body max 256 KB, 120 writes per member per minute (429), constant-time token compare, no CORS (server-to-server only).

CLI: `node server/forest/host.mjs init --name "<org>" --owner "<name>"` creates the org and prints the owner token and a first admin invite code. `node server/forest/host.mjs invite --role member` prints a code. Plain `node server/forest/host.mjs` serves.

## Member side (in the local Canopy)

- `forest.json` beside `projects.json`: `{ hostUrl, token, memberId, orgName, shareProjects: [] }`. Mode 0600. Nothing is shared until a project is in `shareProjects`.
- Local routes under `/api/forest`, behind the normal Canopy access check:
  - `GET /api/forest` -> link status plus the last host state (or `{ linked: false }`).
  - `POST /api/forest/join` `{ hostUrl, code, name }`, `DELETE /api/forest` (leave: deletes `forest.json` after a .bak).
  - `PUT /api/forest/share` `{ projects }`.
  - Pass-through for plans, comments, org and invites to the host with the stored token.
  - `GET /api/forest/context` -> the host's `/v1/context` text, cached 60 s, last good copy kept on disk for offline.
- Activity push: on hook events for sessions whose project is in `shareProjects`, send the slim session list to `PUT /v1/activity`, debounced to once per 5 s. Only title, status, current tool name, the first 300 chars of the last prompt, agent and project leave the machine. No tool input, no replies, no file contents.
- Host stream: one SSE connection to `/v1/stream` with backoff (1 s to 60 s). The local UI polls `GET /api/forest` every 3 s in v1.

## Agents load the team context

`tools/forest_context.py` prints `/api/forest/context` from the local Canopy. `tools/install_hooks.py` adds it as a SessionStart command hook for Claude Code, so every new session starts with the team instructions and open plans. It prints nothing and exits 0 when Canopy is down or no team is linked. Codex and Cursor hook support for SessionStart context is not checked yet.

## Surface

The Forest view starts as two static variants (screenshots at 1712x1000 and 2560x1440) in `docs/forest-study/`. Josh picks one before the real build. Both must look like Canopy's own surface, not MonoCode's: see `docs/surface-study` on the docs/own-surface-study lane.

The view shows two things first: what each person (and their agents) is doing now, and the team's plans with status. Instructions, invites and members sit in a side sheet for owners and admins.

## Later phases

1. Canopy relay: hosts behind NAT, member-to-member presence without a public address.
2. Multiplayer: shared chats on the host, watch then steer with the owner's approval, per-chat roles.
3. Context packs: skills, prompts and rules versioned on the host, synced into each member's harness.
4. Hosted service: SSO, audit log, retention settings.
