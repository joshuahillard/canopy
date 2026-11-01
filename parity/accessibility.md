---
title: Accessibility parity
aliases: [Accessibility parity]
---
# Accessibility parity: MonoCode 0.16.0 vs Agent Watch

Sources: `monocode-ref/src` (counts are files matched by grep) and `agent-watch/web/src`. Paths are relative to those roots. Contrast ratios are hand-computed from `ui/tokens.css`. Nothing was run in a browser or screen reader.

## 1. MonoCode inventory

| Practice | Where |
|---|---|
| aria-label on icon buttons | 241 hits; `app/App.tsx:14661,14667` |
| role=dialog + aria-modal | 55 files; `features/projects/ui/RemoveProjectDialog.tsx:55`, `features/monos/ui/FloatingMonoChat.tsx:569`, `app/shell/UsageFooter.tsx:634` |
| role menu, tablist, tab, separator, switch, status | `app/shell/MonoRailSection.tsx:335`, `app/shell/Sidebar.tsx:2090,2571,4094`, `features/artifacts/ui/ArtifactPanel.tsx:119` |
| aria-live on streaming transcript | `features/sessions/ui/AgentTranscript.tsx:3109,3120` (polite while live), role=status at `:1154` |
| aria-live on search count, update notice | `features/files/ui/FilePreviewSearch.tsx:377`, `features/inbox/ui/LinkedWorkItemUpdateNotice.tsx:139` |
| sr-only labels | 17 files; `features/automations/ui/AutomationsView.tsx:391,1233` |
| tabIndex targets | 34 files; `Sidebar.tsx:5270` |
| Key handlers | onKeyDown in 67 files; `app/shell/MenuBar.tsx:88`, `MonoRailSection.tsx:348` |
| Escape | `app/App.tsx:10692` (`onEscape`, `shouldStopFocusedTurnOnEscape`, `deferUnhandledEscape`), 75 files |
| Focus management | `.focus()` in 56 non-test files |
| inert on closing or hidden panes | `app/App.tsx:14205,14394,14652`, `app/shell/ClosingTab.tsx:61` |
| prefers-reduced-motion | 26 files; JS `ClosingTab.tsx:31`, `ProjectSpaces.tsx:48`, `App.tsx:13303`; CSS `ModelPicker.css:150`, `AstraWelcome.css:320` |
| focus-visible styles | 57 files |
| UI scale 50% to 200% | `features/settings/model/uiScale.ts` (`UI_SCALE_MIN/MAX/STEP`) |
| Skip link, dedicated focus trap | none found; dialogs rely on aria-modal and inert |

## 2. Agent Watch audit

