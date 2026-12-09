# Notification hub phase 1, final plan

Why: merged. Crew plan A won on server rigor (sources[] merge, PIPE_BUF-safe single-write appends, exact path match, 403 test with a proxied header, fallback test with the server down). Crew plan B won on the UI path (Inbox route reuse, reopen-on-newer-event, highest urgency wins). Dropped from both: queue compaction (phase 2), seen.mjs reuse (done and snooze do not fit it).

## Contract (written by the foreman before dispatch)
- web/src/notify/types.ts: Urgency, NotifyAction, NotifyItem, NotifyList.
- web/src/notify/api.ts: getNotifications(), setNotifyState(), useNotifications() poll.
- web/src/notify/variant.ts: notifVariant() reads ?notif=a|b (temporary switch).
- e2e/fixtures-notify.mjs: synthetic NotifyList for screenshots.

## Server (builder 1)
- server/notify.mjs createNotify({ queueFile, stateFile, now }) -> { handle, list, append }.
- Files: <dataDir>/../notify/queue.jsonl (append-only JSONL) and <dataDir>/../notify/state.json (writeAtomic).
- POST /api/notify (local only, 403 "Run actions on the PC that runs Canopy."), GET /api/notify, POST /api/notify/state (local only).
- normalize: source+title required, urgency now|today|fyi default today, dedupeKey default link or source:sourceId, caps title 200 body 1500 line 3500 bytes, link http/https/file only, actions whitelist.
- list: group by dedupeKey, newest createdAt wins for text, highest urgency wins, sources[] union, drop expired, done (unless a newer event arrived after done), snoozed until passes. Sort urgency then newest.
- Appends: one write per line with O_APPEND, endLine repair, serialized chain.
- tools/canopy-notify.sh: flags, JSON via python3 json.dumps, curl -m 2 to 127.0.0.1:${CANOPY_PORT:-8790}, else append to queue resolved from CANOPY_NOTIFY_QUEUE, dirname(CANOPY_DATA), CANOPY_DATA_ROOT, app folder, CanopyData.
- Tests in /tmp/agent-scratch only: server/notify.test.mjs, server/notifyHelper.test.mjs.

## UI (builders 2 and 3, screenshots by light)
- Variant A: ?view=inbox&tab=attention&notif=a. Attention tab first in the Inbox source switch, list of NotifyItems with urgency cues, detail pane with actions and snooze.
- Variant B: ?view=inbox&notif=b renders a Notifications page with Now, Today, FYI lanes; nav label reads Notifications.
- Rows carry data-notif-row, open detail carries data-notif-detail. Shots by Playwright with page.route mocks.

## Connector plan (worker): text only, no API calls.
