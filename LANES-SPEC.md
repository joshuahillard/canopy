# Lanes: Agent Watch slice 1.5 build spec (2026-11-01)

Direction chosen by Josh: Lanes. Replaces the whole web/ look. Keep server, reducer and hooks; extend the reducer where noted.

## Direction contract

THESIS: one living list of lanes, grouped by machine, where the row title is the Reason the agent exists and the only color on screen is the row that needs Josh. It refuses the dashboard default of cards, chips, tabs and stat tiles.
OWN-WORLD: near-black ground (#0b0b0d), one panel tone (#121215), hairline dividers at 1px #1e1e23, text in three dims (#ededf0, #9a9aa3, #5e5e68), one accent #5b8def used only for "waiting on you" and selection, one amber #d9a441 only for stale. Inter Tight for the three headings on screen (tight tracking -0.02em), Inter 14px body, JetBrains Mono 12.5px for commands, paths and times. No borders around things; separation by hairline and dimming. Shadows only on the inspector panel (offset 0 8px, blur 32px, 40% black).
STORY: Josh glances and knows in two seconds who needs him, who is working where, and why each worker exists; he clicks a lane to read what it did; he drags the scrubber to see how the day went.
FIRST VIEWPORT (1600x1000): top strip 48px: wordmark "Agent Watch" left in Inter Tight 15px, center "2 waiting on you" when nonzero in accent else "all working" in dim, right a mono clock and "Ctrl K". Below, two machine groups side by side (MAIN-PC left, STREAM-PC right), each a column of lanes. A lane is 44px tall: status dot (6px), title (Reason line or ask, Inter 14px), right side mono elapsed and tool count, below it a 12.5px mono line with the current tool summary. Subagent lanes indent 24px under their parent with a 1px vertical connector in #1e1e23 from the parent dot. Waiting lanes sort first and use the accent on dot and title. Ended sessions collapse into one dim row per machine: "3 ended today". Bottom strip 56px: the scrubber, a hairline track with hour ticks in mono, a handle, and a "Live" label at the right that lights accent when live. Right inspector 420px slides in on selection over the STREAM-PC column with the shadow.
FORM: Lanes (Console minimap plus Linear list), user-pinned, so no concept roll. FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN.md.

## File ownership (four builders in parallel, no git commands, no edits outside your files)

Builder A, shell and lanes: web/src/main.tsx (rewrite), web/src/Lanes.tsx (new), web/tailwind.css, web/src/index.html, web/package.json (add @fontsource-variable/inter-tight, @fontsource-variable/inter, @fontsource-variable/jetbrains-mono), web/src/mock/events.json (extend with a Notification event and AssistantText events), and delete web/src/Board.tsx, Flow.tsx, Timeline.tsx, ui.tsx. Imports Inspector, Palette, Scrubber and useLive from the contracts below; until those files exist, stub them locally in main.tsx behind the same props so typecheck passes, then remove the stubs when the real files land (check at the end of your run).
Builder B, inspector and palette: web/src/Inspector.tsx, web/src/Palette.tsx.
Builder C, time and sound: web/src/useLive.ts (rewrite), web/src/Scrubber.tsx, web/src/sound.ts.
Builder D, data: shared/reduce.mjs, shared/types.d.ts, shared/reduce.test.mjs, shared/fixtures, tools/install_hooks.py, tools/test_install_hooks.py.

## Contracts

Types come from shared/types.d.ts through web/src/shared.ts (exists). Builder D adds:
- Trail kind "say" (from AssistantText events: text first 500 chars) on the session or subagent by agent_id.
- Session.status gains "waiting". Notification hook events (hook_event_name Notification, fields message and notification_type) set status waiting and `waiting_reason` = message; the next UserPromptSubmit or PreToolUse clears it to working. A Stop also sets status idle as before; the UI treats idle as waiting on Josh too (the turn ended and the next move is his).
- Session gains `iterations`: number, incremented on each UserPromptSubmit; every Trail entry carries `iteration`.
- Installer adds the Notification event with the same curl command form.

useLive (Builder C) exports:
```ts
export function useLive(): {
  state: State;            // live, or the replayed state when scrubbing
  connected: boolean;
  live: boolean;           // false while the scrubber is away from the end
  range: [number, number]; // epoch ms of first event today and now
  t: number;               // current scrub position, epoch ms
  setT(t: number): void;   // scrubbing; setT(range[1]) or goLive() returns to live
  goLive(): void;
}
```
Replay: on first scrub, GET /api/events?limit=20000 once, then reduce from emptyState() up to t (cache prefix reductions so dragging is smooth). Live SSE keeps running underneath. `?mock=1` replays web/src/mock/events.json at 4 events per second as before and sets range accordingly.

Scrubber (Builder C): `<Scrubber range t live onChange onLive />`, 56px tall, full width, hairline track, hour ticks with mono labels, draggable handle, keyboard left and right by one minute, "Live" button at right. Motion: handle snaps with an exponential ease-out of 180 ms.

sound.ts (Builder C): `export function playTone(kind: "done" | "waiting")`. WebAudio, sine, 0.5 s, 30 ms attack, exponential decay, peak gain 0.12, "done" at 660 Hz, "waiting" two notes 523 then 659 Hz. `export function useAgentSounds(state: State)` plays "done" when a subagent moves to done and "waiting" when a session enters waiting or idle, debounced so a burst plays once. Muted until the user has interacted with the page (browser autoplay rule); show nothing for that, just stay silent.

Inspector (Builder B): `<Inspector session subagentId? onClose />`. Header: project, host, model, started, elapsed. Then the trail grouped by iteration: a mono "iteration 3" hairline divider, then entries in order: ask (Inter, full text), say (Inter, dim), tool (mono, tool name then summary), tool_done (mono, dimmer, first line of response), dispatch (Inter, the Reason line bold-ish weight 500, then the description; the subagent's own trail nested 16px under it), message (Inter). Auto-scrolls to the newest entry while live; stops when the user scrolls up, with a small "jump to latest" text link. Esc closes. Width 420px, slides in 200 ms ease-out, panel tone with the shadow from the contract.

Palette (Builder B): `<Palette open sessions onPick onClose />`. Ctrl+K or Cmd+K opens. A single input, Inter 15px, list of sessions and subagents filtered by project, host, reason, ask; arrow keys and Enter; Esc closes. Positioned top center, panel tone, same shadow. No icons.

Lanes (Builder A): `<Lanes state selected onSelect />` renders the two machine groups and lanes per the first viewport. Sorting inside a machine: waiting and idle first, then working by last_seen desc, then stale, ended collapsed. Elapsed ticks once a second. Motion: a lane entering or leaving animates height and opacity 180 ms ease-out, once. A status change pulses the dot once (scale 1 to 1.4 to 1, 240 ms). Nothing animates continuously.

main.tsx (Builder A): the top strip, the two columns, the inspector, the scrubber, the palette, the live and disconnected states (a thin hairline at the very top turns amber when disconnected, no banner), keyboard: Ctrl+K palette, Esc closes, j and k move selection. Empty state when no sessions: one dim line centered, "No agents running on either PC." Put the direction contract above as an HTML comment as the first child of body in index.html.

## Verify
- `npm run typecheck` and `npm run build` pass in web/.
- `node --test "shared/*.test.mjs" "server/*.test.mjs"` and the tools unittest pass.
- Screenshots of `/?mock=1` at 1600x1000 and at 390x844 saved to web/screenshots/lanes-desktop.png and lanes-mobile.png (headless Edge through CDP as before, wait 15 s). On mobile the two machine columns stack and the inspector becomes full width.
