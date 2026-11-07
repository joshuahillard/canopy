# Kuromi

A Kuromi look for Canopy in dark and light, built from Sanrio's official Kuromi art (sanrio.co.jp/characters/kuromi and kuromi.sanrio.co.jp). Made by Josh Hillard for his own copy.

`theme.json` holds the colors. The rest of the folder is a theme pack that also swaps the art and motion:

- `theme.css`: the colors for both modes, pink glass tints, the official neon city behind the nav (washed pastel in light mode), a lavender to blush page in light mode, Kuromi peeking up from the bottom right of every page, and Kuromi on her beanbag on the new chat box.
- `mascot.svg`: Kuromi stands in for the duck on idle icons. On the composer bar and under running agents she is an official animated sticker from Sanrio's GIPHY channels: she runs along the line, sits for a rest, laughs when she hops, and flies in and off with wings.
- `guitar.svg`: the Canopy mark is Kuromi in her official punk pose playing this guitar. She pops in, then rocks and strums while a chat works. Sanrio has no official guitar art, so the guitar is drawn for this pack.
- `drift/`: skulls, hearts, lightning and her hood drift where the leaves drifted.
- The tool step rail is a lightning strike drawn like the logo bolt, and it flickers while a chat works. The agent line is a string of pink beads. Each step hangs a tiny animated Kuromi head off the rail, and skulls, hearts and her hood blow past the Working label.
- `bolt/`: the onboarding sprout is a thin glowing bolt. One file per mode.
- Each Canopy logo is a different Kuromi head. `fetch-art.mjs` cuts the heads at the sizes they are drawn with macOS `sips`, so they stay sharp.

Motion stops with Settings > Motion > Reduced or the OS reduced motion setting.

## Use it

1. Run `node themes/kuromi/fetch-art.mjs` on each machine, and again after an update to this pack. It downloads the official art into `art/`. The art is Sanrio's, so `art/` is never committed and never ships in a release.
2. Set `"themeDir"` in canopy.json to this folder and reload Canopy.

The pack owns the accent color, so the accent swatches in Settings > Appearance do nothing while it is on. Remove `themeDir` to go back.
