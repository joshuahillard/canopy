# Item 5 navigation variants: final plan

Won: plan 2 (a27df486) as the base, because one nav hook and one visible mask over a layout computed once keeps pan and zoom at 60 fps and makes A and B share about 90 percent of the code. From plan 1 (abd46209): hover lives in a ref (no React re-render per mousemove), hover throttled to one rAF, gz written on a 300 ms settle, drag relaxes only the dragged node's neighborhood.

## Variants (?nav=a|b, default b)
- A "Start local": opens on the hottest note (max n14, then degree) in local mode, depth 1. Only the neighborhood is drawn; the canvas fits to it. Expand with depth 1/2/3, hop through the panel, `l` shows everything.
- B "Overview with a lens": full graph laid out with kinds clustered (forceX/forceY toward per-kind anchors on a ring), labels for the top 30 hubs by degree plus selected/hovered/live, all labels past a zoom threshold. Kind chips, a day and search act as a lens (the mask).
- Both: hover dims non-neighbors, click selects and opens the note panel (links, backlinks, breadcrumb, back/forward, Open in Obsidian), double-click opens in Obsidian, drag nodes, search jumps and centers, heatmap day click sets gday, Sankey segment click lists sessions, scrubber sets the day.

## Contracts
model.ts (piece 1) adds: `GraphModel.vault: string`, `GraphModel.out: number[][]`, `GraphModel.inn: number[][]`, `GraphModel.dayNodes: Record<string, number[]>`, `GraphModel.flowRows: FlowRow[]`, `type FlowRow = [session: string, day: string, repo: string, bits: number, commits: number]` (bits 1 ask, 2 ticket, 4 shipped).
Payload (piece 5): links become `[source, target, mutual?: 1]`; plus `vault`, `dayNodes`, `flowRows`.
nav.ts (piece 1): `NavVariant`, `NavState`, `useGraphNav(m)`, `neighborhood`, `visibleMask`, `hottest`, `obsidianUri`, `degreeRank`. URL through `setInfraParams` / `useInfraParams` from web/src/infra/route.ts.
Canvas (piece 2): props `mask, hover, onHover, onOpen, labelMode, variant, centerOn, zoom, onZoom`; controls `zoomBy, fit, fitVisible, centerOn`.
Panels (piece 3): `NotePanel`, `Heatmap({selected,onDay})`, `FlowSankey({active,onSegment})`, `FlowList`.
Shell (piece 4): WorkGraphView, workgraph.css, tokens.css.

## Verify
Unit tests per piece; full gate; screenshots nav-{a,b}-{1712,2560} and nav-{a,b}-selected-1712 on 8809; fps via ?perf=1 pan and zoom.

## Addendum: actions, attention, cues, motion (Josh 2026-12-09 "more visual cues ... motion/capabilities lacking")

Merged from both planners. Server, routes, actions and attention rules come from the data planner (a03d), because it found the real fields (customer last_synced via source_ref, no ticket nodes) and the existing canopy:new-chat and open -R paths. Canvas cues and the tween engine come from the motion planner (af03), because it keeps one rAF loop and never rebuilds the edge cache mid-tween. The reduced-motion block zeroes only the new graph tokens and not the global --dur-*.

- Server: scanVault keeps status, type, updated and ticketKey, plus curated customer last_synced. buildGraph adds `attn {idx: {r,since,why}}` and `snoozed`. Routes: GET/POST /api/workgraph/snooze (CANOPY_DATA_ROOT/workgraph-snooze.json), GET /api/workgraph/attention {count, items} for F4's badge, and POST /api/workgraph/reveal (local-only guard, open -R).
- Web: model gets lastDay, attn and attnList. The canvas gets 24h/7d glow, stale fade, selection ring, hover arrowheads, an attention ring and pulse, and a tween engine for settle (600ms), zoom-to-node, hover fade and scrubber appear. NotePanel gets Reveal, Copy link, Ask agent and Snooze. A Needs attention lens (glens=attn) lists rows with the same actions. Kind chips show visible/total under a lens. Panels slide in.
- Gap: ticket-quiet and ask-no-ticket match few nodes, because tickets are not graph nodes. Customer-stale carries the lens today.
