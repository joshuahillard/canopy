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

## Variant A: crews of cards (third pass)

Josh picked A on the first pass and said it was too basic. The second pass gave each card and crew more to say. He then said it felt cramped and asked for an Obsidian connection that routes each agent's markdown to the right place. The third pass opens the layout up (3 columns at 1712, 5 at 2560, 1 rem card padding, the cadence moved out of the title row into the footer) and adds a vault route row to every card.

- Each crew header carries its agents as small Canopy marks in the crew's color (lit, dimmed when they have not started, glowing when running), the crew's purpose in one line, a "for you" count and a strip of today's runs on a 6 am to 10 pm axis with a now line. The axis labels sit once above the first crew.
- Each card opens with the Canopy mark in the crew color, the name and a state chip. Then one line: what it did, or for a running agent the live step with the shimmer the chat uses ("Reading #fde-asks-digest-test for today's post · step 14 · 3 min in").
- A row of where the work landed, with the official brand marks from `web/src/logos.tsx` (GitHub, Linear, Google, Zendesk) and text chips for Slack, ClickUp and Inbox, which have no mark in the repo yet.
- Vault route: an Obsidian chip with the vault folder this agent's markdown is filed into, tinted in the crew color, and an Open button (`obsidian://open`). An agent with no route yet shows its default `20 Outputs/Cloud/<task>` folder dashed with a Set route button. The summary strip counts routed agents.
- For you: the agent's findings inline, two rows with a Send to agent button each and a "+N more in Inbox" line. Harness notes on an ok agent show the same way under "Noted".
- Footer: the 14-cell run strip, then cadence, last and next run on one line.

A summary strip on top counts running, needs you, ok and starting this week. Crews and Timeline sit in a segmented control, so B's timeline can be the second mode later.

- Reuses: `Panel` and `cg-glass`, the Canopy mark (`CanopyLogo.tsx`), `BrandLogo` (`logos.tsx`), `Shimmer`, the Systems page's `Dot`, `Strip` and `Chips` (`web/src/infra/parts.tsx`), `Segmented`, the Inbox item rows and Send to agent action (`inboxAsk.ts`).
- Cost: medium. A new page and route (`?view=cloud`), one server reader over the vault folder plus the branch commits (extend `cloudAgents.mjs` or add `cloudTasks.mjs`), a crews file with color and purpose, the Obsidian routing below, Slack, ClickUp and Obsidian marks added to `docs/LOGOS.md` and `logos.tsx`, CSS for the card grid. Roughly 12 to 14 files plus tests and an e2e spec.
- Pros: every agent, its state, what it did, where it landed and what it needs from Josh are on one screen with no clicks; the two agents that need him stand out by chip, badge and crew count; the crew strips give the day's shape without a separate timeline.
- Cons: taller cards, so at 1712x1000 the page scrolls to reach Releases and Harness (2560x1440 shows all five crews); the one-line summary and the outputs row have to be written by each cloud task (a `summary` and `outputs` field in state.json) or derived from the report, which is fragile; the live step line needs the run log from the trigger API, which Canopy cannot read today, so a running card would show only "Running now" until that exists.
- Gotchas: the grid is three columns at 1712 and five at 2560, so a crew of four leaves one empty slot on the big screen; a phone layout needs one column. Cards in one crew row share a height, so a short card (One-on-one owed) carries empty space under its line. The run strip has no history for the five tasks that start Monday. Codex cloud tasks have no rows yet, so the page carries an honest "none yet" line rather than an empty crew.

## The Obsidian connection

What exists: the Work vault connector (`server/connectors/vault/index.mjs`) reads `20 Outputs/Cloud/needs-josh.json` into Inbox items. It does not know where an agent's markdown should live. Today every cloud task writes its dated report to `20 Outputs/Cloud/<task>/YYYY-MM-DD.md` on a `claude/<task>` branch, and the vault's autocommit job merges only files under `20 Outputs/Daily Agenda/` and `20 Outputs/Cloud/` (`_System/scripts/cloud_merge.py`).

What the build adds:

- A routes file beside the crews file, `20 Outputs/Cloud/routes.json`: task to vault folder. The mock's routes follow the vault's project-first rule (`20 Outputs/Projects/<project>/<document type>/`), with the Morning agenda already landing in `20 Outputs/Daily Agenda/`.
- A route step in the vault connector: after a merge lands a new report in `20 Outputs/Cloud/<task>/`, copy it to the route folder with the `title:` and `aliases:` frontmatter the metadata standard requires, and leave the Cloud copy in place so `needs-josh.json` report links keep working. Canopy runs it on its poll; a vault `obsidian://open?vault=Vault&file=<path>` link opens the filed note.
- Set route from the card writes one line to `routes.json`. That is a write to the vault, so it goes through the connected write gate like every other vault write.
- The connector's status shows "Obsidian connected" when the vault folder resolves and the `obsidian://` handler is registered on this Mac.

Gotchas: the autocommit job owns the Cloud folder, so the route step must never move or delete there, only copy. A route into a project folder that does not exist yet creates it, which the vault rules allow only for the listed document types. The Obsidian mark is a text chip in the mock because the repo carries no official mark for it yet.

## Variant B: timeline rows and a detail aside

One row per agent, grouped by crew, on a 6 am to 10 pm timeline of today with a now line. A finished run is a block at its time, colored by its outcome; the running health check is a glowing block at the now line; an agent that starts Monday shows a dashed "starts Mon 8:00 am" chip at the right edge. A Next up panel under the timeline lists the next five fire times. The right aside shows the selected agent: what it did, its needs-you items with a Send to agent button each, harness notes, and Open report, Run now and Pause.

- Reuses: the Systems page split (`ifr-a-split`, `ifr-pane`), `Dot`, `Strip`, the Inbox item rows and their Send to agent action (`inboxAsk.ts`), `cg-glass`, `Segmented`.
- Cost: higher. Everything in A plus the timeline component (positioning, a now line that ticks, day paging), run start and end times per run (the branch commit gives the end; the start needs the report's "Run HH:MM ET" heading or the trigger API), and the aside's actions, which need the remote-trigger API for Run now and Pause.
- Pros: shows when the crews work and that most of today's work happened in one 1:30 pm wave; the running agent is visible at the now line; the aside turns a finding into an action without leaving the page; the Next up list answers "what happens next" directly.
- Cons: the one-line "what it did" moves into the aside, so it takes a click per agent; a 10-minute run is a sliver, so blocks need a minimum width and lose their label; short runs that follow each other overlap (the two health check runs tonight); a day with no runs (a weekend morning) is an empty grid.
- Gotchas: run start times are not in state.json today. Run now and Pause need the work login's token in Canopy, which does not exist yet; without it those two buttons would have to be hidden. The timeline is today only, so a weekly agent (EOW release notes on Friday) shows as an empty row most days.

## Difference in one line

A is a crew board that answers "what is each agent doing" at a glance with no clicks; B is a day timeline that answers "when do they work and what do I act on" with an aside per agent, and costs more because it needs run times and the trigger API.
