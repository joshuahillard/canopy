# Canopy design

Read this before any UI work. A surface that does not follow it fails review before merge.

Sources this file collects: docs/private/NOOK-BRIEF.md (2026-11-01, gitignored, so worktrees do not have it), web/src/tokens.css, web/src/ui/, and Josh's corrections C-8 and C-31.

## The look

Canopy is a page of Library Nook, visually. Same black, same frosted glass, same hairline, same controls, same type rhythm, same accent. A Canopy screen beside a Library Nook screen reads as one app.

- Frosted glass on every panel, card, menu, popover, sheet and bar. One hairline border.
- 32 px icon buttons with 16 px icons. Toolbar controls on one center line. 8 px radius on controls.
- The nav column and the chat list column are glass too, over the same colored field as the pages, never flat black.
- Buttons are never a flat color block. At rest a button sits flush with the glass (glass fill, hairline edge). On hover it raises: lighter fill, a 1 px lift and a soft shadow so the label reads clearly. Primary buttons are accent-tinted glass with the same raise.
- Segmented controls with a sliding pill. Page headers with a banner and an 80 px fade.
- Every menu, bar and list row looks like the Settings rows: same height, same icon box, same label size.
- No generic dark dashboard look. Josh called that AI slop.

## Use the kit, not local CSS

- Components: `web/src/ui` exports Button, IconButton, Segmented, Panel, PageHeader, GlassOverlay, Menu, Shimmer, plus ContextMenu.
- Glass classes (defined in web/src/ui/tokens.css): `glass`, `cg-glass`, `cg-glass-sm`, `nk-overlay` for modal sheets. A new surface class that needs glass is added to the glass selector list in ui/tokens.css, not given its own background.
- Settings styles (web/src/settings/settings.css, imported globally): `st-row`, `st-input`, `st-tab`. Reuse them for rows, fields and tabs anywhere in the app.

## Sizes and color

- Sizes come from web/src/tokens.css. `npm --prefix web run check:tokens` fails new raw px values. Add a token first when a value is missing.
- Font: IBM Plex Sans (bundled from @fontsource-variable/ibm-plex-sans) for all UI text, JetBrains Mono for code. Josh picked it on 2026-11-04 to replace Inter. Weights: regular 400, medium and semibold 450, bold 500 (--fw tokens in web/src/tokens.css). Josh found 600 too bold.
- Text: page titles `--fs-page` 24, titles `--fs-title` 14, body `--fs-body` 13, meta `--fs-meta` 12.5, floor `--fs-floor` 11.5. Nothing smaller.
- Primary text is never dimmer than #e0e0e0 in dark.
- Logos keep their size, use the official mark (docs/LOGOS.md), and never sit in a boxed or filled background.

## Dense data pages

The Cloud agents page (2026-12-20) is the pattern for a page whose content is numbers, charts and a table. Josh picked it after twelve mock passes, so it overrides the dashboard line above for this kind of page only.

- Same glass cards and hairline, over the page field with three soft tints (accent top left, violet bottom right, blue mid). No banner image; the PageHeader title and subtitle sit directly above the KPI row.
- One type scale: KPI values `--fs-num-lg` at `--fw-bold` in the series color, titles `--fs-title`, body `--fs-body`, meta `--fs-meta`. Bright text only for values, names and decisions.
- Charts follow the dataviz rules: thin marks, 2 px gaps between fills, rounded only at the data end, a legend for two or more series, text in text tokens, one hue stepped by opacity for magnitude. Categorical series use the `--cc-*` chart tokens (validated on the dark surface), never the status colors.
- Grid rows stretch and every card fills its cell. No card ends short of its row.
- Crews carry a color on a 3 px left rule and a 16 percent wash; status lives in outline pills with a 10 percent fill.

## Check

- Screenshots at 1712x1000 and 2560x1440, dark, 100 percent, headless in WSL. Never open a window on Josh's desktop.
- Each screenshot in a report is a file:/// link with one line on what it shows.

## Reference apps

When Josh asks to match another app whose source is on disk (MonoCode: ~/Documents/Personal/monocode-ref), read its source to learn its features and behavior, then write a behavior spec and build from the spec. Canopy's code is all Josh's: never copy code, prompts or other text from a reference app. The layout, look, motion and wording come from this file and Canopy's tokens, never from the reference app.
