# Cloud agents study: one page for every cloud agent

Josh asked on 2026-12-20 for a place in Canopy that shows every cloud agent, what each is doing and what the agentic teams are working on, at a glance. Two static variants of the same page. `gen.py` writes `variant-a.html` and `variant-b.html`, `study.css` and `page.css` hold study-only layout, `shoot.mjs` takes the screenshots headless (serve the repo root on localhost:8947 first). Colors, type, glass and radii come from `web/src/tokens.css` and `web/src/ui/tokens.css`.

Shots in `shots/`: variant-a and variant-b at 1712x1000 and 2560x1440, dark, scale 1. The shoot script checks for text under 11.5 px and found none. Primary text is `--text` (#eaefeb), secondary lines `--text-2` (#b7c2bb).

## The data behind the mock

The agent names, states, last run times and needs-you counts are real as of Sun 2026-12-20 19:53 ET. They come from the work vault: `20 Outputs/Cloud/<task>/state.json` (last_completed_at), `20 Outputs/Cloud/<task>/needs-josh.json` (items for Josh) and the dated report in the same folder. The five agents marked "starts this week" are the cloud tasks whose Live from date is Mon 2026-12-21 per the cloud health check report. The one-line summaries paraphrase each report; the cadences come from the task notes in `_System/Memory/`. The crew grouping is the study's proposal, not something the tasks carry today.

What Canopy has today: the Home dashboard's Cloud agents widget (GitHub Actions runs, Codex cloud tasks, routine commits in agent-ops, Cursor), the Systems page's cloud cards built from the same reader, and the Inbox's Cloud findings from `needs-josh.json`. None of them shows the Claude cloud scheduled tasks as agents: the Systems page carries a gap card that says "claude.ai routines: no local read path".

Read paths a real build can use, in order of effort:

1. The vault folder `20 Outputs/Cloud/` (state, findings, reports). Already wired for the Inbox through the Work vault connector (`server/connectors/vault/index.mjs`). Gives last run, findings and the report link for every task that has run.
2. The vault repo's `origin/claude/*` and `origin/codex/*` branches: one branch per task, each commit by author "Claude" is one finished run. Gives run history and a running signal (a branch ahead of main that the autocommit job has not merged yet). `server/cloudAgents.mjs` already reads commits this way for agent-ops.
3. The claude.ai remote-trigger API (list, get, list_runs, get_run_log) that the schedule skill uses. Gives schedule, enabled, next run and live run status, but needs the work login's OAuth token, and the tasks live on the work login, not the personal one. Not reachable from Canopy's server today.

Crews need a source. The cheapest is a `crew` field in each task's `state.json` or a small `crews.json` beside `needs-josh.json`, written once by hand.

## Why the fifth pass changed shape

Four passes of a card board went: too basic, cramped, still cramped, and then "no context, just a line, noise". Josh paused it and asked for references and whether we had left the design doc. We had: DESIGN.md says no generic dark dashboard, every row looks like a Settings row, and the look is a page of Library Nook, which is built around reading and conversation. A status grid cannot carry the context the agents write.

References weighed: Slack and iMessage thread lists (the sender's last words, reply in place), Linear project updates (a written health paragraph per project), Claude Code routines and Cursor background agents (task list plus transcript), Zapier run history (data in, data out), and Canopy's own Forest and Rings. Josh picked the thread model, for himself alone. Both variants below are thread variants. The earlier board variants are in this lane's history (commits a076c76 to 78f2b2f).

In the thread model every cloud agent is a chat thread in Canopy. A run is a message in the agent's own words, taken from its report. A finding is a question card inside the message with the action on each row. Josh's answer is a bubble in the same thread, and the agent's next run replies to it. The message text in both mocks is quoted from the real reports under `20 Outputs/Cloud/`, trimmed.

## Variant A: thread list beside the open thread

The Chats column pattern. A 24 rem list column sits beside the nav: one row per agent grouped under its crew, with the Canopy mark in the crew color, the agent's name, the time of its last message, one line of what it said and a badge when it is waiting on Josh. The open thread fills the rest: a chat head (crew, cadence, last and next run, the vault folder it files to, Open report, Run now, Pause), the messages in Canopy's chat column width, and a composer addressed to that agent. The mock opens Board hygiene audit and shows last Saturday's exchange (three batches, Josh's reply, the agent's confirmation) above today's message with its four batches.

- Reuses: the Chats column rows (`aw-chat-btn`, `aw-chat-title`, `aw-chip`), `Chat.tsx` message layout and `me` bubble, the ChatSteps approval card (`cg-glass` card with rows and buttons), `Composer`, `Shimmer`, the Canopy mark, `cg-glass`.
- Cost: medium. A new page and route (`?view=cloud`) that mounts the existing chat list and chat view against a new "cloud agent" session kind; one server reader that turns each task's reports and needs-josh items into messages and asks (vault folder plus `claude/*` branch commits); Approve and Skip wired to the agent through the connected write gate; a crews file; the Obsidian routing below. Roughly 10 to 12 files plus tests and an e2e spec.
- Pros: context is the agent's own words, read in the surface Canopy already has; the history of what Josh approved and what the agent did with it is in one thread, which no board can show; the list column gives the whole fleet in one glance with the last line from each; nothing here needs the trigger API except Run now and Pause.
- Cons: one thread open at a time, so reading all five crews is a scroll through the list; the list previews truncate at 24 rem; a thread's messages come from reports that were written as documents, so the server has to pick the paragraphs that read as a message (the "## Flagged" and "## Run" sections) and leave the tables to Open report.
- Gotchas: a cloud task reports once per run, so a quiet agent's thread is a list of near-identical messages; collapse repeats into "Same as yesterday" lines. Approve on a batch has to say what write it triggers before it runs. Josh's reply reaches the agent only on its next run unless Run now fires it, which needs the work login's token.

## Variant B: one reading column for the day

No list column. The main pane is one chat-width column of today's messages from every agent, grouped under crew labels in time order: the agent's words, its question card inline, its harness line, and a dimmed one-liner for the agents that start Monday. The nav nests the five crews under Cloud agents with their marks and badges, so a crew is one click. The composer at the bottom addresses all agents, so "hold every board write until Tuesday" is one message. Today and This week sit in a segmented control.

- Reuses: the same message, card, bubble and composer pieces as A, the nav nest (`aw-nav-nest`), `Segmented`.
- Cost: medium, a little under A. No list column and no selected-thread state, but the feed needs a merge of every agent's latest message by time and a "This week" mode that pages by day. Same server reader as A.
- Pros: the whole fleet's day reads top to bottom like a channel digest, with every question card in reach without a click; a crew's health is visible as the length and tone of its section; the all-agents composer is a real control over the fleet.
- Cons: no per-agent history on this page, so "what did I approve last week" needs the agent's thread (a click on its name); long days (five crews, sixteen agents) scroll past two screens at 1712; a busy agent with a long report dominates the column.
- Gotchas: a quiet day with no asks is a column of one-liners, which is fine but needs a "Nothing needs you" line at the top; the all-agents composer must show which agents will read the message before it sends; This week needs the branch commit history, not just the latest report.

## The Obsidian connection

What exists: the Work vault connector (`server/connectors/vault/index.mjs`) reads `20 Outputs/Cloud/needs-josh.json` into Inbox items. It does not know where an agent's markdown should live. Today every cloud task writes its dated report to `20 Outputs/Cloud/<task>/YYYY-MM-DD.md` on a `claude/<task>` branch, and the vault's autocommit job merges only files under `20 Outputs/Daily Agenda/` and `20 Outputs/Cloud/` (`_System/scripts/cloud_merge.py`).

What the build adds:

- A routes file beside the crews file, `20 Outputs/Cloud/routes.json`: task to vault folder. The mock's routes follow the vault's project-first rule (`20 Outputs/Projects/<project>/<document type>/`), with the Morning agenda already landing in `20 Outputs/Daily Agenda/`.
- A route step in the vault connector: after a merge lands a new report in `20 Outputs/Cloud/<task>/`, copy it to the route folder with the `title:` and `aliases:` frontmatter the metadata standard requires, and leave the Cloud copy in place so `needs-josh.json` report links keep working. Canopy runs it on its poll; a vault `obsidian://open?vault=Vault&file=<path>` link opens the filed note.
- Set route from the card writes one line to `routes.json`. That is a write to the vault, so it goes through the connected write gate like every other vault write.
- The connector's status shows "Obsidian connected" when the vault folder resolves and the `obsidian://` handler is registered on this Mac.

Gotchas: the autocommit job owns the Cloud folder, so the route step must never move or delete there, only copy. A route into a project folder that does not exist yet creates it, which the vault rules allow only for the listed document types. The Obsidian mark is a text chip in the mock because the repo carries no official mark for it yet.

## Difference in one line

A is a thread per agent with its full history beside a list of the fleet; B is today's messages from every agent in one reading column with a crew nest in the nav. Same pieces, same cost, A for conversation and history, B for the day at a glance.