| Practice | Status | Evidence | Files to change |
|---|---|---|---|
| Icon button labels | HAVE | `ui/buttons.tsx:19`, `Tabs.tsx:51` | none |
| Dialog role + aria-modal | HAVE | `ui/GlassOverlay.tsx:28-29` | none |
| Escape closes overlay | HAVE | `ui/GlassOverlay.tsx:11` | none |
| Roving keys, radiogroup | HAVE | `ui/Segmented.tsx:33-36` | none |
| Focus into palette | PARTIAL | `Palette.tsx:83` focuses input; no return | `ui/GlassOverlay.tsx`, `Palette.tsx` |
| Slider semantics | PARTIAL | `Scrubber.tsx:63-70` role, tabIndex, keys; only aria-label seen | `Scrubber.tsx` add aria-valuemin/max/now/valuetext |
| aria-expanded | PARTIAL | `Chat.tsx:82,148`, `live/entry.tsx:100` | `Timeline.tsx`, `Overview.tsx` if they toggle |
| Focus-visible ring | PARTIAL | only `ui/segmented.css:7`; `Palette.tsx:129` is `outline-none` | `ui/shell.css` (global rule), `ui/buttons.css`, `Tabs.tsx` |
| Reduced motion | PARTIAL | HAVE at `Chat.tsx:66`, `segmented.css:8`, `GlassOverlay.tsx`; not covered at `StatusBadge.tsx:37`, `Flow.tsx:33,34,76`, `buttons.css:9,29` | `StatusBadge.tsx`, `Flow.tsx`, `ui/buttons.css` |
| Muted text contrast | PARTIAL | see section 3 | `ui/tokens.css:13,35,49` |
| Flow SVG | PARTIAL | `Flow.tsx:70` one label; nodes not focusable | `Flow.tsx`, `FlowPanel.tsx` |
| Panel keyboard | PARTIAL | `FlowPanel.tsx:20,30-31` | extend to nodes |
| Focus trap / inert background | MISSING | no `inert` or Tab handling | `ui/GlassOverlay.tsx`, `main.tsx` |
| Tabs semantics | MISSING | `Tabs.tsx:25,33` click divs, no role/tabIndex/keys; close button `opacity-0` until hover | `Tabs.tsx` |
| Click on non-button | MISSING | `Tabs.tsx:25,33`, `Timeline.tsx:185` | `Tabs.tsx`, `Timeline.tsx` |
| aria-live | MISSING | 0 hits | `Chat.tsx` |
| sr-only class | MISSING | 0 hits | `ui/tokens.css`, `Palette.tsx`, `StatusBadge.tsx` |
| Skip link | MISSING (MonoCode also) | none | `index.html`, `main.tsx` |
| Text size setting | MISSING | fixed px in `StatusBadge.tsx`, `Timeline.tsx:153`, `Palette.tsx:129` | `ui/tokens.css`, `ui/shell.css` |

Counts: 19 rows, HAVE 4, PARTIAL 8, MISSING 7.

## 3. WCAG 2.2 AA items neither app fully covers

1. Streaming live region. MonoCode has one; we have none. Add `role="log" aria-live="polite"` to the message list in `Chat.tsx`. Announce a finished reply once, not per token (4.1.3).
2. Focus return after closing. Neither app traps focus. Save `document.activeElement` on open and restore on close in `ui/GlassOverlay.tsx`, `Palette.tsx`, `RightPanel.tsx:34`, `FlowPanel.tsx` (2.4.3).
3. Keyboard reach of every tree node and tool row. `live/entry.tsx:100` works. Session rows in `Sidebar.tsx`, timeline bars (`Timeline.tsx:185`), Flow nodes and the tab strip need buttons or role=tree/treeitem with roving tabindex (2.1.1).
4. Reduced motion for pulse and spin. Use `useReducedMotion` in `StatusBadge.tsx:37` (hold opacity at 1) and any spinner. Add a global `@media (prefers-reduced-motion: reduce)` in `ui/shell.css`.
5. Muted text contrast against `--nook-page` #111113. `--text-3` #6e6e76 is about 3.7:1 and fails 4.5:1. `--text-2` #a0a0a8 is about 7.5:1 and `--accent-text` #6d91e6 about 6.2:1; both pass. Raise `--text-3` to about #8a8a92 or lighter in `ui/tokens.css`, then recheck. Used at `Timeline.tsx:153`, `ui/panel.css:22`, `ui/buttons.css:27` (1.4.3).
6. Color-only status. Tab dots in `Tabs.tsx` need a text or icon cue (1.4.1). Focus ring and dots need 3:1 (1.4.11).
7. Target size 24px (2.5.8). `Tabs.tsx` close button is `h-4 w-4`. Check `ui/buttons.css`.
8. Reflow at 320px width and 200% zoom (1.4.10). `ui/shell.css` fixes a 260px sidebar column.
9. Chat auto-scroll should not animate under reduced motion (`Chat.tsx`).

## Uncertainties
- Contrast values are hand-computed, not tool-checked.
- `Sidebar.tsx` matched as binary in grep, and `Home.tsx`, `Agents.tsx`, `Overview.tsx` were not read in full, so gaps there may be missed.
- MonoCode counts are file counts, not a coverage measure.
