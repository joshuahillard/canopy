# Canopy themes

A theme is one file named `<slug>.canopy-theme.json`. It sets the colors, fonts, corner radius and mascot colors of Canopy in dark and light mode. It can also carry a pack: extra CSS and images, such as a custom mascot or drifting shapes.

`example.canopy-theme.json` is a small working file with a pack. `canopy-default` is the built-in Default theme.

## Add a theme file

Open Settings > Appearance and press Add theme file, then pick the `.canopy-theme.json` file. Canopy checks it, installs it and lists it with the other themes.

You can also paste a link to a `*.canopy-theme.json` file into Install from GitHub, on github.com or raw.githubusercontent.com. Canopy also accepts `https://github.com/<owner>/<repo>` (reads `theme.json` at the repo root) and links to a `theme.json` file.

You can also open Settings > Appearance > Make a theme, describe the look, and press Generate.

## Format

The file is JSON, at most 2 MB. Required: `name`, `dark` and `light`. Optional: `schema` (use 1), `author`, `description`, `fonts`, `radius`, `mascot`, `pack`. Unknown keys are rejected. The colors part is described by `theme.schema.json`.

Color keys for `dark` and `light`: bg, surface, surface-2, raised, hover, border, border-strong, text, text-2, text-3, working, waiting, done, idle, stale, ended, main, stream, accent-fill, accent-text, on-accent, focus-ring. These are required in both modes: bg, surface, raised, hover, border, text, text-2, text-3, accent-fill, accent-text. Keep text readable on bg, surface, raised and hover (4.5 to 1 contrast or better).

Value rules:

- Colors are `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or `rgb()`, `rgba()`, `hsl()`, `hsla()` with digits, dots, percent signs, commas, spaces and slashes only.
- `fonts.sans` and `fonts.mono` use letters, digits, spaces, commas, quotes and hyphens, up to 120 characters.
- `radius.s` and `radius.m` are whole pixels such as `6px` and `12px`.
- `mascot.vine`, `mascot.leaf` and `mascot.carl` are colors. `mascot.bird` is `duck` or `magpie`.
- `name` and `author` are up to 80 characters, `description` up to 300. The part of the file outside `pack` is at most 16384 bytes.
- Colors, fonts, radius and mascot values may not contain `url(`, `expression(`, semicolons, braces, angle brackets, backslashes, `@import`, comments or `javascript:`.

### Pack

```json
"pack": {
  "css": "<css text>",
  "files": { "mascot.svg": "<svg text>", "drift/star.svg": "<svg text>", "art/head.png": "data:image/png;base64,..." },
  "art": { "art/city.jpg": "https://example.com/city.jpg" }
}
```

- File names match `^(?:[a-z0-9-]+/)?[a-z0-9_-]+\.(svg|png|jpe?g|webp|gif)$`. No other paths. `mascot.svg` at the root replaces the mascot.
- In `files`, `.svg` values are SVG text. Image values are `data:image/(png|jpeg|webp|gif);base64,...`.
- In `art`, values are https URLs with a host name (no IP address, no localhost, no `.local`). Canopy looks up the host first and refuses any address on a private network. It downloads them when you install. Each download has a 20 second limit, 8 MB max, 40 MB total, and must answer with an image type. A failed download does not fail the install. The name is listed as missing.
- CSS is at most 96 KB. It may not contain `@import`, `expression(`, `javascript:`, `behavior:`, `-moz-binding` or backslashes. Every `url(...)` is a relative name that exists in `files` or `art` (such as `url(drift/star.svg)`), or a `#fragment`.
- Each SVG is at most 64 KB and may only use these elements: svg, g, path, circle, ellipse, rect, line, polyline, polygon, defs, linearGradient, radialGradient, stop, clipPath, mask, use, title, desc, symbol. Attributes are limited to shape, paint, transform, gradient and id attributes (no `on...=`, no `filter`, no `style` element). Every `href` and `xlink:href` starts with `#`, and every `url(` starts with `#`. The only entities are `&amp;`, `&lt;`, `&gt;`, `&quot;` and `&apos;`.

The example replaces the drifting leaves with stars using the `data-drifting-leaf` and `data-breeze-leaf` attributes.

## Make one with your AI model

Copy this prompt into any AI model, fill in the last line, and save the reply as `<slug>.canopy-theme.json`. Then add it in Settings > Appearance > Add theme file.

```
Make a Canopy theme file. Reply with only the JSON for one file named <slug>.canopy-theme.json. No explanation, no code fences.

Top level keys: schema (1), name, author, description, dark, light, fonts, radius, mascot, pack. Required: name, dark, light. No other keys.

Color keys for dark and light: bg, surface, surface-2, raised, hover, border, border-strong, text, text-2, text-3, working, waiting, done, idle, stale, ended, main, stream, accent-fill, accent-text, on-accent, focus-ring.
Required in both modes: bg, surface, raised, hover, border, text, text-2, text-3, accent-fill, accent-text.
Text colors need a 4.5 to 1 contrast ratio or better on bg, surface, raised and hover. Dark primary text should be brighter than #e0e0e0.

Rules:
- Colors are #rgb, #rrggbb, #rrggbbaa, or rgb(), rgba(), hsl(), hsla() with digits, dots, percent signs, commas, spaces and slashes only.
- fonts.sans and fonts.mono use letters, digits, spaces, commas, quotes and hyphens, up to 120 characters.
- radius.s and radius.m are whole pixels like 6px and 12px.
- mascot.vine, mascot.leaf, mascot.carl are colors. mascot.bird is "duck" or "magpie".
- name and author up to 80 characters, description up to 300.
- No url(, semicolons, braces, angle brackets, backslashes, @import, comments or javascript: in colors, fonts, radius or mascot values.

pack is optional: { "css": "<css text>", "files": { "<name>": "<content>" }, "art": { "<name>": "<https url>" } }
- File names match ^(?:[a-z0-9-]+/)?[a-z0-9_-]+\.(svg|png|jpe?g|webp|gif)$. Examples: mascot.svg, drift/star.svg. mascot.svg at the root replaces the mascot.
- files: .svg values are SVG text. Image values are data:image/png;base64,... (png, jpeg, webp or gif).
- art: https URLs with a host name only. No IP address, no localhost, no .local.
- css: at most 96 KB. No @import, expression(, javascript:, behavior:, -moz-binding or backslashes. Every url() is a relative name from files or art, like url(drift/star.svg), or a #fragment.
- To change the drifting leaves, style :is([data-drifting-leaf], [data-breeze-leaf]) > div, for example with mask: url(drift/star.svg) center / contain no-repeat; background: var(--accent-text); and hide the leaf with :is([data-drifting-leaf], [data-breeze-leaf]) > div > svg { visibility: hidden; }
- Each SVG: at most 64 KB. Only these elements: svg, g, path, circle, ellipse, rect, line, polyline, polygon, defs, linearGradient, radialGradient, stop, clipPath, mask, use, title, desc, symbol. Only shape, paint, transform, gradient and id attributes. No filter, no style element, no on...= attributes, no entities except &amp; &lt; &gt; &quot; &apos;. Every href and xlink:href starts with #, and every url( starts with #.
- Whole file at most 2 MB.

My theme idea: <describe it here>
```

## Contribute

Fork the repo, add `themes/<slug>.canopy-theme.json`, run `npm test`, and open a pull request. The test checks that the file validates and installs. `canopy-default` stays as the Default theme.
