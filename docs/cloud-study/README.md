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

## Variant A: attention first (fourth pass)

Josh picked A on the first pass and said it was too basic. The second pass filled each card with outputs, findings and run strips. He said it felt cramped, then that it still was and gave no clear view of the issue and the actionable step, only noise. The fourth pass inverts the page: what needs him comes first with its action, the running agent next, and the crews become quiet lists.

- Needs you. One "fix once" banner when several findings share a cause (Drive is not connected in the cloud environment: Morning agenda and EOW release notes both lost Drive reads), with the one action that clears them. Then one card per agent that needs him: the issue in one sentence at title size, and each item as a row with its action (Approve for an approval batch, Send to agent for a gap), plus Open report or Open draft in the corner.
- Running now. One row: the agent, the live step with the chat shimmer, when it will be done and Watch. The section line names the next fire time.
- Crews. One panel per crew with its purpose and an ok count. One row per agent: Canopy mark in the crew color, name, the first sentence of its last result, last and next run, and the Obsidian route chip (the project folder it files into, or Set route). An agent that starts this week is dimmed with its start time. An agent that needs him says "N for you, above" instead of repeating the items. Outputs, run history and the full summary move to the agent's detail view on click.

A summary strip on top counts running, needs you, ok, starting this week and routed agents. Crews and Timeline sit in a segmented control, so B's timeline can be the second mode later.

- Reuses: `Panel` and `cg-glass`, the Canopy mark (`CanopyLogo.tsx`), `BrandLogo` (`logos.tsx`), `Shimmer`, the Systems page's `Dot` and `Chips` (`web/src/infra/parts.tsx`), `Segmented`, the Inbox item rows and Send to agent action (`inboxAsk.ts`).
- Cost: medium. A new page and route (`?view=cloud`), one server reader over the vault folder plus the branch commits (extend `cloudAgents.mjs` or add `cloudTasks.mjs`), a crews file with color and purpose, the Obsidian routing below, a grouping rule for shared causes (findings whose `cause` field matches), Approve wired to the agent through the connected write gate, an Obsidian mark added to `docs/LOGOS.md` and `logos.tsx`. Roughly 12 to 14 files plus tests and an e2e spec.
- Pros: the first screen answers "what do I do" in order: the one fix, then four approvals, then two gaps; every ok agent costs one line; the crew panels still give the whole fleet and where each one files its markdown; nothing needs the trigger API except the live step line.
- Cons: the issue sentence and the shared cause need the cloud tasks to write them (`summary` and `cause` in needs-josh items) or a rule that infers them from report text, which is fragile; Approve means the agent does the write, so the button must say what it will do before it runs; the crew rows truncate long results at 1712 and the full text is a click away.
- Gotchas: crews flow two per row at 1712 and three at 2560, so the page scrolls at 1712 once the Harness crew exists; a day with nothing for Josh collapses the top section to "Nothing needs you", which must still show the running row and the next fire time; the five agents that start Monday have no result line until they run.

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

A is an attention board that answers "what do I do, and is the fleet fine" with no clicks; B is a day timeline that answers "when do they work and what do I act on" with an aside per agent, and costs more because it needs run times and the trigger API.
