# Canopy themes

A theme changes the colors, fonts, corner radius and mascot colors of Canopy, in dark and light mode.

## Folder layout

Each theme is a folder named after the theme: lowercase letters, digits and hyphens, up to 40 characters, equal to the slug of the theme name ("Night Pond" becomes `night-pond`).

- `themes/<name>/theme.json` is the theme.
- `themes/<name>/README.md` says what the theme looks like and who made it.
- `themes/<name>/preview.png` is a screenshot of Canopy with the theme applied.

## theme.json

Required: `name`, `dark` and `light`. Optional: `schema` (use 1), `author`, `description`, `fonts`, `radius`, `mascot`. Unknown keys are rejected. The full shape is in `theme.schema.json`.

`dark` and `light` hold these color keys: bg, surface, surface-2, raised, hover, border, border-strong, text, text-2, text-3, working, waiting, done, idle, stale, ended, main, stream, accent-fill, accent-text, on-accent, focus-ring. These ten are required in both: bg, surface, raised, hover, border, text, text-2, text-3, accent-fill, accent-text. Keep text readable on bg, surface, raised and hover (a 4.5 to 1 contrast ratio or better).

Value rules:

- Colors are `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or `rgb()`, `rgba()`, `hsl()`, `hsla()` with digits, dots, percent signs, commas, spaces and slashes only.
- `fonts.sans` and `fonts.mono` use letters, digits, spaces, commas, quotes and hyphens, up to 120 characters.
- `radius.s` and `radius.m` are whole pixels such as `6px` and `12px`.
- `mascot.vine`, `mascot.leaf` and `mascot.carl` are colors. `mascot.bird` is `duck` or `magpie` and sets the bird Carl is drawn as.
- `name` and `author` are up to 80 characters, `description` up to 300. A file is at most 16384 bytes.
- Anything that looks like code is rejected: `url(`, `expression(`, semicolons, braces, angle brackets, backslashes, `@import`, comments and `javascript:`.

Start from `canopy-default/theme.json`.

## Make a theme in Canopy

Open Settings > Appearance > Make a theme, describe the look, and press Generate. Preview it, then Apply, Tweak (describe a change to the current theme) or Save.

## Install from GitHub

In the same section, paste a GitHub URL into Install from GitHub. These forms work: `https://github.com/<owner>/<repo>` (reads `theme.json` at the repo root), `https://github.com/<owner>/<repo>/tree/<ref>/<folder>`, and a link to a `theme.json` file on github.com or raw.githubusercontent.com.

## Contribute

Fork the repo, add `themes/<name>/` with the three files, run `npm test`, and open a pull request. The test checks that the theme validates, the folder name matches, and the README and preview exist.
