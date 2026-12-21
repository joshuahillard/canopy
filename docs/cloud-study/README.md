# Cloud agents study: one page for every cloud agent

Josh asked on 2026-12-20 for a place in Canopy that shows every cloud agent, what each is doing and what the agentic teams are working on, at a glance. Two variants again in the eighth pass. `gen.py` writes `variant-a.html` (Claude); `variant-b.html` with `page-b.css` is Codex's take on the same brief; `study.css` and `page.css` hold study-only layout, `shoot.mjs` takes the screenshots headless (serve the repo root on localhost:8947 first). Colors, type, glass and radii come from `web/src/tokens.css` and `web/src/ui/tokens.css`.

Shots in `shots/`: variant-a and variant-b at 1712x1000 and 2560x1440, dark, scale 1. The shoot script checks for text under 11.5 px and found none. Primary text is `--text` (#eaefeb), secondary lines `--text-2` (#b7c2bb).

## The data behind the mock

The agent names, states, last run times and needs-you counts are real as of Sun 2026-12-20 19:53 ET. They come from the work vault: `20 Outputs/Cloud/<task>/state.json` (last_completed_at), `20 Outputs/Cloud/<task>/needs-josh.json` (items for Josh) and the dated report in the same folder. The five agents marked "starts this week" are the cloud tasks whose Live from date is Mon 2026-12-21 per the cloud health check report. The one-line summaries paraphrase each report; the cadences come from the task notes in `_System/Memory/`. The crew grouping is the study's proposal, not something the tasks carry today.

What Canopy has today: the Home dashboard's Cloud agents widget (GitHub Actions runs, Codex cloud tasks, routine commits in agent-ops, Cursor), the Systems page's cloud cards built from the same reader, and the Inbox's Cloud findings from `needs-josh.json`. None of them shows the Claude cloud scheduled tasks as agents: the Systems page carries a gap card that says "claude.ai routines: no local read path".

Read paths a real build can use, in order of effort:

1. The vault folder `20 Outputs/Cloud/` (state, findings, reports). Already wired for the Inbox through the Work vault connector (`server/connectors/vault/index.mjs`). Gives last run, findings and the report link for every task that has run.
2. The vault repo's `origin/claude/*` and `origin/codex/*` branches: one branch per task, each commit by author "Claude" is one finished run. Gives run history and a running signal (a branch ahead of main that the autocommit job has not merged yet). `server/cloudAgents.mjs` already reads commits this way for agent-ops.
3. The claude.ai remote-trigger API (list, get, list_runs, get_run_log) that the schedule skill uses. Gives schedule, enabled, next run and live run status, but needs the work login's OAuth token, and the tasks live on the work login, not the personal one. Not reachable from Canopy's server today.

Crews need a source. The cheapest is a `crew` field in each task's `state.json` or a small `crews.json` beside `needs-josh.json`, written once by hand.

## Why the shape changed twice

Four passes of a card board went: too basic, cramped, still cramped, then "no context, just a line, noise". Josh paused it and asked for references and whether we had left the design doc. We had: DESIGN.md says no generic dark dashboard, every row looks like a Settings row, and the look is a page of Library Nook, which is built around reading and conversation. A status grid cannot carry the context the agents write.

References weighed: Slack and iMessage thread lists (the sender's last words, reply in place), Linear project updates (a written health paragraph per project), Claude Code routines and Cursor background agents (task list plus transcript), Zapier run history (data in, data out), and Canopy's own Forest and Rings. Josh picked the thread model, for himself alone. The fifth pass showed two thread variants: a thread list beside one open thread, and one reading column of the day. Josh said closer, not it: no visual overview, too much report text, and he wants the team's story, not sixteen speakers. He asked for one variant and iteration from here. The board and thread passes are in this lane's history (a076c76 to 2e974b9).

## The sixth pass: crews tell the story

One page, reading width, under Canopy's page header with its banner and fade.

- Overview. One tile per crew across the top: the crew's name, its agents as Canopy marks lit by state (dimmed before first run, glowing while running), a health word (Needs you with a count, Running, Fine, Starting) and the first sentence of its story. The tile's top edge carries the crew color. A tile scrolls to its story.
- Stories. One section per crew: its marks, name, agent count and next fire time, a Message crew button, then the story in two or three sentences written at crew level (what this crew did today, what it needs from Josh, what changed). Under it, the crew's one question card with Approve and Skip per batch, or one note row with the single action that clears it (Open cloud connectors for the Drive gap, named in two crews because it is one cause).
- Agents. Under each story, one line per agent: mark, name, what it said in at most two lines, the time, and Report, which opens the full report. Agents that start this week are dimmed with their start time. The running agent carries the chat shimmer and its finish time.

The crew story is the new content. In the build it is written by the cloud tasks themselves (a `story` field in a crew's `state.json`, written by the last agent of the crew to finish) or by a small summarizer over the crew's needs-josh items and report heads. The mock's stories were written by hand from the real reports.

- Reuses: `PageHeader` with `nk-banner`, `cg-glass`, the Canopy mark, the ChatSteps approval card (`cg-glass` card with rows and buttons), `Shimmer`, `Segmented`, the Settings row height for agent lines, `Button` and `IconButton`.
- Cost: medium. A new page and route (`?view=cloud`), one server reader over the vault folder plus the `claude/*` branch commits that yields crews, stories, asks and agent lines; a crews file with color and members; Approve, Skip and the note action wired through the connected write gate; Message crew and Report opening a chat or the vault note; the Obsidian routing below. Roughly 10 to 12 files plus tests and an e2e spec.
- Pros: five tiles answer "is anything wrong and where" in one glance; each story reads like a teammate's update, not a log; every ask is one card with its action, no clicks; the agents are still there, two lines each, with the report one click away; nothing here needs the trigger API.
- Cons: the stories need a writer, and a summarizer can misstate a number, so each story should keep its sentences traceable to a report line; a crew with one agent (Releases has two) reads thin; the page is long at 1712 (two screens for five crews) and the tiles are the only way to jump.
- Gotchas: the tile count badge means "things that need you", not agents; a crew with a note but no ask shows the note action in the story, not on the tile; This week needs the branch history, not just the latest report; the Harness crew's story will often be the cause behind other crews' gaps, so it belongs last and the other stories link to it.

## The seventh pass: tiles carry the day, agents fold

Josh's reaction to the sixth pass: the tiles need more, the stories need a change in length, and the agents should collapse. Same page, three changes.

- Tiles. Each tile now carries the health word large (Needs you 4, Running, Fine, Starting), a day strip from 6 am to 8 pm with one tick per run today in the run's state color (the running agent's tick glows), the first sentence of the story, and the crew's next fire time. The marks moved up beside the name. The tile answers where, how bad, when it ran and when it runs again without a scroll.
- Stories. Cut to two sentences: the state and the one thing that needs Josh. Josh said too much report text last pass, so this pass went shorter; the change-since-yesterday line stays out until he asks for it.
- Agents. Folded under a summary row (N agents · last run · next) that opens on a click, native details element. The mock shows Solutions board open and the rest closed. The ask card and the note stay visible above the fold.

The day strip reads from each agent's last_completed_at; This week turns it into seven thin strips or a single week strip, which the branch history provides. Gotcha: three Solutions board runs at 1:37, 1:55 and 1:57 pm land almost on one tick, so the build should stack ticks that fall within 15 minutes and show the count on hover.

## The eighth pass: command center, from Josh's references

Josh rejected the crew-story page outright and sent four references: Nexux Lab's AI agent dashboard case study (light, KPI cards with ring gauges, ranked agents, activity feed, system health), two Dribbble shots (MESH agent OS: KPI strip with sparklines, a live mission graph, an approval queue with Review buttons, a fleet table; AgentOS dark: a node graph of agent cards joined by glowing edges, a right rail with a chart and a task list), and a uxdesign.cc article on dark UI that is behind Cloudflare and could not be read. The common structure across the three screens is what this pass builds: numbers on top, a graph in the middle, approvals at the right, the fleet as a table underneath.

This is the "dashboard" shape DESIGN.md told us to avoid. Josh's references override that line; if he picks one of these, DESIGN.md gets a Cloud agents section that says what a dashboard page looks like in Canopy's skin (glass panels, the page header, Canopy marks, one hairline, no stock imagery).

Both variants share the Canopy skin, the real data, and four parts:

1. KPI strip: Agents live, Runs today, Needs you, Harness lines, each with a seven-day sparkline and one line of context.
2. Crew graph: what each crew reads (Slack, Granola, Linear, ClickUp, GitHub), the five crews with their agents as marks and a health pill, and where their writes land (Work vault, Slack DM, Google Doc, ClickUp, Linear). Edges carry the crew color. The running agent's edge is animated; the Google Doc edge is dashed in the waiting color because Drive is not connected in the cloud, so the gap is visible on the graph itself.
3. Needs you: the seven open items (four board batches, two release-note gaps, one connector), each with its crew and a Review button that opens the item in its crew's thread.
4. Agent fleet: one row per agent with crew, status pill, runs in seven days as a number and bar, success, last, next and Report.

Variant A (Claude, `gen.py`): roomy. The graph and queue fill the first screen at 1712x1000 and the fleet table sits below the fold; everything fits at 2560x1440. Three-column graph with bezier edges in SVG, crews as glass cards.

Variant B (Codex, hand-written HTML): dense. Header collapsed to a strip so KPIs, graph, queue and the whole fleet fit one screen at 1712x1000. The graph lists every agent as its own node between its crew and its destination, which shows all sixteen names at once at the cost of the page header and breathing room.

- Reuses: `PageHeader` with `nk-banner`, `cg-glass`, the Canopy mark, `Segmented`, `Button` and `IconButton`, the Settings row height for fleet rows, `Shimmer` for the running state.
- Cost: medium. The same server reader as before (vault folder plus `claude/*` branch commits) now also yields run counts per agent for the sparklines and the fleet table; a crews file with color, members, sources and destinations; the graph as one React component over SVG; Review opening the crew thread; the Obsidian routing below. Roughly 12 files plus tests and an e2e spec.
- Pros: answers "is anything wrong, where, and what do I do" in the first screen; the graph makes the connector gap visible without a sentence; the fleet table is the parity list Josh asked for in pass one; both variants pass the 11.5 px check.
- Cons: the KPI sparklines need seven days of history, which the branch commits give but the vault folder alone does not; runs per week in the mock are illustrative; a dashboard goes stale-looking fast if the numbers do not move, so the Today and This week toggle matters.
- Gotchas: the graph's sources and destinations must come from the crews file, not be inferred from report text; crews with one agent read thin as hubs; the Review button must open the thread, never approve in place, so the write gate stays in one spot.

## The ninth pass: B with Josh's three changes

Josh picked B, Codex's dense page, with adjustments. He ticked three: bring the Canopy page header back at a reduced height, give the queue air, and give the graph variant A's treatment. The fleet table keeps Codex's wording (Reported, Scheduled, Preview). `gen.py` now writes B; A and Codex's hand-written file are in the lane history (8335482).

- Header: the real `nk-page-header` with its banner at 4.5rem instead of 140px, title, subtitle, the Today and This week control and search. The build adds a compact prop to `PageHeader` for this.
- Graph: hubs are glass cards with the crew name, its agents as marks and a health pill; one node per agent with its mark and state dot; destinations at the right per crew (Work vault, ClickUp and Linear, Slack DM, Google Doc). Edges in the crew color, the running edge animated, the Google Doc edge dashed in the waiting color with "no Drive" on the node.
- Queue: two lines per item (crew and kind above, the ask below), no truncation, one Review button.
- Fit: at 1712x1000 the header, KPIs, graph and queue fill the first screen and the fleet table starts on it with about ten rows visible; the rest scrolls. At 2560x1440 everything fits with room.

## The tenth pass: Codex's critique as the spec

Josh rejected the ninth pass and ticked all three causes offered: the execution looked cheap, Claude's changes had ruined Codex's B, and the dashboard shape itself. Codex reviewed the ninth-pass shot against MESH before its credits ran out and called the problem execution, not shape: the glass washes muddied every surface, the graph nodes read as form controls, everything carried the same weight, density was uncontrolled, the sparklines were decoration, and the repeated Canopy marks should go first. Codex could not build the next pass (workspace out of credits) and Gemini's quota is exhausted until Dec 27, so Josh told Claude to keep going. This pass treats the critique as the spec.

- Surfaces: flat near-black panels (`--surface` on `--bg`), one hairline (`--glass-edge`), no glass, no banner, the background gradient at 7 percent. This departs from DESIGN.md's frosted glass; if Josh picks it, DESIGN.md gets a "dense data page" section that allows flat surfaces where the content is numbers and tables.
- Type: title 14/500, body 13/400, meta 12.5/400, KPI value 34/500 from the existing tokens. Bright text only for values, names and decisions.
- Live run: a contained canvas with the running agent's five steps as distinct nodes (done, running with a glow, next dimmed), then a 6 am to 9 pm strip with one tick per run today colored by crew, and the last five runs with their one-line result. This replaces the sixteen-node graph; the agents are a table, not a diagram.
- Approval queue: seven items, ask first, crew and kind under it, a severity tag, Review.
- Crew strip: five cards with a crew-colored rule, health pill, one line on what the crew did, agent count and next fire time.
- Fleet: sorted needs-you and running first, five rows shown with Show all 16, runs in seven days as a number and a bar against the expected count for the cadence.
- No Canopy marks on the page; crews are identified by color only.

Fit: at 1712x1000 the first screen holds the KPIs, the live run, the queue and the crew strip; the fleet starts below it. At 2560x1440 everything fits.

## The eleventh pass: grouped queue, glass-lite, more color

Josh called the tenth pass close and asked for one more: the queue was too long, the look too flat and dark, and the crew colors too shy.

- Queue: seven rows became three groups, one per crew that needs Josh. Each group has the crew name, a count, one severity, one Review, and its asks as single truncated lines with a crew-colored mark. Same seven asks, about half the height.
- Surfaces: a tinted field (accent at 22 percent top left, violet at 14 percent bottom right, blue at 8 percent mid) under translucent cards with a 16 px blur and a 3.5 percent top light. This is Canopy's glass at lower opacity, so it no longer departs from DESIGN.md.
- Color: KPI values take their sparkline color, status pills carry a 10 percent fill, the done and running steps tint the canvas, crew cards wash from their color at 16 percent, queue groups and fleet crew names use the crew color.

## The twelfth pass: a chart row

Josh called the eleventh pass close and asked for more dashboarding before expanding further. This pass adds a row of four charts under the KPIs and drops the last-five-runs text list under the live run.

- Runs per day: seven stacked bars by crew, 2 px gaps between segments, rounded only at the data end, the day total above each bar, a legend because there are five series.
- Needs you at end of day: one 2 px line in the waiting color with an end marker, recessive gridlines, the headline in the subtitle.
- Outcomes by crew: one segmented bar per crew, reported, needs you and skipped in the status colors, the count at the right.
- When agents run: a 15 by 7 heatmap, hour by weekday, one hue (the accent) stepped by opacity.
- Crew colors moved from the UI tokens to Canopy's chart tokens (`--cc-3`, `--cc-1`, `--cc-4`, `--cc-7`, `--cc-5`), the only five-color set that passed all six checks of the dataviz validator on the dark surface. The old set failed the lightness band and the chroma floor.

The charts are static in the study. The build adds hover tooltips, a table view per chart and a This week filter that drives all four.

## The Obsidian connection

What exists: the Work vault connector (`server/connectors/vault/index.mjs`) reads `20 Outputs/Cloud/needs-josh.json` into Inbox items. It does not know where an agent's markdown should live. Today every cloud task writes its dated report to `20 Outputs/Cloud/<task>/YYYY-MM-DD.md` on a `claude/<task>` branch, and the vault's autocommit job merges only files under `20 Outputs/Daily Agenda/` and `20 Outputs/Cloud/` (`_System/scripts/cloud_merge.py`).

What the build adds:

- A routes file beside the crews file, `20 Outputs/Cloud/routes.json`: task to vault folder. The mock's routes follow the vault's project-first rule (`20 Outputs/Projects/<project>/<document type>/`), with the Morning agenda already landing in `20 Outputs/Daily Agenda/`.
- A route step in the vault connector: after a merge lands a new report in `20 Outputs/Cloud/<task>/`, copy it to the route folder with the `title:` and `aliases:` frontmatter the metadata standard requires, and leave the Cloud copy in place so `needs-josh.json` report links keep working. Canopy runs it on its poll; a vault `obsidian://open?vault=Vault&file=<path>` link opens the filed note.
- Set route from the card writes one line to `routes.json`. That is a write to the vault, so it goes through the connected write gate like every other vault write.
- The connector's status shows "Obsidian connected" when the vault folder resolves and the `obsidian://` handler is registered on this Mac.

Gotchas: the autocommit job owns the Cloud folder, so the route step must never move or delete there, only copy. A route into a project folder that does not exist yet creates it, which the vault rules allow only for the listed document types. The Obsidian mark is a text chip in the mock because the repo carries no official mark for it yet.

## Difference in one line

One variant: the MESH shape on glass-lite surfaces with a chart row, built to Codex's critique, then Josh's asks.
