# Kuromi

A Kuromi look for Canopy in dark and light, built from Sanrio's official Kuromi art (sanrio.co.jp/characters/kuromi and kuromi.sanrio.co.jp). Made by Josh Hillard for his own copy.

`theme.json` holds the colors. The rest of the folder is a theme pack that also swaps the art and motion:

- `theme.css`: the colors for both modes, pink glass tints, the official neon city behind the nav (washed pastel in light mode), a lavender to blush page in light mode, Kuromi peeking up from the bottom right of every page, and Kuromi on her beanbag on the new chat box.
- `mascot.svg`: Kuromi walks where the duck walked.
- `guitar.svg`: the Canopy mark is Kuromi in her official punk pose playing this guitar. She pops in, then rocks and strums while a chat works. Sanrio has no official guitar art, so the guitar is drawn for this pack.
- `drift/`: skulls, hearts, lightning and her hood drift where the leaves drifted.
- `bolt/`: thin glowing lightning replaces the vines and leaves. The tool step rail is the main strike, each step branches off it as a crack, the Working sparks flicker, and Canopy logos and the onboarding sprout are a thin bolt. One file per mode.

Motion stops with Settings > Motion > Reduced or the OS reduced motion setting.

## Use it

1. Run `node themes/kuromi/fetch-art.mjs` once on each machine. It downloads the official art into `art/`. The art is Sanrio's, so `art/` is never committed and never ships in a release.
2. Set `"themeDir"` in canopy.json to this folder and reload Canopy.

The pack owns the accent color, so the accent swatches in Settings > Appearance do nothing while it is on. Remove `themeDir` to go back.
