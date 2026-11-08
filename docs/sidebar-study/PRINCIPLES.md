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

## Decision 2026-11-07: users are a whole company

Josh: this is for the Maven build as well; an entire company has to be able to use it. Forest already holds the company layer (org, instructions, roles owner, admin, member, viewer, invites, plans, activity; `docs/forest.md`). The redesign builds on it.

What company scale adds to the seven items above:

1. Role shapes the surface. A viewer gets overviews only (Home and Forest). A member gets their chats, their projects and the team. An admin gets Settings, invites and the team instructions. The three questions hold for every role.
2. The top of top-down is the company. Company, team, person, project, chat. The same cards at every level (item 3) make that one drill-down. Forest is the company Home; a member's Home opens on "your team today".
3. Joining is one screen. Invite link, your name, which agent CLI you have (setup already detects it), done. No settings before the first chat.
4. Inbox is shared where the work is shared. An approval on a shared project shows who handled it; a plan that is blocked shows who it waits on.
5. Usage and cost by team and by person, as a Usage page for admins. Status stays words (item 4).
6. Trust is visible. The host never reads a member's files (`docs/forest.md`); the UI says so on the join screen and in Team settings. Team instructions show as a card so everyone can read what the agents are told.
7. Scale gotchas: hundreds of chats per person (windowed lists exist), many members on one SSE host, hosts behind NAT (the relay idea on the board), two people acting on one approval (lock or "handled by").

## Plan order (proposed)

Variant studies only where the pick is unclear; the rest from a spec written against this file.

| Step | Surface | How |
|---|---|---|
| 1 | Sidebar | picked (variant E) |
| 2 | Home, per role | two variants shown, pick pending |
| 3 | Forest as the company overview | two variants |
| 4 | Inbox as "what needs me", shared | spec |
| 5 | Project page | spec, reuses the Home cards |
| 6 | Chat view header and Now card | spec |
| 7 | Join and first run | spec |
| 8 | One build plan, then the build in lanes | after the picks |

## Steer 2026-11-07: the feel, not the layout

Josh: Apple's and Google's ads, macOS and iOS. The moments where something moves so smoothly or is so intuitive that you say wow. Notion and Obsidian do not give that, which is why Nook exists. The grids and the maps were boring because the thing he wants is in the motion and the interaction, which a screenshot cannot show.

Motion language for Canopy, from Apple's fluid interface rules:

1. One spring for everything that moves: `spring(1, 170, 26)`, about 560 ms with one soft overshoot, as a CSS `linear()` curve so CSS transitions and the Web Animations API share it.
2. Every animation is interruptible. A second click mid-flight retargets; nothing waits to finish.
3. Container transform, not navigation. A chat row grows into the chat header; the tab pill slides to the new tab; the content rises in with a 60 ms stagger. Back reverses it.
4. Large titles collapse. Scroll drives the title from 34 px to the compact bar; the banner parallaxes at 0.35 and fades. Scroll-driven, so it is interruptible by nature.
5. Act in place. Approve grows into a sheet from the button; confirm morphs the button into a check, the amber dot turns green with a ring, and the status sentence rewrites. No page change to approve.
6. Press feedback on every control: scale 0.97 on press, spring back. Hover lifts cards 2 px with a soft shadow.
7. Nothing else moves. No ambient animation except the working duck and the blooming leaf.

Prototype: `motion-study.html` (built by `gen_motion.py` from `motion.html` plus the picked sidebar). Recorded headless at 1712x1000: `motion/motion-study-1712x1000.mp4` (10.8 s) with four keyframes. Headless Chromium applies no backdrop blur, so glass reads flatter in the clip than in the app.
