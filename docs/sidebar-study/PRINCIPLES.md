# What would make Canopy great for anyone (option study, 2026-11-07)

Josh: the look is good and people comment on it. Keep the look. Deepen the modules, simplify the interfaces, and give top-down overviews so anyone can use it.

Today's top level: Home, Chats, Board, Automations, Breeze, Forest, Inbox, Terminal, Settings, plus Canopies and a phone layout. Nine entry points for a new person.

## 1. Three questions, three surfaces

Everything a person asks of Canopy is one of: what needs me, what is happening, where is my work. Inbox answers the first (approvals, waiting chats, Breeze items due, failed runs, PR reviews). Home answers the second (Now, projects, usage). The sidebar answers the third (projects, chats). Board, Automations, Breeze and Forest stop being global pages and become views inside Home or inside a project.

- Pros: three nouns to learn; the sidebar tile grid shrinks from six to three.
- Cons: power users lose one-click pages; the palette and shortcuts keep them.
- Gotchas: Forest is team-level, not project-level, so it lives under Home, not under a project.

## 2. The project is the deep module

A project page holds its chats, automations, board column, Breeze habits, branches and PRs. Everything about "canopy" is one place. The sidebar fold group is its index.

- Pros: one mental model; the per-project Chats and Automations toggle goes away.
- Cons: a chat with no project needs a home ("Loose chats" stays).
- Gotchas: content project (the repo the chat touched) versus Canopy project (the machine folder) must settle on one meaning first; DASH-V2 already flagged this.

## 3. The same card at every zoom level

Home shows Now cards, stat tiles and project cards. A project page shows the same Now cards and stat tiles scoped to it. A chat header shows the same status chip. Learn the vocabulary once, read it everywhere.

- Pros: drill-down with no new UI; a new person reads Home and already knows the project page.
- Cons: a shared card kit means one component family to build before any page.
- Gotchas: counts must come from one source (the facts API) or levels disagree.

## 4. Plain words instead of numbers

"2 chats working, 1 waiting on you since 8:00" beats four tiles. Four states only: working, needs you, done, failed. Every surface uses these words and the same four colors.

- Pros: readable by anyone; the footer line in the sidebar pick already does this.
- Cons: the usage dashboard still needs numbers; keep them in Usage, not in status.
- Gotchas: "stale" and "idle" exist in the code today; fold them into the four.

## 5. One action per state, where you see it

A waiting chat shows its one button (Approve, Reply) on the Now card, in Inbox, in the chat and on the phone. Nothing needs opening to act.

- Pros: the fastest path for the most common interruption.
- Cons: inline approval needs the permission payload on the row; the server has it.
- Gotchas: two people acting on the same approval (team) needs a lock or a "handled by" line.

## 6. Setup and health as one line, not pages

Connections, hooks, machines and updates roll up to one health line on Home ("All hooks live, 2 PCs, up to date") that opens Settings only when something is wrong.

- Pros: a new person never finds Settings until needed.
- Cons: Settings keeps its depth for Josh.
- Gotchas: the health check must be cheap and cached.

## 7. Keep the personality

The ducks, the leaf mark, the glass and the Nook rhythm are why people comment. None of the above changes them. Motion stays purposeful: a working duck waddles, a leaf blooms, nothing else moves.

## Open question before any spec

Who uses it: Josh alone on two PCs, or the Hillard Labs team through Forest and the invite flow? Team changes items 1, 5 and 6 (shared Inbox, approval locks, per-person health).
