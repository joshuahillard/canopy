Status 2026-11-22: parked. Kept as a record; not scheduled.

# The responsibility ledger: Canopy as company infrastructure

Josh, 2026-11-08: the point of the project is infrastructure. Turn what Canopy records into databases, connect the tissue between teams, and drive organizational change. No one is aligned on anything. The tool exists to make it impossible to not be responsible, or to make it explicitly clear who is responsible.

Users: a whole company (decision 2026-11-07). Forest is the team layer today (org, roles, invites, plans, comments, activity; `docs/forest.md`).

## What Canopy already captures, and where it sits

| Fact | Where today | Who sees it |
|---|---|---|
| Every agent session: start, end, model, cwd, host, title | `events/YYYY-MM-DD.jsonl` on the member's machine, `sessions/` logs | the member |
| Every tool call, approval, permission answer, stop | same event files | the member |
| Tokens, cost, active minutes per day, hour, session, model, project | `usage-cache.json`, `/api/usage/facts` | the member |
| Commits per repo and day | git, read by the dashboard | the member |
| Projects and which repo or vault area a chat touched | `projects.json`, the content-project rule in DASH-V2 | the member |
| Plans with owner, assignees, status, links to sessions; comments; who is online and what they are on | Forest host JSON files | the team |
| Tickets and PRs from GitHub, Linear, ClickUp | Inbox and Board connectors, live reads | the member |

Everything is JSON files per person. Nothing joins across people except the Forest snapshot. There is no query layer and no history of who owned what.

## The one idea

Responsibility is a record, not a feeling. A record has exactly one owner, a state, a due point, and evidence. Canopy is the only tool in the company that produces the evidence by itself: the chat that did the work, the approval that let it run, the commit and PR it produced, the time it took. So the ledger is derived from work as it happens, not typed into a tracker after the fact. A thing without an owner is visible to everyone as unowned until someone takes it. A blocked thing names the person it waits on. That is the whole mechanism; the UI only shows the ledger.

## Data model (entities and the rules that make responsibility explicit)

- Person: id, name, role, machines, git identities (author emails), connector identities (GitHub login, Linear id). One person per human; identities map to it.
- Team: id, name, members, lead. A person can be in several teams.
- Project: content project (repo or vault area), teams that own it, machines and folders per member.
- Commitment: id, title, owner (exactly one person, required), team, project, due, state (idea, planned, doing, blocked, done, dropped), definition of done, created by, created at. Today's Forest plan, with owner made mandatory and "assignees" demoted to helpers.
- Evidence: session, commit, PR, approval, automation run, document. Each has person, time, project, and a link to the commitment it served. Linked automatically by project plus time window plus branch name, or by hand from the chat menu.
- Decision: text, decided by, at, in which chat or comment, affects which commitments. Extracted from approvals (who said yes to what) and from chat summaries the agent writes at Stop.
- Blocker: commitment, waits on person (required), since, reason, cleared at.
- Handoff: commitment moved from one owner to another, when, why. Ownership never goes to nobody.

Invariants the host enforces, not the UI: every commitment has one owner; every blocker names a person; a done commitment has at least one evidence row or an explicit "no evidence" note by the owner; a dropped commitment has a reason.

## Storage options

| Option | What | Pros | Cons | Scale |
|---|---|---|---|---|
| A. Files as today, plus a derived SQLite per host | Members keep JSONL; the Forest host projects what members send into one SQLite file (Node 24 ships `node:sqlite`, no dependency) | No new infrastructure; Josh builds every piece; one file to back up; SQL for the ledger pages | Experimental module flag in Node 24; one host process writes | A company on one host, tens of members, millions of events |
| B. Event-sourced host with projections | Members push append-only facts; the host stores the event log and rebuilds tables from it | Same pattern Canopy uses locally (`reduce.mjs`); full history and replay; audit by construction | Projection code to maintain; schema changes mean a replay | Same as A, grows to Postgres by swapping the projection store |
| C. Postgres from day one | A shared database, members write through the host API | Mature tooling, reports, BI | A server to run and secure; not Josh-built; the Postgres 17 migration is already a blocked plan on the board | Many hosts, thousands of members |

Pick: B on A's storage. Append-only event log on the host, SQLite projections, replace SQLite with Postgres when a second host appears. It is the architecture Canopy already has on each machine, lifted one level.

## The tissue between teams: what crosses the wire

Members send facts, never content. The host never reads a member's files (kept from `docs/forest.md`), and the join screen says so.

Per event: person id, host, session id, project, time, kind (session start or end, tool name and count, approval given or denied, commit sha and branch, PR number and state, automation run, plan link), model, tokens and cost. No prompts, no file contents, no transcripts. A member can open their own ledger before anyone else sees it (trust first).

Identity mapping is the hard part: one person has a machine user, several git emails, a GitHub login, a Linear id. The host holds the mapping; the member confirms it once at join.

## Driving organizational change: the pages the ledger makes possible

1. Who owns what. Per team: every commitment with its owner and state; unowned work at the top in amber; nothing hides.
2. Blockers by person. Who is waiting on whom, for how long. The person being waited on sees it first on their own Home.
3. Decisions log. Every approval and recorded decision with the person and time. "Who decided this" has an answer.
4. Kept, slipped, dropped. Per team and per week: commitments made against commitments kept, with the evidence behind each. The release retro Josh already runs, for every team.
5. The daily briefing. One paragraph per person and per team in plain words: what you own, what waits on you, what you are waiting on. Posted inside Canopy, and optionally to the team's channel.
6. Handoffs. Ownership moves are visible; a thing never becomes nobody's.

Each page is a SQL view over the projections. No new data entry.

## Gotchas

- Measurement becomes surveillance if the first thing people see is a leaderboard. Order: each person sees their own ledger, then the team sees commitments and blockers, then leads see trends. Never token counts per person on a team page.
- Content project versus Canopy project (DASH-V2) must settle before linking evidence; the repo the chat touched is the project.
- Clock skew across machines: the host stamps receipt time and keeps the member's time.
- Dedupe: event ids are `host:session:seq`; the host ignores repeats.
- Retention: raw events for 90 days, projections forever; a member can leave and their rows stay attributed.
- The Forest host today is JSON files with atomic writes; moving plans into SQLite is the first migration.
- Hosts behind NAT need the relay (on the board as an idea) before a remote team can join.

## Plan order

| Step | Deliverable | Form |
|---|---|---|
| 1 | Data model spec: entities, invariants, event contract member to host | `docs/ledger.md` |
| 2 | Host event log plus SQLite projections and `/v1/ledger` queries | server code, tests |
| 3 | Identity mapping at join; evidence auto-link rules | server code, tests |
| 4 | Forest pages: Who owns what, Blockers, Decisions, Kept and slipped | web, from the picked sidebar and the existing Forest page |
| 5 | Daily briefing per person and team | server job plus a Home card |
| 6 | Connectors as evidence sources: GitHub PRs, Linear and ClickUp tickets map to commitments | server |

Open before step 1: which systems the company's commitments live in today (tickets, docs, chat), named by Josh, so step 6 maps the right ones. No work content is read on this device; names only.
