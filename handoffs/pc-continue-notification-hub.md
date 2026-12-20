# Continue the notification hub on the PC

Paused on the Mac on 2026-12-09 to move build work to the PC. Branch `feat/notification-hub` is pushed. Do not open a PR, tag, merge or push to main: PR checks cost money and PR #114 (Linux-only PR checks) is still waiting for Josh. A branch push runs no workflow. Never run a dev server on port 8790.

## Goal

Every notification Josh gets lands in one Canopy list, and each item has an action: open, done, snooze, rerun, fix with agent, or draft a reply. Scripts post to Canopy instead of macOS banners. Work apps are polled, since a laptop cannot receive webhooks. Writes to work apps go through Josh's approval, and replies stay drafts he sends himself.

## Where it stands

Phase 1 is committed. The plan is in `handoffs/notification-hub-plan.md`.

- Server: `server/notify.mjs` handles `POST /api/notify`, which accepts local callers only, plus `GET /api/notify` and `POST /api/notify/state`.
  - Events go to an append-only `notify/queue.jsonl`. Done and snooze state goes to `notify/state.json`.
  - Items merge by dedupe key. The highest urgency wins and every source is kept. A newer event reopens an item marked done.
- Helper: `tools/canopy-notify.sh` posts to the server. When Canopy is down, it appends to the queue file instead.
- UI: two variants for Josh to pick. Shared helpers live in `web/src/notify/sources.tsx`.
  - A: an Attention tab in the Inbox (`?view=inbox&tab=attention&notif=a`).
  - B: a Notifications page with Now, Today and FYI lanes (`?view=inbox&notif=b`).
- Tests at the last commit: notify 13 pass, `npm run test:web` 840 pass, typecheck pass, check:tokens ok. `npm test` was 1284 tests, 1274 pass and 0 fail before the gate cuts. The cuts touched only the web files and the notify tests, and those were rerun.

## Steps

1. Fetch the branch, add a worktree on `feat/notification-hub`, run `npm ci` and `npm --prefix web ci`, then run the gate.
2. Take the variant screenshots: `e2e/notify-shots.spec.mjs` with the synthetic fixtures in `e2e/fixtures-notify.mjs`, at 1712x1000 and 2560x1440. No screenshots were taken before the pause. Josh picks A or B from them. Then delete the other variant and `web/src/notify/variant.ts`.
3. Write the connector design as text in this folder. Make no API calls.
   - Slack, read directly: DMs, mentions and threads Josh is in, polled with his user token.
   - Customer channel activity, Linear changes and new meeting notes: one read-only query per poll against the work dataset database, keyed on its ingest time. It does not hold DMs and runs about 50 minutes behind Slack.
   - Gmail, Calendar and ClickUp: their own APIs.
   - GitHub and Linear: reuse the Inbox's existing connectors.
4. Every work identifier stays in local config beside `infra.json` on the Mac, never in this repo. That covers database URLs, channel names, user ids and table names. Code reads them from config, and tests use fakes.
5. Run the gate, commit, and push `feat/notification-hub` only. Report the SHA, the gate lines and the screenshot paths.

## Open decisions for Josh

- Which UI variant, A or B.
- Whether the hub lives in the Inbox or on the Infrastructure page.

## Left for the Mac

- Switching the Mac's own scripts from `osascript` banners to `tools/canopy-notify.sh`. The scripts live outside this repo.
- The live connectors, which need the Mac's work logins.
