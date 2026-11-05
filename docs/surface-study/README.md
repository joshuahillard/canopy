# Surface study: making Canopy's main surface its own

Two static variants of sidebar plus chat, each with a new Canopies section. Sample data is made up. Open through any local http server rooted at the repo (the pages link `web/src/tokens.css` and `web/src/ui/tokens.css`). `gen.py` writes the two HTML files, `shoot.mjs` takes the screenshots in WSL.

Screenshots in `shots/`: variant-a and variant-b at 1712x1000 and 2560x1440, dark, scale 1.

## Canopies

A Canopy is a standing agent drawn as the Canopy mark (leaf pair, bud, stem from `web/src/CanopyMark.tsx`) in its own color, with name, job line, busy state and next habit run. Opening a Canopy shows its one ongoing chat with habit runs as inline cards.

## Variant A, Grove

- Canopies are the main navigation column. Each Canopy row carries job, state dot and next run; its habit runs nest under it.
- Projects follow, with chats nested under each project on a hairline branch line.
- Sprig icons for projects and a seedling empty state ("No chats yet. Plant one.").
- Versus MonoCode: no flat session list and no tab strip. The tree is the navigation.

## Variant B, Canopy layers

- Narrow icon rail, then a glass column that starts with a strip of five Canopies (mark, name, state dot).
- Below the strip: the selected Canopy's card and its next run, then chat tiles on glass with project and age.
- Versus MonoCode: chat rows are glass tiles instead of dense text rows, and the Canopy strip sets a different vertical rhythm.

Both: glass classes from the kit, 32 px icon buttons, sizes from tokens, primary text `--text` (#eaefeb), smallest text 11.5 px (checked in the browser at both sizes, none under 11.5 px).

## MonoCode elements still visible in today's Canopy

From the code:

- Settings rail grouped App, Agents, Workspace (`web/src/settings/mc/settingsSections.ts`, `SettingsRail.tsx`).
- Settings > Archive page, after MonoCode's (`ArchivePage.tsx`).
- Settings > Providers: MonoCode-style grouped cards, one row per CLI or account (`ProvidersPage.tsx`, `settings.css`).
- Project color palette copied from MonoCode's TAB_GROUP_COLORS, same order (`web/src/projects/projects.ts`).
- Row heights sized to MonoCode's session card and dense rail rows (`--row-h-*` in `web/src/tokens.css`).
- MonoCode import and chat reading (`server/monocodeImport.mjs`, `server/monocodeChats.mjs`), and the read-only "Running in another app" bar in `Composer.tsx`.
- Two-column nav plus chat list shell (`.aw-nav`, `.aw-list`) follows MonoCode's sidebar plus session list structure per AGENTS.md; not verified line by line here.
