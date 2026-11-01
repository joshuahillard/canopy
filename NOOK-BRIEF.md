# Nook brief for the Agent Watch window (2026-11-01 15:28)

Josh on the App build: "a little better, let's be real, we are right back into the AI slop look. Look at the way my Library Nook looks." Two more directions from him: every foreman runs many subagents at once (token cost does not matter today), and the live page at http://localhost:8790 is the surface he watches, so it must update in real time as the work lands.

## Visual authority: Library Nook

The look to match is the installed Library Nook UI, not a generic dark dashboard. Sources, read them before designing:

- Tokens: C:\Users\joshb\Documents\Personal\LibraryNookUI\src\nook.css (nice black: window base #0b0b0c, page #111113, raised #18181b, hover #202024, hairline rgba(255,255,255,0.08), text #ededef, muted #a0a0a8, faint #6e6e76, accent #215ed7, accent text #6d91e6; overlay surface rgba(24,24,27,0.72) with blur(12px) saturate(140%) and shadow 0 8px 24px rgba(0,0,0,0.24); control height, 16px icons, radius-s controls, radius-m cards, measure 700px, spacing on the Obsidian size-4 scale).
- Materials and components: src\cupertino.css, src\soft.css, src\shell.css, src\motion.css, src\primitives.tsx, src\pages\. Frosted glass overlays (palette, menus), one hairline, flat hovers, 32px icon buttons with 16px icons, 24px controls on one center line per toolbar, 8px radius, segmented controls with a sliding pill, page headers with a banner and an 80px fade, Kanban cards on glass.
- Evidence screenshots of the real thing: C:\Users\joshb\Documents\Personal\LibraryNookUI\ (search for *.png under any evidence or screenshots folder) and the Obsidian vault itself (Josh's Library Nook, Cupertino theme with pseudo-Mica). Look at at least three screenshots with the Read tool before writing CSS.
- Vault notes on the kit: C:\Users\joshb\Documents\Library Nook\Operations\Handoff\Nook Design Kit Overnight Report 2026-10-27.md, Nook Frosted Glass and Project Repair Handoff 2026-10-26.md, Nook Visual Polish Handoff 2026-10-26.md.

Rule: Agent Watch is a page of Library Nook, visually. Same black, same glass, same hairline, same controls, same type rhythm, same accent. If a screen of Agent Watch and a screen of Nook sit side by side, they read as one app.

## Organization: foremen with crews

Use the new `foreman` agent (Opus, can spawn subagents). Dispatch four foremen at once, each owning an area and running its own crew of foreman-builder, foreman-worker and foreman-light agents in parallel:

1. Theme foreman: tailwind.css rewritten on the Nook tokens, primitives (Button, IconButton, Segmented, Panel, GlassOverlay, PageHeader with banner) in web/src/ui/, Palette restyled as the Nook overlay. Crew: one builder per primitive family, one worker to extract tokens and materials from LibraryNookUI into web/src/ui/tokens.css with a mapping table.
2. Pages foreman A: Overview, Agents, AgentCard, StatusBadge, Charts, Tree on the Nook look. Crew: one builder per file.
3. Pages foreman B: Chat, Timeline, Insights, Scrubber on the Nook look. Crew: one builder per file.
4. Live surface foreman: real-time deploy. `npm run watch` in web/ (esbuild watch to web/dist), server endpoint GET /api/version that returns the mtime of web/dist/app.js, and the page reloads itself when the version changes, so Josh sees every landed change at http://localhost:8790 without a restart. Also a "Build" strip on the page (small, Nook glass) that shows the current build time and the foremen and crews working right now (from the board's own data). Crew: one builder for the server, one for the client reload and strip, one light agent to write deploy/watch.ps1 as a scheduled task "Agent Watch Watch" through conhost --headless.

Each foreman commits nothing; the window commits each area as it returns, rebuilds if the watcher is not running yet, and restarts only with deploy/restart-server.ps1. Never stop a process by image name.

## Finish

Screenshots of all five pages in mock mode plus one of Library Nook side by side, then a fresh finish review against the Nook look. Josh's verdict is the pass test.
