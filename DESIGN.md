# Canopy design

Read this before any UI work. A surface that does not follow it fails review before merge. Sources: web/src/tokens.css (sizes), web/src/ui/tokens.css (glass), and Josh's corrections C-8, C-31 and the 2026-12-22 "the liquid glass is basically non-existent" correction.

## 1. The look

Canopy is clear glass floating over a green field. Same black base as Library Nook, same hairline, same controls, same accent. No generic dark dashboard look; Josh called that AI slop.

- Three layers, back to front: field, glass, content. Nothing else carries a background.
- The field is five soft blooms in Canopy hues (accent green top left, moss, amber, teal, one violet), brightest top left, drifting at 60 s or slower and still under reduce motion. Dense data pages (the Cloud agents page, picked by Josh on 2026-12-20 after twelve mock passes) use the same field with three tints (accent top left, violet bottom right, blue mid), no banner image, and the PageHeader title directly above the KPI row.
- Glass must visibly change what is behind it. A surface you cannot see the field through is solid and breaks this file.
- Buttons are glass: glass fill, hairline edge, lift and soft shadow on hover. Primary is accent-tinted glass. 32 px icon buttons with 16 px icons, 8 px radius on controls, toolbar controls on one center line.
- Every menu, bar and list row matches the Settings rows: same height, icon box and label size. Segmented controls use a sliding pill. Page headers use a banner with an 80 px fade.

## 2. Glass numbers

One recipe in web/src/ui/tokens.css. `--cg-pt` is fill opacity in percent, `--cg-bt` is blur in px, and `--cg-strength` (the Settings Glass to solid slider) scales both.

- Fill alpha by tier: chrome (nav, chat list, Agents panel) 0.34; chat bar 0.46; cards, panels, tiles and composer 0.42 to 0.44; menus and popovers 0.46 to 0.60; the Projects sheet and modal sheets 0.80, because they sit over text. Ceiling 0.82 anywhere.
- Blur 30 px by default, 36 px for modal sheets, floor 16 px for every glass class. Saturate 190 percent.
- Specular: top inset highlight of 0.5 white. Border: 1 px hairline at 0.16 white. Two drop shadows, one long and one close; menus raise one step above cards and sheets one more. Radius 12 px for cards.
- Never solid: nav, chat list, Agents panel, chat bar, composer, cards, tiles, menus, popovers, Projects sheet, toasts, board columns, settings cards, the status bar. A new glass surface class is added to the glass selector list in ui/tokens.css, never given its own background.
- May be solid: code blocks and tables in transcripts, the Solid setting at 100 (html.cg-solid), and prefers-reduced-transparency.
- Kit: web/src/ui exports Button, IconButton, Segmented, Panel, PageHeader, GlassOverlay, Menu, Shimmer and ContextMenu. Glass classes are `glass`, `cg-glass`, `cg-glass-sm` and `nk-overlay` for modal sheets. Settings styles `st-row`, `st-input` and `st-tab` (web/src/settings/settings.css) serve rows, fields and tabs anywhere.

## 3. Chrome patterns

- Chat bar (`aw-chat-head`): 52 px, one row. Title, then chips for folder, branch, account, the model that ran and live state. Share, star, panel toggle and a "..." menu sit on the right. Every older header action stays reachable from the menu.
- Flat nav: no rails, indents or chevrons on any item. Projects is one flat item that opens a glass sheet over Recents with a search field, the project list and New project. Esc and click-away close it and focus returns to the Projects item.
- Footer cluster: gear (Settings), help, an update dot when an update is ready, and the version. Each has a hover and focus label and an accessible name.
- Handoff divider: one centered line with hairlines on both sides, a branch glyph and the text. The disclosure below stays subtle. It is never a chat bubble.
- Charts on dense data pages follow the dataviz rules: thin marks, 2 px gaps, a legend for two or more series, `--cc-*` tokens for categories, never the status colors. Crews carry a 3 px left rule and a 16 percent wash; status pills are outlines with a 10 percent fill. Grid rows stretch so no card ends short.

## 4. Type, color and sizes

- Sizes come from web/src/tokens.css. `npm --prefix web run check:tokens` fails new raw px values; add a token first.
- IBM Plex Sans (bundled from @fontsource-variable/ibm-plex-sans) for UI text, JetBrains Mono for code. Weights: regular 400, medium and semibold 450, bold 500 (--fw tokens). Josh found 600 too bold.
- Scale: page titles `--fs-page` 24, titles `--fs-title` 14, body `--fs-body` 13, meta `--fs-meta` 12.5, KPI values `--fs-num-lg`. Floor `--fs-floor` 11.5 px; nothing smaller.
- Contrast floor: primary text is never dimmer than #e0e0e0 in dark. When text sits on a bright bloom, raise the panel fill, not the font.
- Logos keep their size, use the official mark (docs/LOGOS.md), and never sit in a boxed or filled background.

## 5. Check

- Screenshots at 1712x1000 and 2560x1440, dark, 100 percent, headless. Never open a window on Josh's desktop. Each screenshot in a report is a file:/// link with one line on what it shows.
- `npm --prefix web run check:glass` loads the built app headless, and fails when a glass surface has no backdrop-filter, blur under the floor, or fill alpha above its maximum. It also fails when the selector lists in ui/tokens.css (recipe, cg-solid, @supports fallback, reduced transparency) differ, or when the block below differs from web/scripts/glass-spec.json. Change both in one diff. It runs in loop.yaml after check:tokens.
- When Josh asks to match an app whose source is on disk (MonoCode: ~/Documents/Personal/monocode-ref), read it for behavior, write a behavior spec and build from the spec. Never copy its code, prompts or text.

```glass-spec
{
  "maxFillAlpha": 0.82,
  "minBlurPx": 16,
  "surfaces": [
    { "selector": ".aw-nav", "maxFill": 0.40, "required": true },
    { "selector": ".aw-list", "maxFill": 0.40 },
    { "selector": ".aw-agents", "maxFill": 0.40, "required": true },
    { "selector": ".aw-chat-head", "maxFill": 0.52, "required": true },
    { "selector": ".aw-composer, .cg-composer", "maxFill": 0.50, "required": true },
    { "selector": ".aw-proj-sheet", "maxFill": 0.82, "required": true },
    { "selector": ".nk-panel", "maxFill": 0.50 },
    { "selector": ".hm-tile", "maxFill": 0.50 }
  ]
}
```
